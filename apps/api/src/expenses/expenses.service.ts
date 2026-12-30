import { Inject, Injectable } from "@nestjs/common";
import { hasPermission } from "@peopleos/business-rules";
import type { ExpenseCategoryRow, ExpenseClaimRow } from "@peopleos/database";
import type { ExpenseCategoryDto, ExpenseClaimDto } from "@peopleos/shared-types";
import type { DecisionInput, ExpenseCategoryInput, ExpenseClaimInput } from "@peopleos/validation";
import { istDateKey } from "@peopleos/business-rules";
import { AccessService } from "../access/access.service";
import { ApprovalFlowService, type Flow } from "../approval-flow/approval-flow.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { sniffImage } from "../employees/image-kind";
import { DB, type Db } from "../infra/infra.module";
import { NotificationsService } from "../notifications/notifications.service";
import { page } from "../org/list";
import { StorageService } from "../storage/storage.service";

export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const BACKDATE_DAYS = 90;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rupees = (paise: number) => paise / 100;
const inr = (paise: number) => `₹${rupees(paise).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const flowOf = (r: ExpenseClaimRow): Flow => ({ steps: r.steps?.length ? r.steps : [{ approver: "MANAGER", roleKey: null }], step: r.step ?? 0, trail: r.trail ?? [] });

/** What an organization can claim, until HR sets its own. */
const DEFAULT_CATEGORIES: { code: string; name: string; maxPerClaimPaise: number | null; requiresReceipt: boolean }[] = [
  { code: "TRAVEL", name: "Travel", maxPerClaimPaise: null, requiresReceipt: true },
  { code: "FOOD", name: "Food and refreshments", maxPerClaimPaise: 150_000, requiresReceipt: true },
  { code: "STAY", name: "Accommodation", maxPerClaimPaise: null, requiresReceipt: true },
  { code: "SUPPLIES", name: "Medical and office supplies", maxPerClaimPaise: null, requiresReceipt: true },
  { code: "OTHER", name: "Other", maxPerClaimPaise: 50_000, requiresReceipt: false },
];

/** A receipt is a picture, a PDF or an Excel sheet, recognised by the file's own first bytes. */
function sniffReceipt(bytes: Buffer): { mime: string; ext: string } | null {
  if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  // .xlsx is a zip archive; the older .xls is an OLE compound file.
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" };
  if (bytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return { mime: "application/vnd.ms-excel", ext: "xls" };
  return sniffImage(bytes);
}

/**
 * Expense claims: an employee claims money spent for work, with a receipt. It goes through the
 * approval flow (by amount, if HR wants a second step for big claims), and finance then marks it
 * paid. Payroll will later pick up approved, unpaid claims.
 */
@Injectable()
export class ExpensesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly flow: ApprovalFlowService,
    private readonly employees: EmployeesService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
  ) {}

  // -------------------------------------------------------------------- categories

  private catDto(c: ExpenseCategoryRow): ExpenseCategoryDto {
    return { id: c.id, code: c.code, name: c.name, maxPerClaim: c.maxPerClaimPaise === null ? null : rupees(c.maxPerClaimPaise), requiresReceipt: c.requiresReceipt, isActive: c.isActive };
  }

  async categories(auth: AuthContext, q: { page: number; pageSize: number; isActive?: boolean }) {
    if (!hasPermission(auth.grants, "expense:claim") && !hasPermission(auth.grants, "expense:manage")) throw AppError.forbidden();
    if ((await this.db.expenseCategory.count({ where: { organizationId: auth.organizationId } })) === 0) {
      for (const c of DEFAULT_CATEGORIES) await this.db.expenseCategory.create({ data: { ...c, organizationId: auth.organizationId, isActive: true } }).catch((e: { code?: number }) => { if (e?.code !== 11000) throw e; });
    }
    const where = { organizationId: auth.organizationId, ...(q.isActive !== undefined ? { isActive: q.isActive } : {}) };
    const [total, rows] = await Promise.all([
      this.db.expenseCategory.count({ where }),
      this.db.expenseCategory.findMany({ where, orderBy: [{ isActive: "desc" }, { name: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return page(rows.map((r) => this.catDto(r)), total, q);
  }

  async createCategory(auth: AuthContext, input: ExpenseCategoryInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "expense:manage");
    const row = await this.db.transaction(async (tx) => {
      const created = await this.db.expenseCategory.create({ data: { organizationId: auth.organizationId, code: input.code, name: input.name, maxPerClaimPaise: input.maxPerClaim === null ? null : Math.round(input.maxPerClaim * 100), requiresReceipt: input.requiresReceipt, isActive: true }, tx });
      await this.audit.record({ action: "expense_category.create", entityType: "ExpenseCategory", entityId: created.id, actor: auth, changes: { code: input.code }, meta }, tx);
      return created;
    });
    return this.catDto(row);
  }

  async updateCategory(auth: AuthContext, id: string, input: Omit<ExpenseCategoryInput, "code">, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "expense:manage");
    const before = await this.db.expenseCategory.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!before) throw AppError.notFound("Expense category");
    const row = await this.db.transaction(async (tx) => {
      const updated = await this.db.expenseCategory.update({ where: { id }, data: { name: input.name, maxPerClaimPaise: input.maxPerClaim === null ? null : Math.round(input.maxPerClaim * 100), requiresReceipt: input.requiresReceipt }, tx });
      await this.audit.record({ action: "expense_category.update", entityType: "ExpenseCategory", entityId: id, actor: auth, changes: { name: input.name }, meta }, tx);
      return updated;
    });
    return this.catDto(row);
  }

  async setCategoryActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "expense:manage");
    const before = await this.db.expenseCategory.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!before) throw AppError.notFound("Expense category");
    const row = await this.db.transaction(async (tx) => {
      const updated = await this.db.expenseCategory.update({ where: { id }, data: { isActive }, tx });
      await this.audit.record({ action: isActive ? "expense_category.activate" : "expense_category.deactivate", entityType: "ExpenseCategory", entityId: id, actor: auth, changes: { isActive }, meta }, tx);
      return updated;
    });
    return this.catDto(row);
  }

  // ------------------------------------------------------------------------ claims

  async claim(auth: AuthContext, input: ExpenseClaimInput, file: Express.Multer.File | undefined, meta: RequestMeta): Promise<ExpenseClaimDto> {
    if (!auth.employeeId) throw AppError.conflict("NO_EMPLOYEE_PROFILE", "Your login is not linked to an employee record, so you cannot claim expenses.");
    const employee = await this.db.employee.findFirst({ where: { id: auth.employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee || (employee.status !== "ACTIVE" && employee.status !== "ON_NOTICE")) throw AppError.conflict("EMPLOYEE_INACTIVE", "This employee record is not active.");
    const category = await this.db.expenseCategory.findFirst({ where: { id: input.categoryId, organizationId: auth.organizationId } });
    if (!category || !category.isActive) throw AppError.badRequest("CATEGORY_NOT_AVAILABLE", "That expense category is not available.");
    const today = istDateKey(new Date());
    if (input.expenseDate > today) throw AppError.badRequest("DATE_IN_FUTURE", "You can claim only for money already spent.");
    if (input.expenseDate < addDays(today, -BACKDATE_DAYS)) throw AppError.badRequest("TOO_OLD", `Claims must be made within ${BACKDATE_DAYS} days of the expense.`);
    const paise = Math.round(input.amount * 100);
    if (category.maxPerClaimPaise !== null && paise > category.maxPerClaimPaise) throw AppError.conflict("OVER_LIMIT", `${category.name} claims can be at most ${inr(category.maxPerClaimPaise)} each.`, { max: rupees(category.maxPerClaimPaise) });
    if (!file && category.requiresReceipt) throw AppError.badRequest("RECEIPT_REQUIRED", `${category.name} claims need a receipt. Attach a photo or PDF.`);
    let receipt: { mime: string; ext: string } | null = null;
    if (file) {
      receipt = sniffReceipt(file.buffer);
      if (!receipt) throw AppError.badRequest("FILE_TYPE_NOT_ALLOWED", "Attach a PDF, JPEG, PNG, WebP or Excel file.");
    }
    const employment = await this.db.employment.findFirst({ where: { employeeId: employee.id, effectiveTo: null } });
    if (!employment) throw AppError.conflict("NO_CURRENT_EMPLOYMENT", "You have no current centre.");
    const steps = await this.flow.stepsFor(auth.organizationId, "EXPENSE", employee.id, rupees(paise));
    const receiptKey = receipt && file ? await this.storage.put("receipts", receipt.ext, file.buffer) : null;
    let row: ExpenseClaimRow;
    try {
      row = await this.db.transaction(async (tx) => {
        const created = await this.db.expenseClaim.create({
          data: { organizationId: auth.organizationId, employeeId: employee.id, centreId: employment.centreId, categoryId: category.id, expenseDate: input.expenseDate, amountPaise: paise, description: input.description, receiptKey, receiptMime: receipt?.mime ?? null, receiptName: file ? file.originalname.replace(/[^\x20-\x7e]/g, "_").slice(0, 120) : null, status: "PENDING", steps, step: 0, trail: [] },
          tx,
        });
        await this.audit.record({ action: "expense.claim", entityType: "ExpenseClaim", entityId: created.id, actor: auth, changes: { category: category.code, amount: rupees(paise), date: input.expenseDate }, meta }, tx);
        return created;
      });
    } catch (e) {
      if (receiptKey) await this.storage.remove(receiptKey).catch(() => undefined);
      throw e;
    }
    await this.announceWaiting(row);
    return (await this.present(auth, [row]))[0]!;
  }

  async decide(auth: AuthContext, id: string, input: DecisionInput, meta: RequestMeta): Promise<ExpenseClaimDto> {
    let advanced = false;
    const decided = await this.db.transaction(async (tx) => {
      const req = await this.db.expenseClaim.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!req) throw AppError.notFound("Expense claim");
      const flow = flowOf(req);
      if (!(await this.flow.canDecide(auth, "EXPENSE", req.employeeId, flow, tx))) throw AppError.notFound("Expense claim");
      if (req.employeeId === auth.employeeId) throw AppError.forbidden("SELF_APPROVAL", "You cannot decide your own claim. Someone else must.");
      if (req.status !== "PENDING") throw AppError.conflict("ALREADY_DECIDED", `This claim is already ${req.status.toLowerCase()}.`);
      const trail = [...flow.trail, { userId: auth.userId, name: auth.displayName, step: flow.step, decision: input.decision, note: input.note ?? null, at: new Date() }];
      if (input.decision === "APPROVE" && flow.step + 1 < flow.steps.length) {
        advanced = true;
        const next = await this.db.expenseClaim.update({ where: { id }, data: { step: flow.step + 1, trail }, tx });
        await this.audit.record({ action: "expense.approve_step", entityType: "ExpenseClaim", entityId: id, actor: auth, changes: { step: flow.step + 1, of: flow.steps.length }, meta }, tx);
        return next;
      }
      const row = await this.db.expenseClaim.update({ where: { id }, data: { status: input.decision === "APPROVE" ? "APPROVED" : "REJECTED", decidedById: auth.userId, decidedAt: new Date(), decisionNote: input.note, trail }, tx });
      await this.audit.record({ action: input.decision === "APPROVE" ? "expense.approve" : "expense.reject", entityType: "ExpenseClaim", entityId: id, actor: auth, changes: { employeeId: req.employeeId, amount: rupees(req.amountPaise), note: input.note }, meta }, tx);
      return row;
    });
    if (advanced) await this.announceWaiting(decided);
    else await this.announceDecided(decided, auth.displayName);
    return (await this.present(auth, [decided]))[0]!;
  }

  async cancel(auth: AuthContext, id: string, meta: RequestMeta): Promise<ExpenseClaimDto> {
    const row = await this.db.transaction(async (tx) => {
      const req = await this.db.expenseClaim.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!req || req.employeeId !== auth.employeeId) throw AppError.notFound("Expense claim");
      if (req.status !== "PENDING") throw AppError.conflict("NOT_CANCELLABLE", `A ${req.status.toLowerCase()} claim cannot be withdrawn.`);
      const updated = await this.db.expenseClaim.update({ where: { id }, data: { status: "CANCELLED", decidedById: auth.userId, decidedAt: new Date() }, tx });
      await this.audit.record({ action: "expense.cancel", entityType: "ExpenseClaim", entityId: id, actor: auth, changes: {}, meta }, tx);
      return updated;
    });
    return (await this.present(auth, [row]))[0]!;
  }

  /** Finance marks an approved claim as paid. */
  async pay(auth: AuthContext, id: string, reference: string | null, meta: RequestMeta): Promise<ExpenseClaimDto> {
    const req = await this.db.expenseClaim.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!req) throw AppError.notFound("Expense claim");
    this.access.assertVisible(auth, "expense:manage", await this.employees.contextFor(req.employeeId), "Expense claim");
    if (req.status !== "APPROVED") throw AppError.conflict("NOT_APPROVED", "Only an approved claim can be marked as paid.");
    const row = await this.db.transaction(async (tx) => {
      const updated = await this.db.expenseClaim.update({ where: { id }, data: { status: "PAID", paidAt: new Date(), paidById: auth.userId, paymentReference: reference }, tx });
      await this.audit.record({ action: "expense.pay", entityType: "ExpenseClaim", entityId: id, actor: auth, changes: { amount: rupees(req.amountPaise), reference }, meta }, tx);
      return updated;
    });
    const owner = await this.db.user.findFirst({ where: { employeeId: req.employeeId } });
    if (owner) await this.notifications.notify([owner.id], { organizationId: req.organizationId, kind: "expense.paid", title: `Your expense claim of ${inr(req.amountPaise)} is paid`, body: reference ? `Reference: ${reference}` : null, link: "/expenses", email: { buttonLabel: "Open my expenses" } });
    return (await this.present(auth, [row]))[0]!;
  }

  /** The receipt, for the person who claimed, the people who decide it, and finance. */
  async receipt(auth: AuthContext, id: string): Promise<{ bytes: Buffer; mime: string; name: string }> {
    const req = await this.db.expenseClaim.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!req || !req.receiptKey || !req.receiptMime) throw AppError.notFound("Receipt");
    const ctx = await this.employees.contextFor(req.employeeId);
    const allowed = req.employeeId === auth.employeeId || this.access.allowed(auth, "expense:manage", ctx) || this.access.allowed(auth, "expense:approve", ctx) || (await this.flow.canDecide(auth, "EXPENSE", req.employeeId, flowOf(req)));
    if (!allowed) throw AppError.notFound("Receipt");
    return { bytes: await this.storage.get(req.receiptKey), mime: req.receiptMime, name: req.receiptName ?? "receipt" };
  }

  // -------------------------------------------------------------------- listings

  async mine(auth: AuthContext, q: { page: number; pageSize: number; status?: string }) {
    if (!auth.employeeId) return page([], 0, q);
    const where = { employeeId: auth.employeeId, ...(q.status ? { status: q.status } : {}) };
    const [total, rows] = await Promise.all([
      this.db.expenseClaim.count({ where }),
      this.db.expenseClaim.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return page(await this.present(auth, rows), total, q);
  }

  /** Everyone's claims that finance manages. */
  async list(auth: AuthContext, q: { page: number; pageSize: number; status?: string }) {
    const visible = await this.employees.visibility(auth, "expense:manage");
    const ids = (await this.db.employee.findMany({ where: { $and: [{ organizationId: auth.organizationId }, visible] } })).map((e) => e.id);
    const where = { organizationId: auth.organizationId, employeeId: { $in: ids }, ...(q.status ? { status: q.status } : {}) };
    const [total, rows] = await Promise.all([
      this.db.expenseClaim.count({ where }),
      this.db.expenseClaim.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return page(await this.present(auth, rows), total, q);
  }

  /** Claims waiting at a step the caller decides (pending), or that the caller's access covers (decided). */
  async listForApprover(auth: AuthContext, q: { page: number; pageSize: number; status: string }) {
    if (q.status === "PENDING") {
      const pending = await this.db.expenseClaim.findMany({ where: { organizationId: auth.organizationId, status: "PENDING" }, orderBy: [{ createdAt: "asc" }], take: 500 });
      const mine: ExpenseClaimRow[] = [];
      for (const r of pending) if (r.employeeId !== auth.employeeId && (await this.flow.canDecide(auth, "EXPENSE", r.employeeId, flowOf(r)))) mine.push(r);
      return { total: mine.length, rows: mine.slice((q.page - 1) * q.pageSize, q.page * q.pageSize) };
    }
    const visible = await this.employees.visibility(auth, "expense:approve");
    const ids = (await this.db.employee.findMany({ where: { $and: [{ organizationId: auth.organizationId, deletedAt: null }, visible] } })).map((e) => e.id).filter((id) => id !== auth.employeeId);
    // Paid claims were approved first, so they belong with the approved ones.
    const status = q.status === "APPROVED" ? { $in: ["APPROVED", "PAID"] } : q.status;
    const where = { organizationId: auth.organizationId, employeeId: { $in: ids }, status };
    const [total, rows] = await Promise.all([this.db.expenseClaim.count({ where }), this.db.expenseClaim.findMany({ where, orderBy: [{ updatedAt: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize })]);
    return { total, rows };
  }

  async present(auth: AuthContext, rows: ExpenseClaimRow[]): Promise<ExpenseClaimDto[]> {
    if (!rows.length) return [];
    const [employees, categories, centres, users, roleNames] = await Promise.all([
      this.db.employee.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.employeeId))] } } }),
      this.db.expenseCategory.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.categoryId))] } } }),
      this.db.centre.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.centreId))] } } }),
      this.db.user.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.decidedById).filter((x): x is string => !!x))] } } }),
      this.flow.roleNames(auth.organizationId),
    ]);
    const emp = new Map(employees.map((e) => [e.id, e]));
    const cat = new Map(categories.map((c) => [c.id, c]));
    const centre = new Map(centres.map((c) => [c.id, c.name]));
    const user = new Map(users.map((u) => [u.id, u.displayName]));
    const out: ExpenseClaimDto[] = [];
    for (const r of rows) {
      const e = emp.get(r.employeeId)!;
      const own = r.employeeId === auth.employeeId;
      const pay = r.status === "APPROVED" && this.access.allowed(auth, "expense:manage", await this.employees.contextFor(r.employeeId));
      out.push({
        id: r.id,
        employee: { id: e.id, employeeCode: e.employeeCode, name: `${e.firstName} ${e.lastName}`, centre: centre.get(r.centreId) ?? null },
        category: { id: r.categoryId, name: cat.get(r.categoryId)?.name ?? "Expense" },
        expenseDate: r.expenseDate,
        amount: rupees(r.amountPaise),
        description: r.description,
        hasReceipt: !!r.receiptKey,
        receiptName: r.receiptName,
        status: r.status,
        decidedBy: r.decidedById ? (user.get(r.decidedById) ?? null) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        createdAt: r.createdAt.toISOString(),
        paidAt: r.paidAt?.toISOString() ?? null,
        paymentReference: r.paymentReference,
        approval: this.flow.progress(flowOf(r), roleNames),
        can: { cancel: own && r.status === "PENDING", decide: r.status === "PENDING" && !own && (await this.flow.canDecide(auth, "EXPENSE", r.employeeId, flowOf(r))), pay },
      });
    }
    return out;
  }

  // ------------------------------------------------------------------- notifications

  private async announceWaiting(r: ExpenseClaimRow): Promise<void> {
    const [employee, requester, cat] = await Promise.all([this.db.employee.findFirst({ where: { id: r.employeeId } }), this.db.user.findFirst({ where: { employeeId: r.employeeId } }), this.db.expenseCategory.findFirst({ where: { id: r.categoryId } })]);
    const ids = (await this.flow.approverUserIds(r.organizationId, "EXPENSE", r.employeeId, flowOf(r))).filter((u) => u !== requester?.id);
    await this.notifications.notify(ids, { organizationId: r.organizationId, kind: "approval.waiting", title: `${employee ? `${employee.firstName} ${employee.lastName}` : "An employee"}: expense claim of ${inr(r.amountPaise)} is waiting for you`, body: `${cat?.name ?? "Expense"}, ${r.expenseDate}. ${r.description}`, link: "/approvals", email: { buttonLabel: "Review claim" } });
  }

  private async announceDecided(r: ExpenseClaimRow, by: string): Promise<void> {
    const requester = await this.db.user.findFirst({ where: { employeeId: r.employeeId } });
    if (!requester) return;
    const approved = r.status === "APPROVED";
    await this.notifications.notify([requester.id], { organizationId: r.organizationId, kind: "approval.decided", title: `Your expense claim of ${inr(r.amountPaise)} was ${approved ? "approved" : "rejected"}`, body: `${approved ? "Approved" : "Rejected"} by ${by}.${approved ? " Finance will pay it." : ""}${r.decisionNote ? ` ${r.decisionNote}` : ""}`, link: "/expenses", email: { buttonLabel: "Open my expenses" } });
  }
}