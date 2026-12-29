import { Inject, Injectable } from "@nestjs/common";
import { BGV_CHECK_TYPES, bgvOverallStatus, checkBgvFormat, panSurnameMatches, type BgvCheckType } from "@peopleos/business-rules";
import type { BgvItemRow } from "@peopleos/database";
import type { BgvSubmitInput, BgvVerifyInput } from "@peopleos/validation";
import type { BgvItemDto, BgvRecordDto, BgvStatusRowDto } from "@peopleos/shared-types";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { cleanName, KINDS } from "../documents/documents.service";
import { FieldEncryption } from "../crypto/field-encryption";
import { EmployeesService } from "../employees/employees.service";
import { DB, type Db } from "../infra/infra.module";
import { StorageService } from "../storage/storage.service";

export const MAX_BGV_FILE_BYTES = 8 * 1024 * 1024;

/** Checks whose value is itself meaningful (a number, an email, a contact), not only an attachment. */
const NEEDS_VALUE = new Set<string>(["PAN", "AADHAAR", "PERSONAL_EMAIL", "PERSONAL_MOBILE", "BANK_PROOF", "REFERENCE_1", "REFERENCE_2"]);

@Injectable()
export class BgvService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly storage: StorageService,
    private readonly crypto: FieldEncryption,
  ) {}

  private async target(auth: AuthContext, employeeId: string, permission: "bgv:read" | "bgv:submit" | "bgv:verify") {
    const employee = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee) throw AppError.notFound("Employee");
    const ctx = await this.employees.contextFor(employeeId);
    this.access.assertVisible(auth, permission, ctx, "Employee");
    return { employee, ctx };
  }

  /** What's wrong with a value compared to what is already on the employee's own profile, if anything. */
  private mismatchOf(checkType: BgvCheckType, value: string, employee: { lastName: string; personalEmail: string | null; mobile: string | null; workEmail: string | null; currentAddress: string | null; bankIfsc: string | null; bankAccountLast4: string | null; panHash: string | null; aadhaarHash: string | null }): string | null {
    const v = value.trim();
    switch (checkType) {
      case "PAN": {
        const pan = v.toUpperCase();
        if (!panSurnameMatches(pan, employee.lastName)) return "The 5th letter does not match this employee's surname";
        if (employee.panHash && this.crypto.blindIndex(pan, "pan") !== employee.panHash) return "Different from the PAN already on this employee's profile";
        return null;
      }
      case "AADHAAR": {
        const a = v.replace(/\s/g, "");
        if (employee.aadhaarHash && this.crypto.blindIndex(a, "aadhaar") !== employee.aadhaarHash) return "Different from the Aadhaar number already on this employee's profile";
        return null;
      }
      case "PERSONAL_EMAIL": {
        const domain = v.toLowerCase().split("@")[1];
        const companyDomain = employee.workEmail?.toLowerCase().split("@")[1];
        if (companyDomain && domain === companyDomain) return "This is a company email address, not a personal one";
        if (employee.personalEmail && employee.personalEmail.toLowerCase() !== v.toLowerCase()) return "Different from the personal email already on this employee's profile";
        return null;
      }
      case "PERSONAL_MOBILE": {
        const digits = v.replace(/[^\d]/g, "").slice(-10);
        const onFile = employee.mobile?.replace(/[^\d]/g, "").slice(-10);
        if (onFile && onFile !== digits) return "Different from the mobile number already on this employee's profile";
        return null;
      }
      case "BANK_PROOF": {
        const [ifsc, account] = v.split(/\s+/);
        if (employee.bankIfsc && ifsc && ifsc.toUpperCase() !== employee.bankIfsc.toUpperCase()) return "The IFSC is different from the one on this employee's profile";
        if (employee.bankAccountLast4 && account && account.slice(-4) !== employee.bankAccountLast4) return "The account number is different from the one on this employee's profile";
        return null;
      }
      case "ADDRESS_PROOF": {
        if (employee.currentAddress && employee.currentAddress.trim().toLowerCase() !== v.toLowerCase()) return "Different from the current address already on this employee's profile";
        return null;
      }
      default:
        return null;
    }
  }

  private present(items: Map<string, BgvItemRow>, auth: AuthContext, verifiedNames: Map<string, string>, can: { submit: boolean; verify: boolean; ownEmployee: boolean }): BgvItemDto[] {
    return BGV_CHECK_TYPES.map((c): BgvItemDto => {
      const row = items.get(c.code);
      const status = row?.status ?? "PENDING";
      return {
        checkType: c.code,
        label: c.label,
        optional: c.optional,
        needsAttachment: c.needsAttachment,
        value: row?.value ?? null,
        fileName: row?.fileName ?? null,
        notApplicable: row?.notApplicable ?? false,
        status,
        mismatch: row?.mismatch ?? false,
        mismatchNote: row?.mismatchNote ?? null,
        hrRemarks: row?.hrRemarks ?? null,
        verifiedBy: row?.verifiedById ? (verifiedNames.get(row.verifiedById) ?? null) : null,
        verifiedAt: row?.verifiedAt?.toISOString() ?? null,
        submittedAt: row?.submittedAt?.toISOString() ?? null,
        can: {
          submit: can.submit && can.ownEmployee && status !== "VERIFIED" && status !== "WAIVED",
          verify: can.verify && !can.ownEmployee && status !== "VERIFIED" && status !== "WAIVED",
        },
      };
    });
  }

  async getFor(auth: AuthContext, employeeId: string): Promise<BgvRecordDto> {
    const { ctx } = await this.target(auth, employeeId, "bgv:read");
    const [record, rows] = await Promise.all([
      this.db.bgvRecord.findFirst({ where: { employeeId, organizationId: auth.organizationId } }),
      this.db.bgvItem.findMany({ where: { employeeId, organizationId: auth.organizationId } }),
    ]);
    const items = new Map(rows.map((r) => [r.checkType, r]));
    const verifiers = await this.db.user.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.verifiedById).filter((x): x is string => !!x))] } } });
    const names = new Map(verifiers.map((u) => [u.id, u.displayName]));
    const can = {
      submit: this.access.allowed(auth, "bgv:submit", ctx),
      verify: this.access.allowed(auth, "bgv:verify", ctx),
      ownEmployee: auth.employeeId === employeeId,
    };
    const itemDtos = this.present(items, auth, names, can);
    const summary = {
      total: itemDtos.length,
      verifiedOrWaived: itemDtos.filter((i) => i.status === "VERIFIED" || i.status === "WAIVED").length,
      rejected: itemDtos.filter((i) => i.status === "REJECTED").length,
      submitted: itemDtos.filter((i) => i.status !== "PENDING" || i.value || i.fileName || i.notApplicable).length,
    };
    const progress = {
      total: itemDtos.length,
      verified: itemDtos.filter((i) => i.status === "VERIFIED").length,
      pending: itemDtos.filter((i) => i.status === "PENDING").length,
      rejected: summary.rejected,
      waived: itemDtos.filter((i) => i.status === "WAIVED").length,
      notApplicable: itemDtos.filter((i) => i.notApplicable).length,
    };
    return {
      employeeId,
      consent: record?.consent ?? false,
      consentOn: record?.consentOn?.toISOString() ?? null,
      items: itemDtos,
      progress,
      overallStatus: bgvOverallStatus(summary),
      can: { submit: can.submit && can.ownEmployee, verify: can.verify && !can.ownEmployee },
    };
  }

  async consent(auth: AuthContext, employeeId: string, meta: RequestMeta) {
    await this.target(auth, employeeId, "bgv:submit");
    const existing = await this.db.bgvRecord.findFirst({ where: { employeeId, organizationId: auth.organizationId } });
    if (existing?.consent) return this.getFor(auth, employeeId);
    await this.db.transaction(async (tx) => {
      if (existing) {
        await this.db.bgvRecord.update({ where: { id: existing.id }, data: { consent: true, consentOn: new Date() }, tx });
      } else {
        await this.db.bgvRecord.create({ data: { organizationId: auth.organizationId, employeeId, consent: true, consentOn: new Date() }, tx });
      }
      await this.audit.record({ action: "bgv.consent", entityType: "BgvRecord", entityId: employeeId, actor: auth, changes: { employeeId }, meta }, tx);
    });
    return this.getFor(auth, employeeId);
  }

  async submit(auth: AuthContext, employeeId: string, input: BgvSubmitInput, file: { buffer: Buffer; originalname: string; size: number } | undefined, meta: RequestMeta) {
    const { employee } = await this.target(auth, employeeId, "bgv:submit");
    const catalog = BGV_CHECK_TYPES.find((c) => c.code === input.checkType);
    if (!catalog) throw AppError.badRequest("UNKNOWN_CHECK_TYPE", "That is not a recognised check");
    const record = await this.db.bgvRecord.findFirst({ where: { employeeId, organizationId: auth.organizationId } });
    if (!record?.consent) throw AppError.conflict("CONSENT_REQUIRED", "Give consent before submitting any item.");

    const existing = await this.db.bgvItem.findFirst({ where: { employeeId, organizationId: auth.organizationId, checkType: input.checkType } });
    if (existing && (existing.status === "VERIFIED" || existing.status === "WAIVED")) {
      throw AppError.conflict("ALREADY_DECIDED", "This item has already been verified or waived by HR.");
    }

    const notApplicable = catalog.optional && input.notApplicable;
    let mismatch = false;
    let mismatchNote: string | null = null;
    let value = existing?.value ?? null;

    if (!notApplicable) {
      if (NEEDS_VALUE.has(input.checkType) && !input.value) throw AppError.badRequest("VALUE_REQUIRED", `${catalog.label} needs a value`);
      if (input.value) {
        const fmt = checkBgvFormat(input.checkType, input.value);
        if (!fmt.valid) throw AppError.badRequest("INVALID_VALUE", fmt.reason ?? "That value is not valid");
        value = input.value;
        const note = this.mismatchOf(input.checkType as BgvCheckType, input.value, employee);
        mismatch = !!note;
        mismatchNote = note;
      }
      if (catalog.needsAttachment && !file && !existing?.fileKey) throw AppError.badRequest("ATTACHMENT_REQUIRED", `${catalog.label} needs a file`);
    }

    let fileFields: Partial<BgvItemRow> = {};
    let oldFileKey: string | null = null;
    if (file) {
      if (file.size > MAX_BGV_FILE_BYTES) throw AppError.badRequest("FILE_TOO_LARGE", "The file is larger than 8 MB.");
      const kind = KINDS.find((k) => k.matches(file.buffer));
      if (!kind) throw AppError.badRequest("FILE_TYPE_NOT_ALLOWED", "Upload a PDF, JPEG, PNG, WebP or Word (.docx) file.");
      const fileKey = await this.storage.put("bgv", kind.ext, file.buffer);
      oldFileKey = existing?.fileKey ?? null;
      fileFields = { fileKey, fileName: cleanName(file.originalname), mimeType: kind.mime, sizeBytes: file.size };
    }

    try {
      await this.db.transaction(async (tx) => {
        const data = {
          organizationId: auth.organizationId,
          employeeId,
          checkType: input.checkType,
          value,
          notApplicable,
          status: "PENDING" as const,
          mismatch,
          mismatchNote,
          hrRemarks: null,
          verifiedById: null,
          verifiedAt: null,
          submittedAt: new Date(),
          ...fileFields,
        };
        if (existing) await this.db.bgvItem.update({ where: { id: existing.id }, data, tx });
        else await this.db.bgvItem.create({ data, tx });
        await this.audit.record({ action: "bgv.submit", entityType: "BgvItem", entityId: employeeId, actor: auth, changes: diff(existing ? { status: existing.status, notApplicable: existing.notApplicable } : null, { checkType: input.checkType, status: "PENDING", notApplicable, mismatch, employeeId }), meta }, tx);
      });
      if (oldFileKey) await this.storage.remove(oldFileKey).catch(() => undefined);
    } catch (e) {
      if (fileFields.fileKey) await this.storage.remove(fileFields.fileKey as string).catch(() => undefined);
      throw e;
    }
    return this.getFor(auth, employeeId);
  }

  async verify(auth: AuthContext, employeeId: string, checkType: string, input: BgvVerifyInput, meta: RequestMeta) {
    await this.target(auth, employeeId, "bgv:verify");
    if (employeeId === auth.employeeId) throw AppError.forbidden("SELF_VERIFICATION", "You cannot verify your own background verification. Someone else must.");
    const item = await this.db.bgvItem.findFirst({ where: { employeeId, organizationId: auth.organizationId, checkType } });
    if (!item) throw AppError.notFound("Item");
    await this.db.transaction(async (tx) => {
      await this.db.bgvItem.update({
        where: { id: item.id },
        data: { status: input.status, verifiedById: auth.userId, verifiedAt: new Date(), hrRemarks: input.status === "REJECTED" ? input.remarks : (input.remarks ?? item.hrRemarks) },
        tx,
      });
      await this.audit.record({ action: `bgv.${input.status.toLowerCase()}`, entityType: "BgvItem", entityId: employeeId, actor: auth, changes: { employeeId, checkType, remarks: input.remarks }, meta }, tx);
    });
    return this.getFor(auth, employeeId);
  }

  async download(auth: AuthContext, employeeId: string, checkType: string, meta: RequestMeta) {
    await this.target(auth, employeeId, "bgv:read");
    const item = await this.db.bgvItem.findFirst({ where: { employeeId, organizationId: auth.organizationId, checkType } });
    if (!item?.fileKey) throw AppError.notFound("File");
    const bytes = await this.storage.get(item.fileKey);
    await this.audit.record({ action: "bgv.download", entityType: "BgvItem", entityId: employeeId, actor: auth, changes: { employeeId, checkType }, meta });
    return { bytes, mimeType: item.mimeType ?? "application/octet-stream", fileName: item.fileName ?? "document" };
  }

  /** HR's dashboard: every employee in scope, with their progress, optionally filtered to one status. */
  async status(auth: AuthContext, filter?: string): Promise<BgvStatusRowDto[]> {
    this.access.assert(auth, "bgv:verify", {});
    const where = { organizationId: auth.organizationId, deletedAt: null, status: { $ne: "ARCHIVED" } };
    const employeesList = await this.db.employee.findMany({ where, orderBy: [{ employeeCode: "asc" }] });
    const ids = employeesList.map((e) => e.id);
    const [records, items] = await Promise.all([
      this.db.bgvRecord.findMany({ where: { organizationId: auth.organizationId, employeeId: { $in: ids } } }),
      this.db.bgvItem.findMany({ where: { organizationId: auth.organizationId, employeeId: { $in: ids } } }),
    ]);
    const consentByEmployee = new Map(records.map((r) => [r.employeeId, r.consent]));
    const itemsByEmployee = new Map<string, BgvItemRow[]>();
    for (const i of items) itemsByEmployee.set(i.employeeId, [...(itemsByEmployee.get(i.employeeId) ?? []), i]);
    const total = BGV_CHECK_TYPES.length;
    const rows: BgvStatusRowDto[] = employeesList.map((e) => {
      const own = itemsByEmployee.get(e.id) ?? [];
      const verified = own.filter((i) => i.status === "VERIFIED" || i.status === "WAIVED").length;
      const rejected = own.filter((i) => i.status === "REJECTED").length;
      const submitted = own.filter((i) => i.status !== "PENDING" || i.value || i.fileName || i.notApplicable).length;
      const overallStatus = bgvOverallStatus({ total, verifiedOrWaived: verified, rejected, submitted });
      return { employeeId: e.id, employeeCode: e.employeeCode, name: `${e.firstName} ${e.lastName}`, consent: consentByEmployee.get(e.id) ?? false, total, verified, rejected, overallStatus };
    });
    return filter ? rows.filter((r) => r.overallStatus === filter) : rows;
  }
}
