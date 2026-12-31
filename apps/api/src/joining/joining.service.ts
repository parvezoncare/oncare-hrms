import { Inject, Injectable } from "@nestjs/common";
import { hasPermission, istDateKey } from "@peopleos/business-rules";
import type { JoiningDocumentRow, JoiningFormRow } from "@peopleos/database";
import { contains } from "@peopleos/database";
import { JOINING_DETAIL_KEYS, JOINING_DOCUMENTS, JOINING_SENSITIVE_KEYS } from "@peopleos/shared-types";
import type {
  JoiningConvertResultDto,
  JoiningDocumentDto,
  JoiningFormDetailDto,
  JoiningFormListItemDto,
  JoiningInviteResultDto,
  JoiningPublicDto,
} from "@peopleos/shared-types";
import { employeeImportRowSchema, joiningDetailsSchema, type JoiningInviteInput } from "@peopleos/validation";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { ENV, type Env } from "../config/env";
import { FieldEncryption } from "../crypto/field-encryption";
import { randomSecret, sha256Hex } from "../crypto/tokens";
import { KINDS } from "../documents/documents.service";
import { EmailService } from "../email/email.service";
import { joiningInviteEmail, joiningSendBackEmail } from "../email/templates";
import { EmployeesService } from "../employees/employees.service";
import { DB, type Db } from "../infra/infra.module";
import { NotificationsService } from "../notifications/notifications.service";
import { page } from "../org/list";
import { StorageService } from "../storage/storage.service";
import { JoiningActivationService } from "./joining-activation.service";

export const MAX_JOINING_FILE_BYTES = 8 * 1024 * 1024;
const LINK_DAYS = 14;
const DAY_MS = 86_400_000;
const DETAIL_KEYS: readonly string[] = JOINING_DETAIL_KEYS;
const SENSITIVE_KEYS: readonly string[] = JOINING_SENSITIVE_KEYS;
const mask = (v: string) => (v.length > 4 ? `${"X".repeat(v.length - 4)}${v.slice(-4)}` : "XXXX");

/**
 * New joiners fill in their own details and upload documents through a private link (no account
 * needed). HR checks each document, then creates the employee, who gets their sign-in on the
 * joining day. The link holds a secret token; only its hash is stored.
 */
