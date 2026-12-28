import { Inject, Injectable } from "@nestjs/common";
import type { CentreRow, EmployeeRow, RosterEntryRow, ShiftRow, Tx } from "@peopleos/database";
import { contains } from "@peopleos/database";
import { DEFAULT_POLICY, datesBetween, hasPermission, weekdayOf, type AttendancePolicy } from "@peopleos/business-rules";
import type { RosterUpdateInput, ShiftInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { DB, type Db } from "../infra/infra.module";
import { page } from "../org/list";

/** A centre record made before attendance existed lacks these fields; each falls back to the standard policy. */
const centreHours = (c: Pick<CentreRow, "workStart" | "workEnd" | "graceMinutes" | "fullDayMinutes" | "halfDayMinutes" | "weeklyOffs">): AttendancePolicy => ({
  workStart: c.workStart ?? DEFAULT_POLICY.workStart,
  workEnd: c.workEnd ?? DEFAULT_POLICY.workEnd,
  graceMinutes: c.graceMinutes ?? DEFAULT_POLICY.graceMinutes,
  fullDayMinutes: c.fullDayMinutes ?? DEFAULT_POLICY.fullDayMinutes,
  halfDayMinutes: c.halfDayMinutes ?? DEFAULT_POLICY.halfDayMinutes,
  weeklyOffs: c.weeklyOffs ?? DEFAULT_POLICY.weeklyOffs,
});
const shiftHours = (s: ShiftRow, weeklyOffs: number[]): AttendancePolicy => ({
  workStart: s.startTime,
  workEnd: s.endTime,
  graceMinutes: s.graceMinutes,
  fullDayMinutes: s.fullDayMinutes,
  halfDayMinutes: s.halfDayMinutes,
  weeklyOffs,
});

/** Answers "which hours and which days off apply to this person on this date?" for a batch of people and dates. */
export interface PolicyResolver {
  policyFor(employeeId: string, date: string): AttendancePolicy;
  /** A day off from the roster or the centre's weekly off. Holidays are separate. */
  isWeeklyOff(employeeId: string, date: string): boolean;
}

@Injectable()
export class ShiftsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
  ) {}

  /**
   * The precedence is: the roster entry for that date (a shift, or a day off), then the person's
   * default shift, then the centre's standard hours and weekly offs.
   */
  async resolver(people: Pick<EmployeeRow, "id" | "shiftId">[], centreOf: Map<string, CentreRow>, from: string, to: string, tx?: Tx): Promise<PolicyResolver> {
    const ids = people.map((p) => p.id);
    const entries: RosterEntryRow[] = ids.length ? await this.db.rosterEntry.findMany({ where: { employeeId: { $in: ids }, date: { $gte: from, $lte: to } }, tx }) : [];
    const shiftIds = [...new Set([...people.map((p) => p.shiftId), ...entries.map((e) => e.shiftId)].filter((x): x is string => !!x))];
    const shifts = new Map((shiftIds.length ? await this.db.shift.findMany({ where: { id: { $in: shiftIds } }, tx }) : []).map((s) => [s.id, s]));
    const byKey = new Map(entries.map((e) => [`${e.employeeId}|${e.date}`, e]));
    const defaultShift = new Map(people.map((p) => [p.id, p.shiftId ? shifts.get(p.shiftId) : undefined]));
    const standard = (employeeId: string): AttendancePolicy => {
      const c = centreOf.get(employeeId);
      return c ? centreHours(c) : { workStart: "09:00", workEnd: "18:00", graceMinutes: 15, fullDayMinutes: 480, halfDayMinutes: 240, weeklyOffs: [0] };
    };
    return {
      policyFor(employeeId, date) {
        const base = standard(employeeId);
        const entry = byKey.get(`${employeeId}|${date}`);
        const shift = entry ? (entry.shiftId ? shifts.get(entry.shiftId) : undefined) : defaultShift.get(employeeId);
        return shift ? shiftHours(shift, base.weeklyOffs) : base;
      },
      isWeeklyOff(employeeId, date) {
        const entry = byKey.get(`${employeeId}|${date}`);
        if (entry) return entry.shiftId === null;
        return standard(employeeId).weeklyOffs.includes(weekdayOf(date));
      },
    };
  }

  // -------------------------------------------------------------------- shifts

  private async assertCentre(auth: AuthContext, centreId: string | null) {
    if (!centreId) return;
    const centre = await this.db.centre.findFirst({ where: { id: centreId, organizationId: auth.organizationId, deletedAt: null } });
    if (!centre) throw AppError.badRequest("CENTRE_NOT_FOUND", "That centre does not exist");
  }

  async list(auth: AuthContext, q: { page: number; pageSize: number; search?: string; isActive?: boolean; centreId?: string }) {
    if (!hasPermission(auth.grants, "shift:manage") && !hasPermission(auth.grants, "attendance:read")) throw AppError.forbidden();
    const where = {
      organizationId: auth.organizationId,
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(q.centreId ? { $or: [{ centreId: null }, { centreId: q.centreId }] } : {}),
      ...(q.search ? { $and: [{ $or: [{ name: contains(q.search) }, { code: contains(q.search) }] }] } : {}),
    };
    const [total, items] = await Promise.all([
      this.db.shift.count({ where }),
      this.db.shift.findMany({ where, orderBy: [{ isActive: "desc" }, { name: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    const centres = new Map((await this.db.centre.findMany({ where: { id: { $in: [...new Set(items.map((i) => i.centreId).filter((x): x is string => !!x))] } } })).map((c) => [c.id, c.name]));
    return page(items.map((s) => ({ ...s, centreName: s.centreId ? (centres.get(s.centreId) ?? null) : null })), total, q);
  }

  async create(auth: AuthContext, input: ShiftInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "shift:manage");
    await this.assertCentre(auth, input.centreId);
    return this.db.transaction(async (tx) => {
      const row = await this.db.shift.create({ data: { ...input, organizationId: auth.organizationId }, tx });
      await this.audit.record({ action: "shift.create", entityType: "Shift", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  async update(auth: AuthContext, id: string, input: Omit<ShiftInput, "code">, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "shift:manage");
    await this.assertCentre(auth, input.centreId);
    return this.db.transaction(async (tx) => {
      const before = await this.db.shift.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Shift");
      const after = await this.db.shift.update({ where: { id }, data: input, tx });
      await this.audit.record({ action: "shift.update", entityType: "Shift", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "shift:manage");
    return this.db.transaction(async (tx) => {
      const before = await this.db.shift.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Shift");
      if (!isActive) {
        const using = await this.db.employee.count({ where: { shiftId: id, deletedAt: null, status: { $in: ["ACTIVE", "ON_NOTICE"] } }, tx });
        if (using > 0) throw AppError.conflict("SHIFT_IN_USE", `${using} employee(s) have this as their default shift. Change theirs first.`, { using });
      }
      const after = await this.db.shift.update({ where: { id }, data: { isActive }, tx });
      await this.audit.record({ action: isActive ? "shift.activate" : "shift.deactivate", entityType: "Shift", entityId: id, actor: auth, changes: diff({ isActive: before.isActive }, { isActive }), meta }, tx);
      return after;
    });
  }

  // ------------------------------------------------------------ default shift and roster

  private async manageableEmployee(auth: AuthContext, employeeId: string, tx?: Tx) {
    const employee = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!employee) throw AppError.notFound("Employee");
    this.access.assertVisible(auth, "shift:manage", await this.employees.contextFor(employeeId, tx), "Employee");
    const employment = await this.db.employment.findFirst({ where: { employeeId, effectiveTo: null }, tx });
    return { employee, centreId: employment?.centreId ?? null };
  }

  private async assertUsable(auth: AuthContext, shiftId: string, centreId: string | null, tx?: Tx) {
    const shift = await this.db.shift.findFirst({ where: { id: shiftId, organizationId: auth.organizationId }, tx });
    if (!shift) throw AppError.badRequest("SHIFT_NOT_FOUND", "That shift does not exist");
    if (!shift.isActive) throw AppError.conflict("SHIFT_INACTIVE", `${shift.name} is not in use any more.`);
    if (shift.centreId && shift.centreId !== centreId) throw AppError.badRequest("SHIFT_OTHER_CENTRE", `${shift.name} belongs to a different centre.`);
    return shift;
  }

  async setDefault(auth: AuthContext, employeeId: string, shiftId: string | null, meta: RequestMeta) {
    return this.db.transaction(async (tx) => {
      const { employee, centreId } = await this.manageableEmployee(auth, employeeId, tx);
      if (shiftId) await this.assertUsable(auth, shiftId, centreId, tx);
      await this.db.employee.update({ where: { id: employeeId }, data: { shiftId }, tx });
      await this.audit.record({ action: "shift.default_set", entityType: "Employee", entityId: employeeId, actor: auth, changes: { from: employee.shiftId, to: shiftId }, meta }, tx);
      return { employeeId, shiftId };
    });
  }

  /** A week of the roster for one centre: everyone the caller may plan, with their default shift and each day's plan. */
  async roster(auth: AuthContext, q: { centreId: string; weekStart?: string; search?: string }) {
    const centre = await this.db.centre.findFirst({ where: { id: q.centreId, organizationId: auth.organizationId, deletedAt: null } });
    if (!centre) throw AppError.notFound("Centre");
    const from = q.weekStart ?? new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    const dates = datesBetween(from, new Date(Date.parse(`${from}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10));
    const inCentre = await this.db.employment.distinct("employeeId", { effectiveTo: null, centreId: centre.id });
    const visible = await this.employees.visibility(auth, "shift:manage");
    const people = await this.db.employee.findMany({
      where: {
        $and: [
          { organizationId: auth.organizationId, deletedAt: null, status: { $in: ["ACTIVE", "ON_NOTICE"] } },
          { id: { $in: inCentre } },
          visible,
          ...(q.search ? [{ $or: [{ firstName: contains(q.search) }, { lastName: contains(q.search) }, { employeeCode: contains(q.search) }] }] : []),
        ],
      },
      orderBy: { employeeCode: "asc" },
      take: 500,
    });
    const entries = people.length ? await this.db.rosterEntry.findMany({ where: { employeeId: { $in: people.map((p) => p.id) }, date: { $gte: dates[0]!, $lte: dates[6]! } } }) : [];
    const byKey = new Map(entries.map((e) => [`${e.employeeId}|${e.date}`, e]));
    const shifts = await this.db.shift.findMany({ where: { organizationId: auth.organizationId, isActive: true, $or: [{ centreId: null }, { centreId: centre.id }] }, orderBy: { name: "asc" } });
    return {
      centre: { id: centre.id, name: centre.name, weeklyOffs: centre.weeklyOffs ?? DEFAULT_POLICY.weeklyOffs },
      dates,
      shifts: shifts.map((s) => ({ id: s.id, code: s.code, name: s.name, startTime: s.startTime, endTime: s.endTime })),
      items: people.map((p) => ({
        employee: { id: p.id, employeeCode: p.employeeCode, name: `${p.firstName} ${p.lastName}`, shiftId: p.shiftId },
        days: dates.map((date) => {
          const e = byKey.get(`${p.id}|${date}`);
          return { date, value: e ? (e.shiftId ?? "OFF") : "DEFAULT" };
        }),
      })),
    };
  }

  async updateRoster(auth: AuthContext, input: RosterUpdateInput, meta: RequestMeta) {
    return this.db.transaction(async (tx) => {
      const cache = new Map<string, { centreId: string | null }>();
      let written = 0;
      let cleared = 0;
      for (const entry of input.entries) {
        let info = cache.get(entry.employeeId);
        if (!info) {
          info = await this.manageableEmployee(auth, entry.employeeId, tx);
          cache.set(entry.employeeId, info);
        }
        if (entry.value === "DEFAULT") {
          const r = await this.db.rosterEntry.deleteMany({ where: { employeeId: entry.employeeId, date: entry.date }, tx });
          cleared += r.count;
          continue;
        }
        const shiftId = entry.value === "OFF" ? null : (await this.assertUsable(auth, entry.value, info.centreId, tx)).id;
        const existing = await this.db.rosterEntry.findFirst({ where: { employeeId: entry.employeeId, date: entry.date }, tx });
        if (existing) await this.db.rosterEntry.update({ where: { id: existing.id }, data: { shiftId, createdById: auth.userId }, tx });
        else await this.db.rosterEntry.create({ data: { organizationId: auth.organizationId, employeeId: entry.employeeId, date: entry.date, shiftId, createdById: auth.userId }, tx });
        written++;
      }
      await this.audit.record({ action: "roster.update", entityType: "Roster", actor: auth, changes: { written, cleared, people: cache.size }, meta }, tx);
      return { written, cleared };
    });
  }
}
