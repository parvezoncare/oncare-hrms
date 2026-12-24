import { Inject, Injectable } from "@nestjs/common";
import type { CentreRow, EmployeeRow, LeaveLedgerRow, LeaveRequestRow, LeaveTypeRow, Tx } from "@peopleos/database";
import { countedDays, creditsSoFar, istDateKey, leaveYearOf, leaveYearRange } from "@peopleos/business-rules";
import type { CompOffClaimInput, DecisionInput, EncashmentInput, LeaveAdjustmentInput, LeaveApplyInput } from "@peopleos/validation";
import type { LeaveBalanceDto, LeaveBalancesDto, LeaveRequestDto } from "@peopleos/shared-types";
import { AccessService } from "../access/access.service";
import { ApprovalFlowService, type Flow } from "../approval-flow/approval-flow.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { HolidaysService } from "../holidays/holidays.service";
import { NotificationsService } from "../notifications/notifications.service";
import { ShiftsService } from "../shifts/shifts.service";
import { DB, type Db } from "../infra/infra.module";
import { page } from "../org/list";

const BACKDATE_DAYS = 60;
const AHEAD_DAYS = 400;
const COMP_OFF_WINDOW_DAYS = 60;
/** A request made before approval chains existed has one step: the reporting manager. */
const flowOf = (r: LeaveRequestRow): Flow => ({ steps: r.steps?.length ? r.steps : [{ approver: "MANAGER", roleKey: null }], step: r.step ?? 0, trail: r.trail ?? [] });

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const sum = (rows: { days: number }[]) => Math.round(rows.reduce((a, r) => a + r.days, 0) * 100) / 100;

