import { Inject, Injectable } from "@nestjs/common";
import { contains, type DocumentTypeRow, type EmployeeDocumentRow } from "@peopleos/database";
import { hasPermission, istDateKey } from "@peopleos/business-rules";
import type { DocumentTypeInput, DocumentUploadInput, DocumentVerifyInput } from "@peopleos/validation";
import type { EmployeeDocumentDto, EmployeeDocumentsDto } from "@peopleos/shared-types";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { DB, type Db } from "../infra/infra.module";
import { page } from "../org/list";
import { StorageService } from "../storage/storage.service";

export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;
const MAX_PER_EMPLOYEE = 100;

/** What we accept, identified by the file's own first bytes, never by the name or the type the browser claims. */
export const KINDS: { mime: string; ext: string; matches: (b: Buffer) => boolean }[] = [
  { mime: "application/pdf", ext: "pdf", matches: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  { mime: "image/jpeg", ext: "jpg", matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", ext: "png", matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", ext: "webp", matches: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx", matches: (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04 },
];

/** A file name that is safe to show and to put in a download header. */
export const cleanName = (name: string) => name.replace(/[\\/\r\n"]/g, "_").replace(/[^\x20-\x7e\u00a0-\uffff]/g, "_").trim().slice(0, 120) || "document";

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

@Injectable()
export class DocumentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly storage: StorageService,
  ) {}

  // ----------------------------------------------------------------------- types

  async listTypes(auth: AuthContext, q: { page: number; pageSize: number; search?: string; isActive?: boolean }) {
    const g = auth.grants;
    if (!hasPermission(g, "document:read") && !hasPermission(g, "document:upload") && !hasPermission(g, "document:manage")) throw AppError.forbidden();
    const where = {
      organizationId: auth.organizationId,
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(q.search ? { $or: [{ name: contains(q.search) }, { code: contains(q.search) }] } : {}),
    };
    const [total, items] = await Promise.all([
      this.db.documentType.count({ where }),
      this.db.documentType.findMany({ where, orderBy: [{ isActive: "desc" }, { name: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return page(items, total, q);
  }

  async createType(auth: AuthContext, input: DocumentTypeInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "document:manage");
    return this.db.transaction(async (tx) => {
      const row = await this.db.documentType.create({ data: { ...input, organizationId: auth.organizationId }, tx });
      await this.audit.record({ action: "document_type.create", entityType: "DocumentType", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  async updateType(auth: AuthContext, id: string, input: Omit<DocumentTypeInput, "code">, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "document:manage");
    return this.db.transaction(async (tx) => {
      const before = await this.db.documentType.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Document type");
      const after = await this.db.documentType.update({ where: { id }, data: input, tx });
      await this.audit.record({ action: "document_type.update", entityType: "DocumentType", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setTypeActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "document:manage");
    return this.db.transaction(async (tx) => {
      const before = await this.db.documentType.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Document type");
      const after = await this.db.documentType.update({ where: { id }, data: { isActive }, tx });
      await this.audit.record({ action: isActive ? "document_type.activate" : "document_type.deactivate", entityType: "DocumentType", entityId: id, actor: auth, changes: diff({ isActive: before.isActive }, { isActive }), meta }, tx);
      return after;
    });
  }

  // ------------------------------------------------------------------- documents

  private async target(auth: AuthContext, employeeId: string, permission: "document:read" | "document:upload" | "document:verify" | "document:manage") {
    const employee = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee) throw AppError.notFound("Employee");
    const ctx = await this.employees.contextFor(employeeId);
    this.access.assertVisible(auth, permission, ctx, "Employee");
    return { employee, ctx };
  }

  private present(auth: AuthContext, rows: EmployeeDocumentRow[], types: Map<string, DocumentTypeRow>, names: Map<string, string>, can: { verify: boolean; manage: boolean; ownEmployee: boolean }): EmployeeDocumentDto[] {
    const today = istDateKey(new Date());
    const soon = addDays(today, 30);
    return rows.map((r) => {
      const t = types.get(r.documentTypeId);
      const mine = r.uploadedById === auth.userId;
      return {
        id: r.id,
        type: { id: r.documentTypeId, code: t?.code ?? "", name: t?.name ?? "Document" },
        title: r.title,
        fileName: r.fileName,
        mimeType: r.mimeType,
        sizeBytes: r.sizeBytes,
        expiryDate: r.expiryDate,
        expired: !!r.expiryDate && r.expiryDate < today,
        expiringSoon: !!r.expiryDate && r.expiryDate >= today && r.expiryDate <= soon,
        status: r.status,
        verifiedBy: r.verifiedById ? (names.get(r.verifiedById) ?? null) : null,
        verifiedAt: r.verifiedAt?.toISOString() ?? null,
        rejectionReason: r.rejectionReason,
        uploadedBy: names.get(r.uploadedById) ?? null,
        createdAt: r.createdAt.toISOString(),
        can: {
          // Nobody verifies their own document: someone else must look at it.
          verify: can.verify && r.status !== "VERIFIED" && !can.ownEmployee,
          remove: can.manage || (mine && r.status !== "VERIFIED"),
        },
      };
    });
  }

  async listFor(auth: AuthContext, employeeId: string): Promise<EmployeeDocumentsDto> {
    const { ctx } = await this.target(auth, employeeId, "document:read");
    const rows = await this.db.employeeDocument.findMany({ where: { employeeId, deletedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    const types = new Map((await this.db.documentType.findMany({ where: { organizationId: auth.organizationId } })).map((t) => [t.id, t]));
    const users = await this.db.user.findMany({ where: { id: { $in: [...new Set(rows.flatMap((r) => [r.uploadedById, r.verifiedById]).filter((x): x is string => !!x))] } } });
    const names = new Map(users.map((u) => [u.id, u.displayName]));
    const has = new Set(rows.filter((r) => r.status !== "REJECTED").map((r) => r.documentTypeId));
    const can = {
      verify: this.access.allowed(auth, "document:verify", ctx),
      manage: this.access.allowed(auth, "document:manage", ctx),
      ownEmployee: auth.employeeId === employeeId,
    };
    return {
      items: this.present(auth, rows, types, names, can),
      missingRequired: [...types.values()].filter((t) => t.required && t.isActive && !has.has(t.id)).map((t) => ({ id: t.id, name: t.name })),
      can: { upload: this.access.allowed(auth, "document:upload", ctx) },
    };
  }

  async upload(auth: AuthContext, employeeId: string, file: { buffer: Buffer; originalname: string; size: number } | undefined, input: DocumentUploadInput, meta: RequestMeta) {
    await this.target(auth, employeeId, "document:upload");
    if (!file) throw AppError.badRequest("FILE_REQUIRED", "Choose a file to upload.");
    if (file.size > MAX_DOCUMENT_BYTES) throw AppError.badRequest("FILE_TOO_LARGE", "The file is larger than 8 MB.");
    const kind = KINDS.find((k) => k.matches(file.buffer));
    if (!kind) throw AppError.badRequest("FILE_TYPE_NOT_ALLOWED", "Upload a PDF, JPEG, PNG, WebP or Word (.docx) file.");
    const type = await this.db.documentType.findFirst({ where: { id: input.documentTypeId, organizationId: auth.organizationId } });
    if (!type || !type.isActive) throw AppError.badRequest("DOCUMENT_TYPE_NOT_FOUND", "That document type is not available.");
    if (type.hasExpiry && !input.expiryDate) throw AppError.badRequest("EXPIRY_REQUIRED", `${type.name} needs an expiry date.`);
    if ((await this.db.employeeDocument.count({ where: { employeeId, deletedAt: null } })) >= MAX_PER_EMPLOYEE) throw AppError.conflict("TOO_MANY_DOCUMENTS", "This employee already has the maximum number of documents.");

    const fileKey = await this.storage.put("documents", kind.ext, file.buffer);
    try {
      const row = await this.db.transaction(async (tx) => {
        const created = await this.db.employeeDocument.create({
          data: {
            organizationId: auth.organizationId,
            employeeId,
            documentTypeId: type.id,
            title: input.title,
            fileKey,
            fileName: cleanName(file.originalname),
            mimeType: kind.mime,
            sizeBytes: file.size,
            expiryDate: type.hasExpiry ? input.expiryDate : null,
            status: "PENDING",
            uploadedById: auth.userId,
          },
          tx,
        });
        await this.audit.record({ action: "document.upload", entityType: "EmployeeDocument", entityId: created.id, actor: auth, changes: { employeeId, type: type.code, fileName: created.fileName, sizeBytes: created.sizeBytes }, meta }, tx);
        return created;
      });
      return (await this.listFor(auth, employeeId)).items.find((i) => i.id === row.id)!;
    } catch (e) {
      await this.storage.remove(fileKey).catch(() => undefined);
      throw e;
    }
  }

  private async loadDoc(auth: AuthContext, docId: string) {
    const doc = await this.db.employeeDocument.findFirst({ where: { id: docId, organizationId: auth.organizationId, deletedAt: null } });
    if (!doc) throw AppError.notFound("Document");
    return doc;
  }

  /** The file itself, for anyone allowed to read this employee's documents. Every download is audited. */
  async download(auth: AuthContext, docId: string, meta: RequestMeta) {
    const doc = await this.loadDoc(auth, docId);
    await this.target(auth, doc.employeeId, "document:read");
    const bytes = await this.storage.get(doc.fileKey);
    await this.audit.record({ action: "document.download", entityType: "EmployeeDocument", entityId: doc.id, actor: auth, changes: { employeeId: doc.employeeId }, meta });
    return { bytes, mimeType: doc.mimeType, fileName: doc.fileName };
  }

  async verify(auth: AuthContext, docId: string, input: DocumentVerifyInput, meta: RequestMeta) {
    const doc = await this.loadDoc(auth, docId);
    await this.target(auth, doc.employeeId, "document:verify");
    if (doc.employeeId === auth.employeeId) throw AppError.forbidden("SELF_VERIFICATION", "You cannot verify your own document. Someone else must.");
    await this.db.transaction(async (tx) => {
      await this.db.employeeDocument.update({
        where: { id: docId },
        data: { status: input.status, verifiedById: auth.userId, verifiedAt: new Date(), rejectionReason: input.status === "REJECTED" ? input.reason : null },
        tx,
      });
      await this.audit.record({ action: input.status === "VERIFIED" ? "document.verify" : "document.reject", entityType: "EmployeeDocument", entityId: docId, actor: auth, changes: { employeeId: doc.employeeId, reason: input.reason }, meta }, tx);
    });
    return (await this.listFor(auth, doc.employeeId)).items.find((i) => i.id === docId)!;
  }

  /** Marks a document deleted. The stored file is kept so the audit trail stays meaningful. */
  async remove(auth: AuthContext, docId: string, meta: RequestMeta) {
    const doc = await this.loadDoc(auth, docId);
    const { ctx } = await this.target(auth, doc.employeeId, "document:read");
    const manager = this.access.allowed(auth, "document:manage", ctx);
    if (!manager) {
      if (doc.uploadedById !== auth.userId) throw AppError.forbidden();
      if (doc.status === "VERIFIED") throw AppError.conflict("ALREADY_VERIFIED", "A verified document can only be removed by HR.");
    }
    await this.db.transaction(async (tx) => {
      await this.db.employeeDocument.update({ where: { id: docId }, data: { deletedAt: new Date() }, tx });
      await this.audit.record({ action: "document.delete", entityType: "EmployeeDocument", entityId: docId, actor: auth, changes: { employeeId: doc.employeeId, fileName: doc.fileName }, meta }, tx);
    });
  }
}