@Injectable()
export class JoiningService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly storage: StorageService,
    private readonly crypto: FieldEncryption,
    private readonly employees: EmployeesService,
    private readonly notifications: NotificationsService,
    private readonly activation: JoiningActivationService,
  ) {}

  // ----------------------------------------------------------------------- helpers

  private assertManage(auth: AuthContext) {
    if (!hasPermission(auth.grants, "joining:manage")) throw AppError.forbidden();
  }
  private linkFor(token: string) {
    return `${this.env.WEB_ORIGIN}/join/${token}`;
  }
  private sensitiveOf(row: JoiningFormRow): Record<string, string> {
    if (!row.sensitiveEnc) return {};
    try {
      return JSON.parse(this.crypto.decrypt(row.sensitiveEnc, `JoiningForm.sensitive:${row.id}`)) as Record<string, string>;
    } catch {
      return {};
    }
  }
  private sealSensitive(id: string, values: Record<string, string>): string {
    return this.crypto.encrypt(JSON.stringify(values), `JoiningForm.sensitive:${id}`);
  }
  private editable(row: JoiningFormRow) {
    return row.status === "SENT" || row.status === "CHANGES_REQUESTED";
  }
  private docDtos(row: JoiningFormRow): JoiningDocumentDto[] {
    return JOINING_DOCUMENTS.map((d) => {
      const doc = row.documents.find((x) => x.key === d.key);
      return { key: d.key, label: d.label, required: d.required, uploaded: !!doc, fileName: doc?.fileName ?? null, sizeBytes: doc?.sizeBytes ?? null, status: doc?.status ?? null, reason: doc?.reason ?? null, uploadedAt: doc?.uploadedAt.toISOString() ?? null };
    });
  }
  private counts(row: JoiningFormRow) {
    const required = JOINING_DOCUMENTS.filter((d) => d.required);
    return {
      total: row.documents.length,
      approved: row.documents.filter((d) => d.status === "APPROVED").length,
      rejected: row.documents.filter((d) => d.status === "REJECTED").length,
      pending: row.documents.filter((d) => d.status === "PENDING").length,
      missing: required.filter((d) => !row.documents.some((x) => x.key === d.key)).length,
    };
  }

  private async names(rows: JoiningFormRow[]) {
    const [centres, designations, departments, managers, people] = await Promise.all([
      this.db.centre.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.centreId))] } } }),
      this.db.designation.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.designationId))] } } }),
      this.db.department.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.departmentId))] } } }),
      this.db.employee.findMany({ where: { id: { $in: rows.map((r) => r.reportingManagerId).filter((x): x is string => !!x) } } }),
      this.db.employee.findMany({ where: { id: { $in: rows.map((r) => r.employeeId).filter((x): x is string => !!x) } } }),
    ]);
    return {
      centre: new Map(centres.map((c) => [c.id, c.name])),
      designation: new Map(designations.map((d) => [d.id, d.name])),
      department: new Map(departments.map((d) => [d.id, d.name])),
      manager: new Map(managers.map((m) => [m.id, `${m.firstName} ${m.lastName}`])),
      employee: new Map(people.map((p) => [p.id, { id: p.id, employeeCode: p.employeeCode }])),
    };
  }

  private async listDtos(rows: JoiningFormRow[]): Promise<JoiningFormListItemDto[]> {
    const n = await this.names(rows);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      mobile: r.mobile,
      status: r.status,
      dateOfJoining: r.dateOfJoining,
      centre: n.centre.get(r.centreId) ?? null,
      designation: n.designation.get(r.designationId) ?? null,
      submittedAt: r.submittedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      docs: this.counts(r),
      employee: r.employeeId ? (n.employee.get(r.employeeId) ?? null) : null,
    }));
  }

  private async hrUsers(organizationId: string): Promise<string[]> {
    const roles = await this.db.role.findMany({ where: { organizationId, permissions: "joining:manage" } });
    if (!roles.length) return [];
    const assigns = await this.db.userRoleAssignment.findMany({ where: { roleId: { $in: roles.map((r) => r.id) } } });
    const users = await this.db.user.findMany({ where: { id: { $in: [...new Set(assigns.map((a) => a.userId))] }, status: "ACTIVE" } });
    return users.map((u) => u.id);
  }

  // ----------------------------------------------------------------------- HR: send and track

  async invite(auth: AuthContext, input: JoiningInviteInput, meta: RequestMeta): Promise<JoiningInviteResultDto> {
    this.assertManage(auth);
    const org = auth.organizationId;
    const centre = await this.db.centre.findFirst({ where: { id: input.centreId, organizationId: org } });
    const dept = await this.db.department.findFirst({ where: { id: input.departmentId, organizationId: org } });
    const post = await this.db.designation.findFirst({ where: { id: input.designationId, organizationId: org } });
    if (!centre) throw AppError.badRequest("CENTRE_NOT_FOUND", "That centre does not exist.");
    if (!dept || dept.centreId !== centre.id) throw AppError.badRequest("DEPARTMENT_NOT_IN_CENTRE", "That department does not belong to the centre.");
    if (!post || post.departmentId !== dept.id) throw AppError.badRequest("DESIGNATION_NOT_IN_DEPARTMENT", "That designation does not belong to the department.");
    if (input.reportingManagerId && !(await this.db.employee.findFirst({ where: { id: input.reportingManagerId, organizationId: org, deletedAt: null } }))) throw AppError.badRequest("MANAGER_NOT_FOUND", "The reporting manager does not exist.");
    const email = input.email.toLowerCase();
    if (await this.db.joiningForm.findFirst({ where: { organizationId: org, email, status: { $in: ["SENT", "SUBMITTED", "CHANGES_REQUESTED"] } } })) {
      throw AppError.conflict("FORM_OPEN", "This person already has a joining form in progress.");
    }
    const token = randomSecret(32);
    const row = await this.db.joiningForm.create({
      data: {
        organizationId: org,
        tokenHash: sha256Hex(token),
        name: input.name,
        email,
        mobile: input.mobile,
        centreId: centre.id,
        departmentId: dept.id,
        designationId: post.id,
        employmentType: input.employmentType,
        reportingManagerId: input.reportingManagerId,
        dateOfJoining: input.dateOfJoining,
        status: "SENT",
        details: { firstName: input.name.split(" ")[0] ?? "", lastName: input.name.split(" ").slice(1).join(" "), mobile: input.mobile ?? "", personalEmail: email },
        expiresAt: new Date(Date.now() + LINK_DAYS * DAY_MS),
        createdById: auth.userId,
      },
    });
    await this.audit.record({ action: "joining.invite", entityType: "JoiningForm", entityId: row.id, actor: auth, changes: { name: input.name, dateOfJoining: input.dateOfJoining }, meta });
    const link = this.linkFor(token);
    const sent = await this.email.send(joiningInviteEmail({ to: email, name: input.name, link, joiningDate: input.dateOfJoining, days: LINK_DAYS }));
    return { form: (await this.listDtos([row]))[0]!, link, emailed: sent.delivered, emailReason: sent.reason ?? null };
  }

  async list(auth: AuthContext, q: { page: number; pageSize: number; status?: string; search?: string }) {
    this.assertManage(auth);
    const where: Record<string, unknown> = { organizationId: auth.organizationId, ...(q.status ? { status: q.status } : {}), ...(q.search ? { $or: [{ name: contains(q.search) }, { email: contains(q.search) }] } : {}) };
    const [total, rows] = await Promise.all([this.db.joiningForm.count({ where }), this.db.joiningForm.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize })]);
    return page(await this.listDtos(rows), total, q);
  }

  private async load(auth: AuthContext, id: string): Promise<JoiningFormRow> {
    this.assertManage(auth);
    const row = await this.db.joiningForm.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!row) throw AppError.notFound("Joining form");
    return row;
  }

  private blockers(row: JoiningFormRow): string[] {
    const out: string[] = [];
    if (row.status !== "SUBMITTED") out.push("The new joiner has not submitted the form yet.");
    for (const d of JOINING_DOCUMENTS.filter((x) => x.required)) {
      const doc = row.documents.find((x) => x.key === d.key);
      if (!doc) out.push(`${d.label} is missing.`);
    }
    for (const doc of row.documents) {
      if (doc.status !== "APPROVED") out.push(`${JOINING_DOCUMENTS.find((d) => d.key === doc.key)?.label ?? doc.key} is not approved yet.`);
    }
    return out;
  }

  async get(auth: AuthContext, id: string): Promise<JoiningFormDetailDto> {
    const row = await this.load(auth, id);
    const [item] = await this.listDtos([row]);
    const n = await this.names([row]);
    const reveal = hasPermission(auth.grants, "employee:read_sensitive");
    const s = this.sensitiveOf(row);
    const sensitive = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, reveal || k === "bankName" || k === "bankAccountHolder" || k === "bankIfsc" ? v : mask(v)]));
    const blockers = this.blockers(row);
    return {
      ...item!,
      department: n.department.get(row.departmentId) ?? null,
      employmentType: row.employmentType,
      reportingManager: row.reportingManagerId ? (n.manager.get(row.reportingManagerId) ?? null) : null,
      details: row.details,
      sensitive,
      documents: this.docDtos(row),
      sendBackNote: row.sendBackNote,
      canCreateEmployee: blockers.length === 0,
      blockers,
    };
  }

  /** A fresh private link (the old one stops working). Used to resend, and after sending back. */
  private async rotate(row: JoiningFormRow): Promise<{ token: string; row: JoiningFormRow }> {
    const token = randomSecret(32);
    const updated = await this.db.joiningForm.update({ where: { id: row.id }, data: { tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + LINK_DAYS * DAY_MS) } });
    return { token, row: updated };
  }

  async resend(auth: AuthContext, id: string, meta: RequestMeta): Promise<JoiningInviteResultDto> {
    const row = await this.load(auth, id);
    if (row.status === "CONVERTED" || row.status === "CANCELLED") throw AppError.conflict("FORM_CLOSED", "This form is closed.");
    const { token, row: updated } = await this.rotate(row);
    const link = this.linkFor(token);
    const sent = await this.email.send(joiningInviteEmail({ to: row.email, name: row.name, link, joiningDate: row.dateOfJoining, days: LINK_DAYS }));
    await this.audit.record({ action: "joining.resend", entityType: "JoiningForm", entityId: id, actor: auth, changes: {}, meta });
    return { form: (await this.listDtos([updated]))[0]!, link, emailed: sent.delivered, emailReason: sent.reason ?? null };
  }

  async cancel(auth: AuthContext, id: string, meta: RequestMeta): Promise<JoiningFormListItemDto> {
    const row = await this.load(auth, id);
    if (row.status === "CONVERTED") throw AppError.conflict("FORM_CLOSED", "An employee was already created from this form.");
    const updated = await this.db.joiningForm.update({ where: { id }, data: { status: "CANCELLED" } });
    await this.audit.record({ action: "joining.cancel", entityType: "JoiningForm", entityId: id, actor: auth, changes: {}, meta });
    return (await this.listDtos([updated]))[0]!;
  }

  async download(auth: AuthContext, id: string, key: string, meta: RequestMeta) {
    const row = await this.load(auth, id);
    const doc = row.documents.find((d) => d.key === key);
    if (!doc) throw AppError.notFound("Document");
    const bytes = await this.storage.get(doc.fileKey);
    await this.audit.record({ action: "joining.document_download", entityType: "JoiningForm", entityId: id, actor: auth, changes: { key }, meta });
    return { bytes, mimeType: doc.mimeType, fileName: doc.fileName };
  }

  async decideDocument(auth: AuthContext, id: string, key: string, input: { status: "APPROVED" | "REJECTED"; reason: string | null }, meta: RequestMeta): Promise<JoiningFormDetailDto> {
    const row = await this.load(auth, id);
    if (row.status !== "SUBMITTED") throw AppError.conflict("NOT_SUBMITTED", "Documents can be checked once the new joiner has submitted the form.");
    if (!row.documents.some((d) => d.key === key)) throw AppError.notFound("Document");
    const documents = row.documents.map((d) => (d.key === key ? { ...d, status: input.status, reason: input.status === "REJECTED" ? input.reason : null, decidedById: auth.userId, decidedAt: new Date() } : d));
    await this.db.joiningForm.update({ where: { id }, data: { documents } });
    await this.audit.record({ action: input.status === "APPROVED" ? "joining.document_approve" : "joining.document_reject", entityType: "JoiningForm", entityId: id, actor: auth, changes: { key, reason: input.reason }, meta });
    return this.get(auth, id);
  }

  /** Sends the form back to the new joiner with a note. Gives them a fresh link. */
  async sendBack(auth: AuthContext, id: string, note: string, meta: RequestMeta): Promise<JoiningInviteResultDto> {
    const row = await this.load(auth, id);
    if (row.status !== "SUBMITTED") throw AppError.conflict("NOT_SUBMITTED", "Only a submitted form can be sent back.");
    const { token, row: rotated } = await this.rotate(row);
    const updated = await this.db.joiningForm.update({ where: { id }, data: { status: "CHANGES_REQUESTED", sendBackNote: note } });
    void rotated;
    const link = this.linkFor(token);
    const rejected = row.documents.filter((d) => d.status === "REJECTED").map((d) => `- ${JOINING_DOCUMENTS.find((x) => x.key === d.key)?.label ?? d.key}: ${d.reason ?? ""}`);
    const sent = await this.email.send(joiningSendBackEmail({ to: row.email, name: row.name, link, note: [note, ...rejected].join("\n") }));
    await this.audit.record({ action: "joining.send_back", entityType: "JoiningForm", entityId: id, actor: auth, changes: { note }, meta });
    return { form: (await this.listDtos([updated]))[0]!, link, emailed: sent.delivered, emailReason: sent.reason ?? null };
  }

  /** Creates the employee from the checked form: gets the next ONC code, files the documents, and waits for the joining day. */
  async convert(auth: AuthContext, id: string, workEmail: string, meta: RequestMeta): Promise<JoiningConvertResultDto> {
    const row = await this.load(auth, id);
    const blockers = this.blockers(row);
    if (blockers.length) throw AppError.conflict("NOT_READY", blockers[0]!, { blockers });
    const s = this.sensitiveOf(row);
    const parsed = employeeImportRowSchema.safeParse({
      ...row.details,
      ...s,
      workEmail,
      centreId: row.centreId,
      departmentId: row.departmentId,
      designationId: row.designationId,
      employmentType: row.employmentType,
      reportingManagerId: row.reportingManagerId,
      dateOfJoining: row.dateOfJoining,
    });
    if (!parsed.success) throw AppError.badRequest("FORM_INVALID", `${parsed.error.issues[0]?.path.join(".") ?? "form"}: ${parsed.error.issues[0]?.message ?? "invalid"}`);
    const created = await this.employees.create(auth, parsed.data, meta);
    const employeeId = (created as { id: string }).id;
    await this.db.employee.update({ where: { id: employeeId }, data: { status: "PRE_JOINING" } });
    await this.fileDocuments(auth, row, employeeId);
    await this.db.joiningForm.update({ where: { id }, data: { status: "CONVERTED", employeeId, convertedAt: new Date() } });
    const employee = await this.db.employee.findByIdOrThrow(employeeId);
    await this.audit.record({ action: "joining.convert", entityType: "JoiningForm", entityId: id, actor: auth, changes: { employeeId, employeeCode: employee.employeeCode, workEmail }, meta });
    // If the joining day is today or already past, the sign-in goes out straight away.
    if (row.dateOfJoining <= istDateKey(new Date())) await this.activation.activateOne(employeeId);
    return { employee: { id: employeeId, employeeCode: employee.employeeCode, name: `${employee.firstName} ${employee.lastName}` }, credentialsOn: row.dateOfJoining };
  }

  /** Files each approved document in the employee's record, already verified. The photo also becomes their profile picture. */
  private async fileDocuments(auth: AuthContext, row: JoiningFormRow, employeeId: string) {
    const types = new Map((await this.db.documentType.findMany({ where: { organizationId: auth.organizationId } })).map((t) => [t.code, t]));
    for (const doc of row.documents) {
      const def = JOINING_DOCUMENTS.find((d) => d.key === doc.key);
      const type = def ? types.get(def.docTypeCode) : undefined;
      if (!def || !type) continue;
      await this.db.employeeDocument.create({
        data: { organizationId: auth.organizationId, employeeId, documentTypeId: type.id, title: def.label, fileKey: doc.fileKey, fileName: doc.fileName, mimeType: doc.mimeType, sizeBytes: doc.sizeBytes, expiryDate: null, status: "VERIFIED", verifiedById: auth.userId, verifiedAt: new Date(), uploadedById: auth.userId },
      });
      if (doc.key === "PHOTO" && doc.mimeType.startsWith("image/")) {
        const ext = doc.mimeType === "image/png" ? "png" : doc.mimeType === "image/webp" ? "webp" : "jpg";
        const copy = await this.storage.put("photos", ext, await this.storage.get(doc.fileKey));
        await this.db.employee.update({ where: { id: employeeId }, data: { photoKey: copy, photoMime: doc.mimeType } });
      }
    }
  }

  // ----------------------------------------------------------------------- the new joiner (private link)

  private async byToken(token: string): Promise<JoiningFormRow> {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw AppError.notFound("Joining form");
    const row = await this.db.joiningForm.findFirst({ where: { tokenHash: sha256Hex(token) } });
    if (!row || row.status === "CANCELLED") throw AppError.notFound("Joining form");
    if (row.expiresAt <= new Date() && this.editable(row)) throw AppError.badRequest("LINK_EXPIRED", "This link has expired. Ask HR to send you a new one.");
    return row;
  }

  private async publicDto(row: JoiningFormRow): Promise<JoiningPublicDto> {
    const n = await this.names([row]);
    return {
      name: row.name,
      dateOfJoining: row.dateOfJoining,
      status: row.status,
      canEdit: this.editable(row),
      centre: n.centre.get(row.centreId) ?? null,
      designation: n.designation.get(row.designationId) ?? null,
      details: row.details,
      sensitive: this.sensitiveOf(row),
      documents: this.docDtos(row),
      sendBackNote: row.status === "CHANGES_REQUESTED" ? row.sendBackNote : null,
    };
  }

  async publicGet(token: string): Promise<JoiningPublicDto> {
    return this.publicDto(await this.byToken(token));
  }

  /** Looks up the bank and branch for an IFSC code, so the new joiner does not type the bank name. Needs a valid link so it is not an open proxy. */
  async publicIfsc(token: string, code: string): Promise<{ ifsc: string; bank: string; branch: string | null; city: string | null }> {
    await this.byToken(token);
    const ifsc = code.trim().toUpperCase();
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw AppError.badRequest("INVALID_IFSC", "An IFSC code has 11 characters, for example HDFC0001234.");
    let res: Response;
    try {
      res = await fetch(`https://ifsc.razorpay.com/${ifsc}`, { signal: AbortSignal.timeout(5000) });
    } catch {
      throw AppError.badRequest("IFSC_LOOKUP_UNAVAILABLE", "Could not look up the bank right now. Type the bank name yourself.");
    }
    if (res.status === 404) throw AppError.notFound("IFSC code");
    if (!res.ok) throw AppError.badRequest("IFSC_LOOKUP_UNAVAILABLE", "Could not look up the bank right now. Type the bank name yourself.");
    const j = (await res.json()) as { BANK?: string; BRANCH?: string; CITY?: string };
    if (!j.BANK) throw AppError.notFound("IFSC code");
    return { ifsc, bank: j.BANK, branch: j.BRANCH ?? null, city: j.CITY ?? null };
  }

  async publicSave(token: string, draft: Record<string, string>): Promise<JoiningPublicDto> {
    const row = await this.byToken(token);
    if (!this.editable(row)) throw AppError.conflict("FORM_LOCKED", "The form was submitted. HR will contact you if anything needs to change.");
    const details = { ...row.details };
    const sensitive = this.sensitiveOf(row);
    for (const [k, raw] of Object.entries(draft)) {
      const v = raw.trim();
      if (DETAIL_KEYS.includes(k)) details[k] = v;
      else if (SENSITIVE_KEYS.includes(k)) sensitive[k] = k === "pan" || k === "bankIfsc" ? v.toUpperCase() : k === "aadhaar" ? v.replace(/\s/g, "") : v;
    }
    const updated = await this.db.joiningForm.update({ where: { id: row.id }, data: { details, sensitiveEnc: this.sealSensitive(row.id, sensitive) } });
    return this.publicDto(updated);
  }

  async publicUpload(token: string, key: string, file: { buffer: Buffer; originalname: string; size: number } | undefined): Promise<JoiningPublicDto> {
    const row = await this.byToken(token);
    if (!this.editable(row)) throw AppError.conflict("FORM_LOCKED", "The form was submitted.");
    const def = JOINING_DOCUMENTS.find((d) => d.key === key);
    if (!def) throw AppError.badRequest("UNKNOWN_DOCUMENT", "That is not a document on this form.");
    const existing = row.documents.find((d) => d.key === key);
    if (existing?.status === "APPROVED") throw AppError.conflict("ALREADY_APPROVED", "HR already approved this document.");
    if (!file) throw AppError.badRequest("FILE_REQUIRED", "Choose a file to upload.");
    if (file.size > MAX_JOINING_FILE_BYTES) throw AppError.badRequest("FILE_TOO_LARGE", "The file is larger than 8 MB.");
    const kind = KINDS.find((k) => k.matches(file.buffer));
    if (!kind) throw AppError.badRequest("FILE_TYPE_NOT_ALLOWED", "Upload a PDF, JPEG, PNG, WebP or Word (.docx) file.");
    if (key === "PHOTO" && !kind.mime.startsWith("image/")) throw AppError.badRequest("PHOTO_MUST_BE_IMAGE", "The photo must be a JPEG, PNG or WebP picture.");
    const fileKey = await this.storage.put("joining", kind.ext, file.buffer);
    const fresh: JoiningDocumentRow = { key, fileKey, fileName: file.originalname.replace(/[\\/\r\n"]/g, "_").slice(0, 120) || "document", mimeType: kind.mime, sizeBytes: file.size, status: "PENDING", reason: null, uploadedAt: new Date(), decidedById: null, decidedAt: null };
    const documents = [...row.documents.filter((d) => d.key !== key), fresh];
    try {
      const updated = await this.db.joiningForm.update({ where: { id: row.id }, data: { documents } });
      if (existing) await this.storage.remove(existing.fileKey).catch(() => undefined);
      return this.publicDto(updated);
    } catch (e) {
      await this.storage.remove(fileKey).catch(() => undefined);
      throw e;
    }
  }

  async publicRemove(token: string, key: string): Promise<JoiningPublicDto> {
    const row = await this.byToken(token);
    if (!this.editable(row)) throw AppError.conflict("FORM_LOCKED", "The form was submitted.");
    const existing = row.documents.find((d) => d.key === key);
    if (!existing) return this.publicDto(row);
    if (existing.status === "APPROVED") throw AppError.conflict("ALREADY_APPROVED", "HR already approved this document.");
    const updated = await this.db.joiningForm.update({ where: { id: row.id }, data: { documents: row.documents.filter((d) => d.key !== key) } });
    await this.storage.remove(existing.fileKey).catch(() => undefined);
    return this.publicDto(updated);
  }

  async publicSubmit(token: string, meta: RequestMeta): Promise<JoiningPublicDto> {
    const row = await this.byToken(token);
    if (!this.editable(row)) throw AppError.conflict("FORM_LOCKED", "The form was already submitted.");
    const parsed = joiningDetailsSchema.safeParse({ ...row.details, ...this.sensitiveOf(row) });
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
      throw AppError.badRequest("FORM_INCOMPLETE", parsed.error.issues[0]?.message ?? "Some details are missing or wrong.", { fields, issues: parsed.error.issues.map((i) => ({ field: String(i.path[0]), message: i.message })) });
    }
    const missing = JOINING_DOCUMENTS.filter((d) => d.required && !row.documents.some((x) => x.key === d.key)).map((d) => d.label);
    if (missing.length) throw AppError.badRequest("DOCUMENTS_MISSING", `Upload: ${missing.join(", ")}.`, { missing });
    const stillRejected = row.documents.filter((d) => d.status === "REJECTED").map((d) => JOINING_DOCUMENTS.find((x) => x.key === d.key)?.label ?? d.key);
    if (stillRejected.length) throw AppError.badRequest("REPLACE_REJECTED", `HR rejected: ${stillRejected.join(", ")}. Upload a new copy.`, { rejected: stillRejected });
    const updated = await this.db.joiningForm.update({ where: { id: row.id }, data: { status: "SUBMITTED", submittedAt: new Date(), sendBackNote: null } });
    await this.audit.record({ action: "joining.submit", entityType: "JoiningForm", entityId: row.id, organizationId: row.organizationId, actorEmail: row.email, changes: { name: row.name }, meta });
    await this.notifications.notify(await this.hrUsers(row.organizationId), { organizationId: row.organizationId, kind: "joining.submitted", title: `${row.name} submitted the joining form`, body: "Check their documents and create the employee.", link: `/joining/${row.id}` });
    return this.publicDto(updated);
  }
}