@Injectable()
export class LeaveService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly holidays: HolidaysService,
    private readonly shifts: ShiftsService,
    private readonly flow: ApprovalFlowService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------- helpers

  private async startMonth(organizationId: string, tx?: Tx): Promise<number> {
    return (await this.db.organization.findByIdOrThrow(organizationId, tx)).fiscalYearStartMonth;
  }

  private async centreOf(employeeId: string, tx?: Tx) {
    const employment = await this.db.employment.findFirst({ where: { employeeId, effectiveTo: null }, tx });
    if (!employment) throw AppError.conflict("NO_CURRENT_EMPLOYMENT", "This employee has no current centre.");
    return this.db.centre.findByIdOrThrow(employment.centreId, tx);
  }

  private eligible(type: LeaveTypeRow, employee: EmployeeRow) {
    return type.isActive && (!type.gender || type.gender === employee.gender);
  }

  /** A date the person would not have worked anyway: their centre's weekly off or a holiday. */
  private async dayOff(organizationId: string, employee: EmployeeRow, centre: CentreRow, from: string, to: string) {
    const calendar = await this.holidays.calendar(organizationId, from, to);
    const resolver = await this.shifts.resolver([employee], new Map([[employee.id, centre]]), from, to);
    return (date: string) => resolver.isWeeklyOff(employee.id, date) || calendar.isHoliday(date, centre.id);
  }

  private async addCredit(row: Omit<LeaveLedgerRow, "id" | "createdAt">, tx?: Tx) {
    try {
      await this.db.leaveLedger.create({ data: row, tx });
    } catch (e) {
      // A concurrent request credited the same period first; that is fine.
      if ((e as { code?: number }).code !== 11000) throw e;
    }
  }

  /**
   * Brings one leave year's credits up to date for a person: carry-forward from the year before,
   * then every accrual or grant due so far. Idempotent, so it can run on every read.
   */
  private async syncYear(employee: EmployeeRow, type: LeaveTypeRow, year: number, startMonth: number, asOf: string, tx?: Tx): Promise<void> {
    const compOff = type.kind === "COMP_OFF";
    // Compensatory off has no quota, but its unused days still carry into the next year.
    if (type.unlimited || (type.daysPerYear <= 0 && !compOff) || !this.eligible(type, employee)) return;
    // Tracking starts in the leave year the system went live; earlier years are covered by the opening balances HR enters.
    const org = await this.db.organization.findByIdOrThrow(employee.organizationId, tx);
    if (year < leaveYearOf(istDateKey(org.createdAt), startMonth)) return;
    const range = leaveYearRange(year, startMonth);
    const joined = employee.dateOfJoining ? istDateKey(employee.dateOfJoining) : "1970-01-01"; // unknown until HR enters it: treated as long-standing
    if (joined > range.to || asOf < range.from) return;

    if (type.carryForwardMax > 0 && joined < range.from) {
      const have = await this.db.leaveLedger.findFirst({ where: { employeeId: employee.id, leaveTypeId: type.id, year, kind: "CARRY", period: "CARRY" }, tx });
      if (!have) {
        await this.syncYear(employee, type, year - 1, startMonth, addDays(range.from, -1), tx);
        const previous = sum(await this.db.leaveLedger.findMany({ where: { employeeId: employee.id, leaveTypeId: type.id, year: year - 1 }, tx }));
        const carried = Math.min(Math.max(previous, 0), type.carryForwardMax);
        await this.addCredit({ organizationId: employee.organizationId, employeeId: employee.id, leaveTypeId: type.id, year, kind: "CARRY", days: carried, period: "CARRY", requestId: null, note: "Carried forward from the previous year", createdById: null }, tx);
      }
    }

    if (compOff) return; // its credits come from approved claims
    const plan = creditsSoFar({ daysPerYear: type.daysPerYear, accrual: type.accrual, year, startMonth, joinDate: joined, asOf: asOf > range.to ? range.to : asOf });
    if (!plan.length) return;
    const existing = new Set((await this.db.leaveLedger.findMany({ where: { employeeId: employee.id, leaveTypeId: type.id, year, period: { $ne: null } }, tx })).filter((r) => r.kind !== "CARRY").map((r) => r.period));
    for (const p of plan) {
      if (existing.has(p.period)) continue;
      await this.addCredit({ organizationId: employee.organizationId, employeeId: employee.id, leaveTypeId: type.id, year, kind: type.accrual === "YEARLY" ? "GRANT" : "ACCRUAL", days: p.days, period: p.period, requestId: null, note: null, createdById: null }, tx);
    }
  }

  private async balanceOf(employee: EmployeeRow, type: LeaveTypeRow, year: number, startMonth: number, tx?: Tx): Promise<LeaveBalanceDto> {
    await this.syncYear(employee, type, year, startMonth, istDateKey(new Date()), tx);
    const ledger = await this.db.leaveLedger.findMany({ where: { employeeId: employee.id, leaveTypeId: type.id, year }, tx });
    const range = leaveYearRange(year, startMonth);
    const pendingRows = await this.db.leaveRequest.findMany({ where: { employeeId: employee.id, leaveTypeId: type.id, status: "PENDING", kind: { $ne: "COMP_OFF" }, fromDate: { $gte: range.from, $lte: range.to } }, tx });
    const credited = sum(ledger.filter((r) => r.days > 0 && r.kind !== "REVERSAL"));
    const used = Math.round(-sum(ledger.filter((r) => r.kind === "USED" || r.kind === "REVERSAL")) * 100) / 100;
    const pending = sum(pendingRows);
    const balance = sum(ledger);
    return {
      leaveType: { id: type.id, code: type.code, name: type.name, paid: type.paid, unlimited: type.unlimited, allowHalfDay: type.allowHalfDay, kind: type.kind ?? "REGULAR", encashable: !!type.encashable, maxEncashDays: type.maxEncashDays ?? 0 },
      year,
      credited,
      used,
      pending,
      balance: type.unlimited ? null : balance,
      available: type.unlimited ? null : Math.round((balance - pending) * 100) / 100,
    };
  }

  // ------------------------------------------------------------------ balances

  async balancesOf(employeeId: string, tx?: Tx): Promise<LeaveBalancesDto> {
    const employee = await this.db.employee.findByIdOrThrow(employeeId, tx);
    const startMonth = await this.startMonth(employee.organizationId, tx);
    const today = istDateKey(new Date());
    const year = leaveYearOf(today, startMonth);
    const types = await this.db.leaveType.findMany({ where: { organizationId: employee.organizationId, isActive: true }, orderBy: { name: "asc" }, tx });
    const items: LeaveBalanceDto[] = [];
    for (const t of types) if (this.eligible(t, employee)) items.push(await this.balanceOf(employee, t, year, startMonth, tx));
    const range = leaveYearRange(year, startMonth);
    return { employee: { id: employee.id, employeeCode: employee.employeeCode, name: `${employee.firstName} ${employee.lastName}` }, year, yearFrom: range.from, yearTo: range.to, items };
  }

  async myBalances(auth: AuthContext) {
    if (!auth.employeeId) throw AppError.conflict("NO_EMPLOYEE_PROFILE", "Your login is not linked to an employee record, so there is no leave to track.");
    return this.balancesOf(auth.employeeId);
  }

  async employeeBalances(auth: AuthContext, employeeId: string) {
    const employee = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee) throw AppError.notFound("Employee");
    this.access.assertVisible(auth, "leave:read", await this.employees.contextFor(employeeId), "Employee");
    return this.balancesOf(employeeId);
  }

  /** HR adds or removes days (a bonus, a correction, a settlement). Needs a note and is audited. */
  async adjust(auth: AuthContext, input: LeaveAdjustmentInput, meta: RequestMeta) {
    const employee = await this.db.employee.findFirst({ where: { id: input.employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee) throw AppError.notFound("Employee");
    this.access.assertVisible(auth, "leave:manage", await this.employees.contextFor(input.employeeId), "Employee");
    const type = await this.db.leaveType.findFirst({ where: { id: input.leaveTypeId, organizationId: auth.organizationId } });
    if (!type) throw AppError.badRequest("LEAVE_TYPE_NOT_FOUND", "That leave type does not exist");
    if (type.unlimited) throw AppError.badRequest("NOT_TRACKED", `${type.name} has no balance to adjust.`);
    const startMonth = await this.startMonth(auth.organizationId);
    const year = leaveYearOf(istDateKey(new Date()), startMonth);
    await this.db.transaction(async (tx) => {
      await this.syncYear(employee, type, year, startMonth, istDateKey(new Date()), tx);
      const current = sum(await this.db.leaveLedger.findMany({ where: { employeeId: employee.id, leaveTypeId: type.id, year }, tx }));
      if (current + input.days < 0) throw AppError.conflict("BALANCE_BELOW_ZERO", `That would leave ${current + input.days} days. The balance is ${current}.`);
      await this.db.leaveLedger.create({ data: { organizationId: auth.organizationId, employeeId: employee.id, leaveTypeId: type.id, year, kind: "ADJUST", days: input.days, period: null, requestId: null, note: input.note, createdById: auth.userId }, tx });
      await this.audit.record({ action: "leave.adjust", entityType: "Employee", entityId: employee.id, actor: auth, changes: { leaveType: type.code, days: input.days, note: input.note }, meta }, tx);
    });
    return this.balancesOf(employee.id);
  }

  // ------------------------------------------------------------------ requests

  async apply(auth: AuthContext, input: LeaveApplyInput, meta: RequestMeta): Promise<LeaveRequestDto> {
    if (!auth.employeeId) throw AppError.conflict("NO_EMPLOYEE_PROFILE", "Your login is not linked to an employee record, so you cannot apply for leave.");
    const employee = await this.db.employee.findFirst({ where: { id: auth.employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee || (employee.status !== "ACTIVE" && employee.status !== "ON_NOTICE")) throw AppError.conflict("EMPLOYEE_INACTIVE", "This employee record is not active.");
    const type = await this.db.leaveType.findFirst({ where: { id: input.leaveTypeId, organizationId: auth.organizationId } });
    if (!type || !this.eligible(type, employee)) throw AppError.badRequest("LEAVE_TYPE_NOT_AVAILABLE", "That leave type is not available to you.");
    if (input.halfDay && !type.allowHalfDay) throw AppError.badRequest("HALF_DAY_NOT_ALLOWED", `${type.name} cannot be taken as a half day.`);

    const today = istDateKey(new Date());
    if (input.fromDate < addDays(today, -BACKDATE_DAYS)) throw AppError.badRequest("TOO_OLD", `Leave can be applied for at most ${BACKDATE_DAYS} days back. Ask HR to mark attendance instead.`);
    if (input.toDate > addDays(today, AHEAD_DAYS)) throw AppError.badRequest("TOO_FAR", "That date is too far ahead.");
    if (input.fromDate < (employee.dateOfJoining ? istDateKey(employee.dateOfJoining) : "1970-01-01")) throw AppError.badRequest("BEFORE_JOINING", "That date is before you joined.");
    const startMonth = await this.startMonth(auth.organizationId);
    const year = leaveYearOf(input.fromDate, startMonth);
    if (year !== leaveYearOf(input.toDate, startMonth)) throw AppError.badRequest("SPANS_LEAVE_YEARS", "These dates cross into the next leave year. Apply for each year separately.");

    const centre = await this.centreOf(employee.id);
    // Some leave (maternity, for example) counts every calendar day, weekly offs and holidays included.
    const isOff = type.countHolidays ? () => false : await this.dayOff(auth.organizationId, employee, centre, input.fromDate, input.toDate);
    const counted = countedDays(input.fromDate, input.toDate, isOff);
    if (counted.length === 0) throw AppError.badRequest("NO_WORKING_DAYS", "Every one of these dates is already a weekly off or a holiday.");
    const days = input.halfDay ? 0.5 : counted.length;
    if (type.maxConsecutiveDays && days > type.maxConsecutiveDays) throw AppError.conflict("TOO_LONG", `${type.name} can be taken for at most ${type.maxConsecutiveDays} days at a time.`);

    const overlap = await this.db.leaveRequest.findFirst({ where: { employeeId: employee.id, status: { $in: ["PENDING", "APPROVED"] }, kind: { $nin: ["COMP_OFF", "ENCASHMENT"] }, fromDate: { $lte: input.toDate }, toDate: { $gte: input.fromDate } } });
    if (overlap) throw AppError.conflict("OVERLAP", `You already have leave from ${overlap.fromDate} to ${overlap.toDate} that overlaps these dates.`);

    const steps = await this.flow.stepsFor(auth.organizationId, "LEAVE", employee.id, days);
    const created = await this.db.transaction(async (tx) => {
      if (!type.unlimited) {
        const b = await this.balanceOf(employee, type, year, startMonth, tx);
        if (days > (b.available ?? 0)) throw AppError.conflict("INSUFFICIENT_BALANCE", `You have ${b.available} day(s) of ${type.name} available and asked for ${days}.`, { available: b.available, requested: days });
      }
      const row = await this.db.leaveRequest.create({
        data: { organizationId: auth.organizationId, employeeId: employee.id, centreId: centre.id, leaveTypeId: type.id, kind: "LEAVE", fromDate: input.fromDate, toDate: input.toDate, halfDay: input.halfDay, days, reason: input.reason, status: "PENDING", steps, step: 0, trail: [] },
        tx,
      });
      await this.audit.record({ action: "leave.apply", entityType: "LeaveRequest", entityId: row.id, actor: auth, changes: { leaveType: type.code, fromDate: row.fromDate, toDate: row.toDate, days }, meta }, tx);
      return row;
    });
    await this.announceWaiting(created);
    return (await this.present(auth, [created]))[0]!;
  }

  /** A person who is signed in as an active employee; the one who may ask for leave, comp-off or encashment. */
  private async requester(auth: AuthContext): Promise<EmployeeRow> {
    if (!auth.employeeId) throw AppError.conflict("NO_EMPLOYEE_PROFILE", "Your login is not linked to an employee record, so you cannot make this request.");
    const employee = await this.db.employee.findFirst({ where: { id: auth.employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee || (employee.status !== "ACTIVE" && employee.status !== "ON_NOTICE")) throw AppError.conflict("EMPLOYEE_INACTIVE", "This employee record is not active.");
    return employee;
  }

  /**
   * Claims a day off for working on a weekly off or a holiday. Needs the worked day to be a day
   * off for this person and to have attendance on it. When approved, the days are credited to
   * the compensatory-off leave type, ready to be taken like any other leave.
   */
  async claimCompOff(auth: AuthContext, input: CompOffClaimInput, meta: RequestMeta): Promise<LeaveRequestDto> {
    const employee = await this.requester(auth);
    const type = await this.db.leaveType.findFirst({ where: { organizationId: auth.organizationId, kind: "COMP_OFF", isActive: true }, orderBy: { name: "asc" } });
    if (!type || !this.eligible(type, employee)) throw AppError.conflict("NO_COMP_OFF_TYPE", "Compensatory off is not set up. Ask HR to add a leave type of that kind.");
    const today = istDateKey(new Date());
    if (input.workedDate > today) throw AppError.badRequest("DATE_IN_FUTURE", "You can claim only for a day you have already worked.");
    if (input.workedDate < addDays(today, -COMP_OFF_WINDOW_DAYS)) throw AppError.badRequest("TOO_OLD", `Comp-off can be claimed for the last ${COMP_OFF_WINDOW_DAYS} days. Ask HR for an adjustment after that.`);
    const centre = await this.centreOf(employee.id);
    const isOff = await this.dayOff(auth.organizationId, employee, centre, input.workedDate, input.workedDate);
    if (!isOff(input.workedDate)) throw AppError.badRequest("NOT_A_DAY_OFF", "That was a working day for you, so there is nothing to compensate.");
    const day = await this.db.attendanceDay.findFirst({ where: { employeeId: employee.id, date: input.workedDate } });
    if (!day || day.status === "ABSENT") throw AppError.conflict("NO_ATTENDANCE", "There is no attendance for you on that day. Punch in, or ask for an attendance correction first.");
    const days = input.halfDay || day.status === "HALF_DAY" ? 0.5 : 1;
    const dup = await this.db.leaveRequest.findFirst({ where: { employeeId: employee.id, kind: "COMP_OFF", fromDate: input.workedDate, status: { $in: ["PENDING", "APPROVED"] } } });
    if (dup) throw AppError.conflict("ALREADY_CLAIMED", "You already claimed comp-off for that day.");
    const steps = await this.flow.stepsFor(auth.organizationId, "COMP_OFF", employee.id, days);
    const created = await this.db.transaction(async (tx) => {
      const row = await this.db.leaveRequest.create({
        data: { organizationId: auth.organizationId, employeeId: employee.id, centreId: centre.id, leaveTypeId: type.id, kind: "COMP_OFF", fromDate: input.workedDate, toDate: input.workedDate, halfDay: null, days, reason: input.reason, status: "PENDING", steps, step: 0, trail: [] },
        tx,
      });
      await this.audit.record({ action: "leave.comp_off_claim", entityType: "LeaveRequest", entityId: row.id, actor: auth, changes: { workedDate: input.workedDate, days }, meta }, tx);
      return row;
    });
    await this.announceWaiting(created);
    return (await this.present(auth, [created]))[0]!;
  }

  /** Asks to turn some of the balance of an encashable leave type into pay. Payroll picks up the approved days. */
  async requestEncashment(auth: AuthContext, input: EncashmentInput, meta: RequestMeta): Promise<LeaveRequestDto> {
    const employee = await this.requester(auth);
    const type = await this.db.leaveType.findFirst({ where: { id: input.leaveTypeId, organizationId: auth.organizationId } });
    if (!type || !this.eligible(type, employee)) throw AppError.badRequest("LEAVE_TYPE_NOT_AVAILABLE", "That leave type is not available to you.");
    if (!type.encashable) throw AppError.badRequest("NOT_ENCASHABLE", `${type.name} cannot be encashed.`);
    const startMonth = await this.startMonth(auth.organizationId);
    const today = istDateKey(new Date());
    const year = leaveYearOf(today, startMonth);
    const range = leaveYearRange(year, startMonth);
    const centre = await this.centreOf(employee.id);
    const steps = await this.flow.stepsFor(auth.organizationId, "ENCASHMENT", employee.id, input.days);
    const created = await this.db.transaction(async (tx) => {
      const taken = sum(await this.db.leaveRequest.findMany({ where: { employeeId: employee.id, leaveTypeId: type.id, kind: "ENCASHMENT", status: { $in: ["PENDING", "APPROVED"] }, fromDate: { $gte: range.from, $lte: range.to } }, tx }));
      if (taken + input.days > type.maxEncashDays) throw AppError.conflict("ENCASH_LIMIT", `${type.name} can be encashed for at most ${type.maxEncashDays} day(s) a year. ${taken} already requested or encashed.`, { limit: type.maxEncashDays, taken });
      const b = await this.balanceOf(employee, type, year, startMonth, tx);
      if (input.days > (b.available ?? 0)) throw AppError.conflict("INSUFFICIENT_BALANCE", `You have ${b.available} day(s) of ${type.name} available and asked to encash ${input.days}.`, { available: b.available, requested: input.days });
      const row = await this.db.leaveRequest.create({
        data: { organizationId: auth.organizationId, employeeId: employee.id, centreId: centre.id, leaveTypeId: type.id, kind: "ENCASHMENT", fromDate: today, toDate: today, halfDay: null, days: input.days, reason: input.reason, status: "PENDING", steps, step: 0, trail: [] },
        tx,
      });
      await this.audit.record({ action: "leave.encashment_request", entityType: "LeaveRequest", entityId: row.id, actor: auth, changes: { leaveType: type.code, days: input.days }, meta }, tx);
      return row;
    });
    await this.announceWaiting(created);
    return (await this.present(auth, [created]))[0]!;
  }

  private async load(auth: AuthContext, id: string, tx?: Tx): Promise<LeaveRequestRow> {
    const row = await this.db.leaveRequest.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
    if (!row) throw AppError.notFound("Leave request");
    return row;
  }

  async decide(auth: AuthContext, id: string, input: DecisionInput, meta: RequestMeta): Promise<LeaveRequestDto> {
    let advanced = false;
    const decided = await this.db.transaction(async (tx) => {
      const req = await this.load(auth, id, tx);
      const kind = req.kind ?? "LEAVE";
      const flow = flowOf(req);
      if (!(await this.flow.canDecide(auth, kind, req.employeeId, flow, tx))) throw AppError.notFound("Leave request");
      if (req.employeeId === auth.employeeId) throw AppError.forbidden("SELF_APPROVAL", "You cannot decide your own request. Someone else must.");
      if (req.status !== "PENDING") throw AppError.conflict("ALREADY_DECIDED", `This request is already ${req.status.toLowerCase()}.`);
      const trail = [...flow.trail, { userId: auth.userId, name: auth.displayName, step: flow.step, decision: input.decision, note: input.note ?? null, at: new Date() }];
      // A step that is not the last one passes the request on instead of settling it.
      if (input.decision === "APPROVE" && flow.step + 1 < flow.steps.length) {
        advanced = true;
        const next = await this.db.leaveRequest.update({ where: { id }, data: { step: flow.step + 1, trail }, tx });
        await this.audit.record({ action: "leave.approve_step", entityType: "LeaveRequest", entityId: id, actor: auth, changes: { employeeId: req.employeeId, kind, step: flow.step + 1, of: flow.steps.length, note: input.note }, meta }, tx);
        return next;
      }
      const type = await this.db.leaveType.findByIdOrThrow(req.leaveTypeId, tx);
      if (input.decision === "APPROVE") {
        const employee = await this.db.employee.findByIdOrThrow(req.employeeId, tx);
        const startMonth = await this.startMonth(auth.organizationId, tx);
        const entry = { organizationId: auth.organizationId, employeeId: req.employeeId, leaveTypeId: type.id, period: null, requestId: req.id, createdById: auth.userId };
        if (req.kind === "COMP_OFF") {
          // The credit lands in the leave year it is approved in; the period keeps a repeat approval from crediting twice.
          const year = leaveYearOf(istDateKey(new Date()), startMonth);
          await this.db.leaveLedger.create({ data: { ...entry, year, kind: "GRANT", days: req.days, period: `CO:${req.id}`, note: `Worked on ${req.fromDate}` }, tx });
        } else if (req.kind === "ENCASHMENT") {
          const year = leaveYearOf(req.fromDate, startMonth);
          const b = await this.balanceOf(employee, type, year, startMonth, tx);
          if (req.days > b.balance!) throw AppError.conflict("INSUFFICIENT_BALANCE", `The balance no longer covers encashing ${req.days} day(s) of ${type.name}.`);
          await this.db.leaveLedger.create({ data: { ...entry, year, kind: "ADJUST", days: -req.days, note: "Encashed" }, tx });
        } else if (!type.unlimited) {
          const year = leaveYearOf(req.fromDate, startMonth);
          const b = await this.balanceOf(employee, type, year, startMonth, tx);
          // Approving uses days from the balance; other waiting requests are checked when they are decided.
          if (req.days > b.balance!) throw AppError.conflict("INSUFFICIENT_BALANCE", `The balance no longer covers ${req.days} day(s) of ${type.name}.`);
          await this.db.leaveLedger.create({ data: { ...entry, year, kind: "USED", days: -req.days, note: null }, tx });
        }
      }
      const row = await this.db.leaveRequest.update({ where: { id }, data: { status: input.decision === "APPROVE" ? "APPROVED" : "REJECTED", decidedById: auth.userId, decidedAt: new Date(), decisionNote: input.note, trail }, tx });
      await this.audit.record({ action: input.decision === "APPROVE" ? "leave.approve" : "leave.reject", entityType: "LeaveRequest", entityId: id, actor: auth, changes: { employeeId: req.employeeId, days: req.days, note: input.note }, meta }, tx);
      return row;
    });
    await (advanced ? this.announceWaiting(decided) : this.announceDecided(decided, auth.displayName));
    return (await this.present(auth, [decided]))[0]!;
  }

  private async titleOf(r: LeaveRequestRow): Promise<{ who: string; what: string; detail: string }> {
    const [employee, type] = await Promise.all([this.db.employee.findFirst({ where: { id: r.employeeId } }), this.db.leaveType.findFirst({ where: { id: r.leaveTypeId } })]);
    const days = `${r.days} day${r.days === 1 ? "" : "s"}`;
    const kind = r.kind ?? "LEAVE";
    return {
      who: employee ? `${employee.firstName} ${employee.lastName}` : "An employee",
      what: kind === "COMP_OFF" ? "comp-off claim" : kind === "ENCASHMENT" ? `encashment of ${type?.name ?? "leave"}` : `${type?.name ?? "leave"} request`,
      detail: kind === "COMP_OFF" ? `${days} for working on ${r.fromDate}` : kind === "ENCASHMENT" ? days : r.fromDate === r.toDate ? `${days} on ${r.fromDate}` : `${days} from ${r.fromDate} to ${r.toDate}`,
    };
  }

  /** Tells the people who decide the request's current step that it is waiting. */
  private async announceWaiting(r: LeaveRequestRow): Promise<void> {
    const requester = await this.db.user.findFirst({ where: { employeeId: r.employeeId } });
    const ids = (await this.flow.approverUserIds(r.organizationId, r.kind ?? "LEAVE", r.employeeId, flowOf(r))).filter((u) => u !== requester?.id);
    const t = await this.titleOf(r);
    await this.notifications.notify(ids, { organizationId: r.organizationId, kind: "approval.waiting", title: `${t.who}: ${t.what} is waiting for you`, body: `${t.detail}. ${r.reason}`, link: "/approvals", email: { buttonLabel: "Review request" } });
  }

  /** Tells the person who asked how it went. */
  private async announceDecided(r: LeaveRequestRow, by: string): Promise<void> {
    const requester = await this.db.user.findFirst({ where: { employeeId: r.employeeId } });
    if (!requester) return;
    const t = await this.titleOf(r);
    const approved = r.status === "APPROVED";
    await this.notifications.notify([requester.id], { organizationId: r.organizationId, kind: "approval.decided", title: `Your ${t.what} was ${approved ? "approved" : "rejected"}`, body: `${t.detail}. ${approved ? "Approved" : "Rejected"} by ${by}.${r.decisionNote ? ` ${r.decisionNote}` : ""}`, link: "/leave", email: { buttonLabel: "Open my leave" } });
  }
  async cancel(auth: AuthContext, id: string, meta: RequestMeta): Promise<LeaveRequestDto> {
    const cancelled = await this.db.transaction(async (tx) => {
      const req = await this.load(auth, id, tx);
      const own = req.employeeId === auth.employeeId;
      if (!own) this.access.assertVisible(auth, "leave:manage", await this.employees.contextFor(req.employeeId, tx), "Leave request");
      if (req.status === "PENDING") {
        // anyone allowed above may withdraw a pending request
      } else if (req.status === "APPROVED") {
        if (req.kind === "COMP_OFF" || req.kind === "ENCASHMENT") throw AppError.conflict("NOT_CANCELLABLE", "An approved comp-off claim or encashment cannot be cancelled here. Ask HR to adjust the balance.");
        if (own && req.fromDate <= istDateKey(new Date())) throw AppError.conflict("ALREADY_STARTED", "This leave has already started. Ask HR to cancel it.");
        const used = await this.db.leaveLedger.findFirst({ where: { requestId: req.id, kind: "USED" }, tx });
        if (used) {
          await this.db.leaveLedger.create({ data: { organizationId: auth.organizationId, employeeId: req.employeeId, leaveTypeId: req.leaveTypeId, year: used.year, kind: "REVERSAL", days: -used.days, period: null, requestId: req.id, note: "Leave cancelled", createdById: auth.userId }, tx });
        }
      } else {
        throw AppError.conflict("NOT_CANCELLABLE", `A ${req.status.toLowerCase()} request cannot be cancelled.`);
      }
      const row = await this.db.leaveRequest.update({ where: { id }, data: { status: "CANCELLED", decidedById: auth.userId, decidedAt: new Date() }, tx });
      await this.audit.record({ action: "leave.cancel", entityType: "LeaveRequest", entityId: id, actor: auth, changes: { was: req.status, byOwner: own }, meta }, tx);
      return row;
    });
    return (await this.present(auth, [cancelled]))[0]!;
  }

  // ------------------------------------------------------------------ listings

  /** Builds the API shape for a batch of requests, with names and what the viewer may do. */
  async present(auth: AuthContext, rows: LeaveRequestRow[]): Promise<LeaveRequestDto[]> {
    if (!rows.length) return [];
    const [employees, types, centres, users, roleNames] = await Promise.all([
      this.db.employee.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.employeeId))] } } }),
      this.db.leaveType.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.leaveTypeId))] } } }),
      this.db.centre.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.centreId))] } } }),
      this.db.user.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.decidedById).filter((x): x is string => !!x))] } } }),
      this.flow.roleNames(auth.organizationId),
    ]);
    const decidable = new Set<string>();
    for (const r of rows) if (r.status === "PENDING" && r.employeeId !== auth.employeeId && (await this.flow.canDecide(auth, r.kind ?? "LEAVE", r.employeeId, flowOf(r)))) decidable.add(r.id);
    const emp = new Map(employees.map((e) => [e.id, e]));
    const type = new Map(types.map((t) => [t.id, t]));
    const centre = new Map(centres.map((c) => [c.id, c]));
    const user = new Map(users.map((u) => [u.id, u]));
    const today = istDateKey(new Date());
    return rows.map((r) => {
      const e = emp.get(r.employeeId)!;
      const t = type.get(r.leaveTypeId)!;
      const own = r.employeeId === auth.employeeId;
      return {
        id: r.id,
        kind: r.kind ?? "LEAVE",
        employee: { id: e.id, employeeCode: e.employeeCode, name: `${e.firstName} ${e.lastName}`, centre: centre.get(r.centreId)?.name ?? null },
        leaveType: { id: t.id, code: t.code, name: t.name, kind: t.kind ?? "REGULAR" },
        fromDate: r.fromDate,
        toDate: r.toDate,
        halfDay: r.halfDay,
        days: r.days,
        reason: r.reason,
        status: r.status,
        decidedBy: r.decidedById ? (user.get(r.decidedById)?.displayName ?? null) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        createdAt: r.createdAt.toISOString(),
        approval: this.flow.progress(flowOf(r), roleNames),
        can: { cancel: own && (r.status === "PENDING" || (r.status === "APPROVED" && (r.kind ?? "LEAVE") === "LEAVE" && r.fromDate > today)), decide: decidable.has(r.id) },
      };
    });
  }

  async myRequests(auth: AuthContext, q: { page: number; pageSize: number; status?: string }) {
    if (!auth.employeeId) return page([], 0, q);
    const where = { employeeId: auth.employeeId, ...(q.status ? { status: q.status } : {}) };
    const [total, rows] = await Promise.all([
      this.db.leaveRequest.count({ where }),
      this.db.leaveRequest.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return page(await this.present(auth, rows), total, q);
  }

  /** Requests waiting at a step the caller decides; for other statuses, requests of people the caller's access covers. */
  async listForApprover(auth: AuthContext, q: { page: number; pageSize: number; status: string }) {
    if (q.status === "PENDING") {
      const pending = await this.db.leaveRequest.findMany({ where: { organizationId: auth.organizationId, status: "PENDING" }, orderBy: [{ fromDate: "asc" }], take: 1000 });
      const mine: LeaveRequestRow[] = [];
      for (const r of pending) if (r.employeeId !== auth.employeeId && (await this.flow.canDecide(auth, r.kind ?? "LEAVE", r.employeeId, flowOf(r)))) mine.push(r);
      return { total: mine.length, rows: mine.slice((q.page - 1) * q.pageSize, q.page * q.pageSize) };
    }
    const visible = await this.employees.visibility(auth, "leave:approve");
    const ids = (await this.db.employee.findMany({ where: { $and: [{ organizationId: auth.organizationId, deletedAt: null }, visible] } })).map((e) => e.id).filter((id) => id !== auth.employeeId);
    const where = { organizationId: auth.organizationId, employeeId: { $in: ids }, status: q.status };
    const [total, rows] = await Promise.all([
      this.db.leaveRequest.count({ where }),
      this.db.leaveRequest.findMany({ where, orderBy: [{ updatedAt: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return { total, rows };
  }

  /** Approved leave in a range, by employee, for attendance. */
  async approvedLeaves(employeeIds: string[], from: string, to: string) {
    if (!employeeIds.length) return [];
    return this.db.leaveRequest.findMany({ where: { employeeId: { $in: employeeIds }, status: "APPROVED", kind: { $nin: ["COMP_OFF", "ENCASHMENT"] }, fromDate: { $lte: to }, toDate: { $gte: from } } });
  }
}
