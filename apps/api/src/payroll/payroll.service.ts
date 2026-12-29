import { Inject, Injectable } from "@nestjs/common";
import { computePayslip, daysInMonth, hasPermission, istDateKey, monthRange, type SalaryTerms } from "@peopleos/business-rules";
import type { EmployeeRow, PayrollRunRow, PayslipRow, SalaryStructureRow } from "@peopleos/database";
import { contains } from "@peopleos/database";
import type { EmployeeSalaryDto, PayrollRunDetailDto, PayrollRunDto, PayslipDto, SalaryListItemDto, SalaryStructureDto } from "@peopleos/shared-types";
import type { PayslipAdjustmentsInput, SalaryStructureInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AttendanceService } from "../attendance/attendance.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { FieldEncryption } from "../crypto/field-encryption";
import { DB, type Db } from "../infra/infra.module";
import { NotificationsService } from "../notifications/notifications.service";
import { page } from "../org/list";

const rupees = (paise: number) => paise / 100;
const toPaise = (rs: number) => Math.round(rs * 100);
const PAYABLE = ["ACTIVE", "ON_NOTICE"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
/** A leave encashment is paid at this many days to the month, on basic pay. */
const ENCASHMENT_DAY_BASIS = 30;
const fullName = (e: Pick<EmployeeRow, "firstName" | "lastName">) => `${e.firstName} ${e.lastName}`;
/** A spreadsheet reads a cell starting with = + - or @ as a formula, so it is made plain text. */
const csvCell = (v: string | number | null): string => {
  const s = v === null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) && typeof v === "string" ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * Monthly payroll: a salary structure per person, then a run per month that turns attendance,
 * leave, approved encashments and approved expense claims into payslips. A draft run can be
 * recalculated and adjusted; finalizing it locks it, pays the expense claims and tells people.
 *
 * Statutory rules (PF, ESI, professional tax) come from `@peopleos/business-rules` and must be
 * confirmed by finance before real use.
 */
@Injectable()
export class PayrollService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly attendance: AttendanceService,
    private readonly notifications: NotificationsService,
    private readonly crypto: FieldEncryption,
  ) {}

  private assertManage(auth: AuthContext) {
    this.access.assertOrganizationWide(auth, "payroll:manage");
  }

  // ------------------------------------------------------------------- salaries
  private structureDto(s: SalaryStructureRow): SalaryStructureDto {
    return {
      id: s.id,
      effectiveFrom: s.effectiveFrom,
      basic: rupees(s.basicPaise),
      hra: rupees(s.hraPaise),
      other: rupees(s.otherPaise),
      gross: rupees(s.basicPaise + s.hraPaise + s.otherPaise),
      pfApplicable: s.pfApplicable,
      esiApplicable: s.esiApplicable,
      ptApplicable: s.ptApplicable,
      payWithoutAttendance: s.payWithoutAttendance,
      note: s.note,
    };
  }

  /** The structure in force on a date: the latest one that has started. */
  private inForce(rows: SalaryStructureRow[], date: string): SalaryStructureRow | null {
    return rows.filter((r) => r.effectiveFrom <= date).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ?? null;
  }

  async salaryList(auth: AuthContext, q: { page: number; pageSize: number; search?: string; missing?: boolean }) {
    this.assertManage(auth);
    const today = istDateKey(new Date());
    const where: Record<string, unknown> = { organizationId: auth.organizationId, deletedAt: null, status: { $in: PAYABLE } };
    if (q.search) where.$or = [{ firstName: contains(q.search) }, { lastName: contains(q.search) }, { employeeCode: contains(q.search) }];
    if (q.missing !== undefined) {
      const withSalary = await this.db.salaryStructure.distinct("employeeId", { organizationId: auth.organizationId, effectiveFrom: { $lte: today } });
      where.id = q.missing ? { $nin: withSalary } : { $in: withSalary };
    }
    const [total, employees] = await Promise.all([
      this.db.employee.count({ where }),
      this.db.employee.findMany({ where, orderBy: [{ employeeCode: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    const ids = employees.map((e) => e.id);
    const [structures, employments] = await Promise.all([
      this.db.salaryStructure.findMany({ where: { employeeId: { $in: ids } } }),
      this.db.employment.findMany({ where: { employeeId: { $in: ids }, effectiveTo: null } }),
    ]);
    const centres = new Map((await this.db.centre.findMany({ where: { id: { $in: [...new Set(employments.map((m) => m.centreId))] } } })).map((c) => [c.id, c.name]));
    const items = employees.map((e): SalaryListItemDto => {
      const s = this.inForce(structures.filter((x) => x.employeeId === e.id), today);
      const m = employments.find((x) => x.employeeId === e.id);
      return { employee: { id: e.id, employeeCode: e.employeeCode, name: fullName(e), centre: m ? (centres.get(m.centreId) ?? null) : null }, gross: s ? rupees(s.basicPaise + s.hraPaise + s.otherPaise) : null, effectiveFrom: s?.effectiveFrom ?? null };
    });
    return page(items, total, q);
  }

  async salaryOf(auth: AuthContext, employeeId: string): Promise<EmployeeSalaryDto> {
    this.assertManage(auth);
    const e = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!e) throw AppError.notFound("Employee");
    const rows = await this.db.salaryStructure.findMany({ where: { employeeId }, orderBy: [{ effectiveFrom: "desc" }] });
    const current = this.inForce(rows, istDateKey(new Date()));
    return { employee: { id: e.id, employeeCode: e.employeeCode, name: fullName(e) }, current: current ? this.structureDto(current) : null, history: rows.map((r) => this.structureDto(r)) };
  }

  async setSalary(auth: AuthContext, employeeId: string, input: SalaryStructureInput, meta: RequestMeta): Promise<EmployeeSalaryDto> {
    this.assertManage(auth);
    const e = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!e) throw AppError.notFound("Employee");
    const covered = await this.db.payrollRun.findFirst({ where: { organizationId: auth.organizationId, status: "FINALIZED", month: { $gte: input.effectiveFrom.slice(0, 7) } } });
    if (covered) throw AppError.conflict("PAYROLL_LOCKED", `Payroll for ${monthLabel(covered.month)} is already final. A new salary has to start after the last final month.`);
    const data = {
      basicPaise: toPaise(input.basic),
      hraPaise: toPaise(input.hra),
      otherPaise: toPaise(input.other),
      pfApplicable: input.pfApplicable,
      esiApplicable: input.esiApplicable,
      ptApplicable: input.ptApplicable,
      payWithoutAttendance: input.payWithoutAttendance,
      note: input.note ?? null,
    };
    await this.db.transaction(async (tx) => {
      const same = await this.db.salaryStructure.findFirst({ where: { employeeId, effectiveFrom: input.effectiveFrom }, tx });
      if (same) await this.db.salaryStructure.update({ where: { id: same.id }, data, tx });
      else await this.db.salaryStructure.create({ data: { organizationId: auth.organizationId, employeeId, effectiveFrom: input.effectiveFrom, createdById: auth.userId, ...data }, tx });
      // Amounts are not written to the audit log; the fact and the date are.
      await this.audit.record({ action: "payroll.salary_set", entityType: "Employee", entityId: employeeId, actor: auth, changes: { effectiveFrom: input.effectiveFrom }, meta }, tx);
    });
    return this.salaryOf(auth, employeeId);
  }

  // ----------------------------------------------------------------------- runs
  private runDto(run: PayrollRunRow, slips: PayslipRow[]): PayrollRunDto {
    const sum = (f: (p: PayslipRow) => number) => rupees(slips.reduce((t, p) => t + f(p), 0));
    return {
      id: run.id,
      month: run.month,
      status: run.status,
      calculatedAt: run.calculatedAt?.toISOString() ?? null,
      finalizedAt: run.finalizedAt?.toISOString() ?? null,
      employees: slips.length,
      gross: sum((p) => p.grossPaise),
      deductions: sum((p) => p.totalDeductionsPaise),
      net: sum((p) => p.netPaise),
      employerContributions: sum((p) => p.employer.reduce((t, l) => t + l.paise, 0)),
      held: slips.filter((p) => (p.holdOverride ?? p.holdAuto) && !p.releasedAt).length,
    };
  }

  async listRuns(auth: AuthContext): Promise<{ items: PayrollRunDto[] }> {
    this.assertManage(auth);
    const runs = await this.db.payrollRun.findMany({ where: { organizationId: auth.organizationId }, orderBy: [{ month: "desc" }], take: 60 });
    const slips = runs.length ? await this.db.payslip.findMany({ where: { runId: { $in: runs.map((r) => r.id) } } }) : [];
    return { items: runs.map((r) => this.runDto(r, slips.filter((p) => p.runId === r.id))) };
  }

  private async runOrThrow(auth: AuthContext, id: string): Promise<PayrollRunRow> {
    const run = await this.db.payrollRun.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!run) throw AppError.notFound("Payroll run");
    return run;
  }

  async createRun(auth: AuthContext, month: string, meta: RequestMeta): Promise<PayrollRunDetailDto> {
    this.assertManage(auth);
    if (month > istDateKey(new Date()).slice(0, 7)) throw AppError.badRequest("MONTH_NOT_STARTED", "Payroll can be run only for this month or an earlier one.");
    let run: PayrollRunRow;
    try {
      run = await this.db.payrollRun.create({ data: { organizationId: auth.organizationId, month, status: "DRAFT", createdById: auth.userId } });
    } catch (e) {
      if ((e as { code?: number })?.code === 11000) throw AppError.conflict("RUN_EXISTS", `There is already a payroll run for ${monthLabel(month)}.`);
      throw e;
    }
    await this.audit.record({ action: "payroll.run_create", entityType: "PayrollRun", entityId: run.id, actor: auth, changes: { month }, meta });
    return this.calculate(auth, run.id, meta, false);
  }

  /** The people who are paid for a month, and why anyone is left out. */
  private async population(organizationId: string, month: string) {
    const { from, to } = monthRange(month);
    const employees = await this.db.employee.findMany({ where: { organizationId, deletedAt: null, status: { $in: [...PAYABLE, "EXITED"] } }, orderBy: [{ employeeCode: "asc" }] });
    const structures = await this.db.salaryStructure.findMany({ where: { organizationId } });
    const lastEmployment = new Map<string, Date>();
    const exited = employees.filter((e) => e.status === "EXITED").map((e) => e.id);
    if (exited.length) {
      for (const m of await this.db.employment.findMany({ where: { employeeId: { $in: exited } }, orderBy: [{ effectiveFrom: "asc" }] })) if (m.effectiveTo) lastEmployment.set(m.employeeId, m.effectiveTo);
    }
    const included: { employee: EmployeeRow; salary: SalaryStructureRow; joinedOn: string | null; leftOn: string | null }[] = [];
    const skipped: PayrollRunDetailDto["skipped"] = [];
    for (const e of employees) {
      const joinedOn = e.dateOfJoining ? istDateKey(e.dateOfJoining) : null;
      let leftOn: string | null = null;
      if (e.status === "EXITED") {
        const end = lastEmployment.get(e.id);
        leftOn = end ? istDateKey(end) : null;
        // Someone who left in an earlier month is not paid again; one who left this month is paid up to the last day.
        if (!leftOn || leftOn < from || leftOn > to) continue;
      }
      if (joinedOn && joinedOn > to) continue;
      const salary = this.inForce(structures.filter((s) => s.employeeId === e.id), to);
      if (!salary) {
        const later = structures.filter((s) => s.employeeId === e.id).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0];
        skipped.push({ employeeCode: e.employeeCode, name: fullName(e), reason: later ? `Salary starts on ${later.effectiveFrom}` : "No salary set" });
        continue;
      }
      included.push({ employee: e, salary, joinedOn, leftOn });
    }
    return { included, skipped };
  }

  /**
   * Expense claims and leave encashments already attached to a finalized, held, not-yet-released
   * payslip of this employee from an earlier month. They must not be counted again in a new
   * payslip until that hold is released, or the person would be paid for them twice over.
   */
  private async reservedByHeldSlips(employeeId: string): Promise<{ claimIds: Set<string>; encashIds: Set<string> }> {
    const candidates = await this.db.payslip.findMany({ where: { employeeId, releasedAt: null } });
    const held = candidates.filter((p) => (p.holdOverride ?? p.holdAuto) && (p.expenseClaimIds.length || p.encashmentRequestIds.length));
    if (!held.length) return { claimIds: new Set(), encashIds: new Set() };
    const finalRunIds = new Set((await this.db.payrollRun.findMany({ where: { id: { $in: [...new Set(held.map((p) => p.runId))] }, status: "FINALIZED" } })).map((r) => r.id));
    const reserved = held.filter((p) => finalRunIds.has(p.runId));
    return { claimIds: new Set(reserved.flatMap((p) => p.expenseClaimIds)), encashIds: new Set(reserved.flatMap((p) => p.encashmentRequestIds)) };
  }

  /** Works out one person's payslip and stores it, keeping what HR typed on a draft. */
  private async buildPayslip(run: PayrollRunRow, entry: Awaited<ReturnType<PayrollService["population"]>>["included"][number], existing: PayslipRow | undefined): Promise<void> {
    const { employee: e, salary, joinedOn, leftOn } = entry;
    const month = run.month;
    const { from, to } = monthRange(month);
    const monthDays = daysInMonth(month);
    const dayOf = (d: string) => Number(d.slice(8, 10));
    const beforeJoining = joinedOn && joinedOn >= from ? dayOf(joinedOn) - 1 : 0;
    const afterLeaving = leftOn ? monthDays - dayOf(leftOn) : 0;
    // A person on this salary structure is paid in full regardless of attendance (a promoter or founder).
    const loss = salary.payWithoutAttendance ? { absent: 0, halfDays: 0, unpaidLeave: 0 } : await this.attendance.lossOfPay(e.id, month, leftOn ?? undefined);
    const lopAuto = Math.min(monthDays, loss.absent + loss.halfDays * 0.5 + loss.unpaidLeave + beforeJoining + afterLeaving);
    const lopOverride = existing?.lopOverride ?? null;
    const lop = lopOverride === null ? lopAuto : Math.min(monthDays, lopOverride);
    // Someone who joined after the 25th: their slip is still calculated and costed this month, but held
    // and paid with next month's payroll (release it with `releaseHold`). HR can override with `holdOverride`.
    const holdAuto = !!(joinedOn && joinedOn >= from && joinedOn <= to && dayOf(joinedOn) > 25);
    const holdOverride = existing?.holdOverride ?? null;

    const reserved = await this.reservedByHeldSlips(e.id);
    const encashments = (await this.db.leaveRequest.findMany({ where: { employeeId: e.id, kind: "ENCASHMENT", status: "APPROVED", payrollMonth: null, fromDate: { $lte: to } } })).filter((r) => !reserved.encashIds.has(r.id));
    const encashmentPaise = Math.round((encashments.reduce((t, r) => t + r.days, 0) * salary.basicPaise) / ENCASHMENT_DAY_BASIS);
    const claims = (await this.db.expenseClaim.findMany({ where: { employeeId: e.id, status: "APPROVED" } })).filter((c) => !reserved.claimIds.has(c.id));
    const reimbursementPaise = claims.reduce((t, c) => t + c.amountPaise, 0);
    const adjustments = existing?.adjustments ?? [];

    const terms: SalaryTerms = { basicPaise: salary.basicPaise, hraPaise: salary.hraPaise, otherPaise: salary.otherPaise, pfApplicable: salary.pfApplicable, esiApplicable: salary.esiApplicable, ptApplicable: salary.ptApplicable };
    const r = computePayslip({ month, monthDays, lopDays: lop, salary: terms, encashmentPaise, reimbursementPaise, adjustments: adjustments.map((a) => ({ kind: a.kind, label: a.label, paise: a.paise })) });
    const centre = await this.db.employment.findFirst({ where: { employeeId: e.id, effectiveTo: null } });
    const data = {
      organizationId: run.organizationId,
      runId: run.id,
      employeeId: e.id,
      centreId: centre?.centreId ?? null,
      month,
      monthDays,
      paidDays: r.paidDays,
      lopDays: lop,
      lopAuto,
      lopOverride,
      earnings: r.earnings,
      earnedGrossPaise: r.earnedGrossPaise,
      additions: r.additions,
      deductions: r.deductions,
      employer: r.employer,
      grossPaise: r.grossPaise,
      totalDeductionsPaise: r.totalDeductionsPaise,
      netPaise: r.netPaise,
      adjustments,
      expenseClaimIds: claims.map((c) => c.id),
      encashmentRequestIds: encashments.map((x) => x.id),
      warnings: r.warnings,
      holdAuto,
      holdOverride,
      releasedAt: existing?.releasedAt ?? null,
    };
    if (existing) await this.db.payslip.update({ where: { id: existing.id }, data });
    else await this.db.payslip.create({ data });
  }

  async calculate(auth: AuthContext, runId: string, meta: RequestMeta, audit = true): Promise<PayrollRunDetailDto> {
    this.assertManage(auth);
    const run = await this.runOrThrow(auth, runId);
    if (run.status !== "DRAFT") throw AppError.conflict("RUN_FINAL", "This payroll is final and cannot be recalculated.");
    const { included, skipped } = await this.population(run.organizationId, run.month);
    const existing = new Map((await this.db.payslip.findMany({ where: { runId } })).map((p) => [p.employeeId, p]));
    for (const entry of included) await this.buildPayslip(run, entry, existing.get(entry.employee.id));
    const keep = new Set(included.map((i) => i.employee.id));
    const stale = [...existing.values()].filter((p) => !keep.has(p.employeeId)).map((p) => p.id);
    if (stale.length) await this.db.payslip.deleteMany({ where: { id: { $in: stale } } });
    await this.db.payrollRun.update({ where: { id: runId }, data: { calculatedAt: new Date() } });
    if (audit) await this.audit.record({ action: "payroll.run_calculate", entityType: "PayrollRun", entityId: runId, actor: auth, changes: { month: run.month, payslips: included.length }, meta });
    return this.detail(auth, runId, skipped);
  }

  async detail(auth: AuthContext, runId: string, skipped?: PayrollRunDetailDto["skipped"]): Promise<PayrollRunDetailDto> {
    this.assertManage(auth);
    const run = await this.runOrThrow(auth, runId);
    const slips = await this.db.payslip.findMany({ where: { runId } });
    const dtos = await this.present(slips, run.status);
    dtos.sort((a, b) => a.employee.employeeCode.localeCompare(b.employee.employeeCode));
    return { run: this.runDto(run, slips), payslips: dtos, skipped: skipped ?? (await this.population(run.organizationId, run.month)).skipped };
  }

  async setAdjustments(auth: AuthContext, payslipId: string, input: PayslipAdjustmentsInput, meta: RequestMeta): Promise<PayrollRunDetailDto> {
    this.assertManage(auth);
    const slip = await this.db.payslip.findFirst({ where: { id: payslipId, organizationId: auth.organizationId } });
    if (!slip) throw AppError.notFound("Payslip");
    const run = await this.db.payrollRun.findByIdOrThrow(slip.runId);
    if (run.status !== "DRAFT") throw AppError.conflict("RUN_FINAL", "This payroll is final. Its payslips cannot be changed.");
    const withAdjustments = await this.db.payslip.update({ where: { id: slip.id }, data: { adjustments: input.adjustments.map((a) => ({ kind: a.kind, label: a.label, paise: toPaise(a.amount) })), lopOverride: input.lopDays, holdOverride: input.hold } });
    const { included } = await this.population(run.organizationId, run.month);
    const entry = included.find((i) => i.employee.id === slip.employeeId);
    if (entry) await this.buildPayslip(run, entry, withAdjustments);
    await this.audit.record({ action: "payroll.payslip_adjust", entityType: "Payslip", entityId: slip.id, actor: auth, changes: { adjustments: input.adjustments.length, lopOverride: input.lopDays, holdOverride: input.hold }, meta });
    return this.detail(auth, run.id);
  }

  async deleteRun(auth: AuthContext, runId: string, meta: RequestMeta): Promise<void> {
    this.assertManage(auth);
    const run = await this.runOrThrow(auth, runId);
    if (run.status !== "DRAFT") throw AppError.conflict("RUN_FINAL", "A final payroll cannot be deleted.");
    await this.db.transaction(async (tx) => {
      await this.db.payslip.deleteMany({ where: { runId }, tx });
      await this.db.payrollRun.delete({ where: { id: runId }, tx });
      await this.audit.record({ action: "payroll.run_delete", entityType: "PayrollRun", entityId: runId, actor: auth, changes: { month: run.month }, meta }, tx);
    });
  }

  async finalize(auth: AuthContext, runId: string, meta: RequestMeta): Promise<PayrollRunDetailDto> {
    this.assertManage(auth);
    const run = await this.runOrThrow(auth, runId);
    if (run.status !== "DRAFT") throw AppError.conflict("RUN_FINAL", "This payroll is already final.");
    const slips = await this.db.payslip.findMany({ where: { runId } });
    if (!slips.length) throw AppError.conflict("RUN_EMPTY", "There are no payslips to finalize.");
    const negative = slips.find((p) => p.netPaise < 0);
    if (negative) {
      const e = await this.db.employee.findByIdOrThrow(negative.employeeId);
      throw AppError.conflict("NEGATIVE_NET", `${fullName(e)} would be paid less than nothing. Fix their adjustments first.`);
    }
    // Someone who joined after the 25th is held for next month's payout; their claims and encashments
    // wait too, and are paid only when the hold is released (see `releasePayout`).
    const payable = slips.filter((p) => !(p.holdOverride ?? p.holdAuto));
    const claimIds = payable.flatMap((p) => p.expenseClaimIds);
    const encashIds = payable.flatMap((p) => p.encashmentRequestIds);
    const now = new Date();
    await this.db.transaction(async (tx) => {
      // The claims and encashments counted when the run was calculated must still be waiting to be paid.
      if (claimIds.length) {
        const ok = await this.db.expenseClaim.count({ where: { id: { $in: claimIds }, status: "APPROVED" }, tx });
        if (ok !== claimIds.length) throw AppError.conflict("RUN_STALE", "Some expense claims changed since this payroll was calculated. Recalculate it first.");
        await this.db.expenseClaim.updateMany({ where: { id: { $in: claimIds } }, data: { status: "PAID", paidAt: now, paidById: auth.userId, paymentReference: `Payroll ${run.month}` }, tx });
      }
      if (encashIds.length) {
        const ok = await this.db.leaveRequest.count({ where: { id: { $in: encashIds }, status: "APPROVED", payrollMonth: null }, tx });
        if (ok !== encashIds.length) throw AppError.conflict("RUN_STALE", "Some leave encashments changed since this payroll was calculated. Recalculate it first.");
        await this.db.leaveRequest.updateMany({ where: { id: { $in: encashIds } }, data: { payrollMonth: run.month }, tx });
      }
      await this.db.payrollRun.update({ where: { id: runId }, data: { status: "FINALIZED", finalizedAt: now, finalizedById: auth.userId }, tx });
      await this.audit.record({ action: "payroll.run_finalize", entityType: "PayrollRun", entityId: runId, actor: auth, changes: { month: run.month, payslips: slips.length, claimsPaid: claimIds.length }, meta }, tx);
    });
    const users = await this.db.user.findMany({ where: { employeeId: { $in: slips.map((p) => p.employeeId) } } });
    await this.notifications.notify(
      users.map((u) => u.id),
      { organizationId: run.organizationId, kind: "payroll.payslip", title: `Your payslip for ${monthLabel(run.month)} is ready`, link: "/payroll", email: { buttonLabel: "Open my payslips" } },
    );
    return this.detail(auth, runId);
  }

  /** A spreadsheet for finance to pay from. Account numbers appear in full only for people allowed to see identity details. */
  async exportCsv(auth: AuthContext, runId: string, meta: RequestMeta): Promise<{ name: string; text: string }> {
    this.assertManage(auth);
    const run = await this.runOrThrow(auth, runId);
    const slips = await this.db.payslip.findMany({ where: { runId } });
    const employees = new Map((await this.db.employee.findMany({ where: { id: { $in: slips.map((p) => p.employeeId) } } })).map((e) => [e.id, e]));
    const reveal = hasPermission(auth.grants, "employee:read_sensitive");
    const head = ["Employee code", "Name", "Paid days", "Gross", "PF", "ESI", "Professional tax", "Other deductions", "Net pay", "UAN", "ESI number", "Bank", "IFSC", "Account number", "Employer PF", "Employer ESI"];
    const lines = [head.map(csvCell).join(",")];
    const amount = (paise: number) => rupees(paise).toFixed(2);
    const line = (p: PayslipRow, code: string) => p.deductions.filter((d) => d.code === code).reduce((t, d) => t + d.paise, 0);
    for (const p of [...slips].sort((a, b) => employees.get(a.employeeId)!.employeeCode.localeCompare(employees.get(b.employeeId)!.employeeCode))) {
      const e = employees.get(p.employeeId)!;
      const account = e.bankAccountEnc ? (reveal ? this.crypto.decrypt(e.bankAccountEnc, `Employee.bankAccount:${e.id}`) : `XXXX${e.bankAccountLast4 ?? ""}`) : null;
      const other = p.deductions.filter((d) => !["PF", "ESI", "PT"].includes(d.code)).reduce((t, d) => t + d.paise, 0);
      lines.push(
        [e.employeeCode, fullName(e), p.paidDays, amount(p.grossPaise), amount(line(p, "PF")), amount(line(p, "ESI")), amount(line(p, "PT")), amount(other), amount(p.netPaise), e.uan, e.esiNumber, e.bankName, e.bankIfsc, account, amount(p.employer.filter((l) => l.code === "PF_EMPLOYER").reduce((t, l) => t + l.paise, 0)), amount(p.employer.filter((l) => l.code === "ESI_EMPLOYER").reduce((t, l) => t + l.paise, 0))]
          .map((v) => csvCell(v as string | number | null))
          .join(","),
      );
    }
    await this.audit.record({ action: "payroll.export", entityType: "PayrollRun", entityId: runId, actor: auth, changes: { month: run.month, fullAccounts: reveal }, meta });
    return { name: `payroll-${run.month}.csv`, text: `\uFEFF${lines.join("\r\n")}\r\n` };
  }

  // ------------------------------------------------------------------ payslips
  async mine(auth: AuthContext): Promise<{ items: PayslipDto[] }> {
    if (!auth.employeeId) return { items: [] };
    const slips = await this.db.payslip.findMany({ where: { employeeId: auth.employeeId }, orderBy: [{ month: "desc" }], take: 36 });
    const runs = new Map((await this.db.payrollRun.findMany({ where: { id: { $in: slips.map((p) => p.runId) } } })).map((r) => [r.id, r]));
    const final = slips.filter((p) => runs.get(p.runId)?.status === "FINALIZED");
    return { items: await this.present(final, "FINALIZED") };
  }

  async payslip(auth: AuthContext, id: string): Promise<PayslipDto> {
    const slip = await this.db.payslip.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!slip) throw AppError.notFound("Payslip");
    const run = await this.db.payrollRun.findByIdOrThrow(slip.runId);
    const own = slip.employeeId === auth.employeeId && run.status === "FINALIZED";
    if (!own && !this.access.allowed(auth, "payroll:manage", {})) throw AppError.notFound("Payslip");
    return (await this.present([slip], run.status))[0]!;
  }

  private async present(slips: PayslipRow[], runStatus: "DRAFT" | "FINALIZED"): Promise<PayslipDto[]> {
    if (!slips.length) return [];
    const employees = new Map((await this.db.employee.findMany({ where: { id: { $in: [...new Set(slips.map((p) => p.employeeId))] } } })).map((e) => [e.id, e]));
    const employments = await this.db.employment.findMany({ where: { employeeId: { $in: [...employees.keys()] }, effectiveTo: null } });
    const centres = new Map((await this.db.centre.findMany({ where: { id: { $in: [...new Set(slips.map((p) => p.centreId).filter((x): x is string => !!x))] } } })).map((c) => [c.id, c.name]));
    const designations = new Map((await this.db.designation.findMany({ where: { id: { $in: [...new Set(employments.map((m) => m.designationId))] } } })).map((d) => [d.id, d.name]));
    return slips.map((p): PayslipDto => {
      const e = employees.get(p.employeeId)!;
      const m = employments.find((x) => x.employeeId === p.employeeId);
      const lines = (ls: { code: string; label: string; paise: number }[]) => ls.map((l) => ({ code: l.code, label: l.label, amount: rupees(l.paise) }));
      return {
        id: p.id,
        month: p.month,
        employee: { id: e.id, employeeCode: e.employeeCode, name: fullName(e), centre: p.centreId ? (centres.get(p.centreId) ?? null) : null, designation: m ? (designations.get(m.designationId) ?? null) : null, uan: e.uan, esiNumber: e.esiNumber },
        monthDays: p.monthDays,
        paidDays: p.paidDays,
        lopDays: p.lopDays,
        lopAuto: p.lopAuto,
        lopOverride: p.lopOverride,
        earnings: p.earnings.map((x) => ({ code: x.code, label: x.label, full: rupees(x.fullPaise), earned: rupees(x.earnedPaise) })),
        earnedGross: rupees(p.earnedGrossPaise),
        additions: lines(p.additions),
        deductions: lines(p.deductions),
        employer: lines(p.employer),
        gross: rupees(p.grossPaise),
        totalDeductions: rupees(p.totalDeductionsPaise),
        net: rupees(p.netPaise),
        adjustments: p.adjustments.map((a) => ({ kind: a.kind, label: a.label, amount: rupees(a.paise) })),
        warnings: p.warnings,
        runStatus,
        held: (p.holdOverride ?? p.holdAuto) && !p.releasedAt,
        holdAuto: p.holdAuto,
        holdOverride: p.holdOverride,
        releasedAt: p.releasedAt?.toISOString() ?? null,
      };
    });
  }

  /**
   * Pays out a held payslip (someone who joined after the 25th): its claims and leave
   * encashments are now marked paid, and the employee is told. Only after its run is final.
   */
  async releasePayout(auth: AuthContext, payslipId: string, meta: RequestMeta): Promise<PayslipDto> {
    this.assertManage(auth);
    const slip = await this.db.payslip.findFirst({ where: { id: payslipId, organizationId: auth.organizationId } });
    if (!slip) throw AppError.notFound("Payslip");
    if (!(slip.holdOverride ?? slip.holdAuto)) throw AppError.conflict("NOT_HELD", "This payslip is not held; there is nothing to release.");
    if (slip.releasedAt) throw AppError.conflict("ALREADY_RELEASED", "This payout was already released.");
    const run = await this.db.payrollRun.findByIdOrThrow(slip.runId);
    if (run.status !== "FINALIZED") throw AppError.conflict("RUN_NOT_FINAL", "Finalize this payroll run before releasing its held payout.");
    const now = new Date();
    await this.db.transaction(async (tx) => {
      if (slip.expenseClaimIds.length) {
        const ok = await this.db.expenseClaim.count({ where: { id: { $in: slip.expenseClaimIds }, status: "APPROVED" }, tx });
        if (ok !== slip.expenseClaimIds.length) throw AppError.conflict("RUN_STALE", "An expense claim on this payslip changed since it was calculated.");
        await this.db.expenseClaim.updateMany({ where: { id: { $in: slip.expenseClaimIds } }, data: { status: "PAID", paidAt: now, paidById: auth.userId, paymentReference: `Payroll ${slip.month}` }, tx });
      }
      if (slip.encashmentRequestIds.length) {
        const ok = await this.db.leaveRequest.count({ where: { id: { $in: slip.encashmentRequestIds }, status: "APPROVED", payrollMonth: null }, tx });
        if (ok !== slip.encashmentRequestIds.length) throw AppError.conflict("RUN_STALE", "A leave encashment on this payslip changed since it was calculated.");
        await this.db.leaveRequest.updateMany({ where: { id: { $in: slip.encashmentRequestIds } }, data: { payrollMonth: slip.month }, tx });
      }
      await this.db.payslip.update({ where: { id: slip.id }, data: { releasedAt: now }, tx });
      await this.audit.record({ action: "payroll.payslip_release", entityType: "Payslip", entityId: slip.id, actor: auth, changes: { month: slip.month }, meta }, tx);
    });
    const user = await this.db.user.findFirst({ where: { employeeId: slip.employeeId } });
    if (user) {
      await this.notifications.notify([user.id], { organizationId: run.organizationId, kind: "payroll.payslip", title: `Your payslip for ${monthLabel(slip.month)} has now been paid`, link: "/payroll" });
    }
    const released = await this.db.payslip.findByIdOrThrow(slip.id);
    return (await this.present([released], run.status))[0]!;
  }
}
