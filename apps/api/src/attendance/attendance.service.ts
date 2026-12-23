import { Inject, Injectable } from "@nestjs/common";
import type { AttendanceDayRow, AttendanceEventRow, CentreRow, Tx } from "@peopleos/database";
import {
  DEFAULT_POLICY,
  datesBetween,
  deriveDay,
  distanceMetres,
  istDateKey,
  istInstant,
  monthRange,
  weekdayOf,
  type AttendancePolicy,
} from "@peopleos/business-rules";
import type {
  AttendanceDayDto,
  AttendanceMonthDto,
  AttendanceSummaryDto,
  AttendanceTodayDto,
  RosterStatus,
  TeamAttendanceDto,
  TeamAttendanceRowDto,
} from "@peopleos/shared-types";
import type { ManualDayInput, PunchInput, TeamQuery } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { DB, type Db } from "../infra/infra.module";

/** Two punches closer together than this are treated as an accidental double tap. */
const COOLDOWN_SECONDS = 30;
/** A position less precise than this cannot prove the person is inside the geofence. */
const MAX_ACCURACY_M = 200;
const TEAM_LIMIT = 5000;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const policyOf = (c: Pick<CentreRow, "workStart" | "workEnd" | "graceMinutes" | "fullDayMinutes" | "halfDayMinutes" | "weeklyOffs"> | null | undefined): AttendancePolicy =>
  c
    ? { workStart: c.workStart, workEnd: c.workEnd, graceMinutes: c.graceMinutes, fullDayMinutes: c.fullDayMinutes, halfDayMinutes: c.halfDayMinutes, weeklyOffs: c.weeklyOffs }
    : DEFAULT_POLICY;

function dayDto(date: string, row: AttendanceDayRow | null | undefined, implied: AttendanceDayDto["status"], recorded = !!row): AttendanceDayDto {
  return {
    date,
    status: row?.status ?? implied,
    recorded: !!row && recorded,
    firstIn: iso(row?.firstIn ?? null),
    lastOut: iso(row?.lastOut ?? null),
    workedMinutes: row?.workedMinutes ?? 0,
    open: row?.open ?? false,
    late: row?.late ?? false,
    lateMinutes: row?.lateMinutes ?? 0,
    source: row?.source ?? null,
    manualReason: row?.manualReason ?? null,
  };
}

@Injectable()
export class AttendanceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
  ) {}

  // ------------------------------------------------------------------ helpers

  /** The employee behind a login, their current centre and the policy that applies to them. */
  private async self(auth: AuthContext, tx?: Tx) {
    if (!auth.employeeId) throw AppError.conflict("NO_EMPLOYEE_PROFILE", "Your login is not linked to an employee record, so there is no attendance to track. Ask HR to link it.");
    const employee = await this.db.employee.findFirst({ where: { id: auth.employeeId, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!employee) throw AppError.notFound("Employee");
    if (employee.status !== "ACTIVE" && employee.status !== "ON_NOTICE") throw AppError.conflict("EMPLOYEE_INACTIVE", "This employee record is not active.");
    const employment = await this.db.employment.findFirst({ where: { employeeId: employee.id, effectiveTo: null }, tx });
    if (!employment) throw AppError.conflict("NO_CURRENT_EMPLOYMENT", "This employee has no current centre.");
    const centre = await this.db.centre.findByIdOrThrow(employment.centreId, tx);
    return { employee, centre };
  }

  private async centreOfEmployee(employeeId: string, tx?: Tx) {
    const employment = await this.db.employment.findFirst({ where: { employeeId, effectiveTo: null }, tx });
    return employment ? await this.db.centre.findById(employment.centreId, tx) : null;
  }

  /** Recomputes the day from its punches, unless HR has set it by hand. */
  private async refreshDay(employeeId: string, centre: CentreRow, date: string, organizationId: string, tx: Tx): Promise<AttendanceDayRow> {
    const existing = await this.db.attendanceDay.findFirst({ where: { employeeId, date }, tx });
    if (existing?.source === "MANUAL") return existing;
    // Manual punches are HR's record of a correction; the day is derived from real punches only.
    const events = await this.db.attendanceEvent.findMany({ where: { employeeId, date, source: { $ne: "MANUAL" } }, orderBy: { at: "asc" }, tx });
    const d = deriveDay(events, policyOf(centre), date);
    const data = { status: d.status, firstIn: d.firstIn, lastOut: d.lastOut, workedMinutes: d.workedMinutes, open: d.open, late: d.late, lateMinutes: d.lateMinutes, centreId: centre.id, source: "AUTO" };
    if (existing) return this.db.attendanceDay.update({ where: { id: existing.id }, data, tx });
    return this.db.attendanceDay.create({ data: { organizationId, employeeId, date, ...data }, tx });
  }

  // ------------------------------------------------------------------- punching

  async punch(auth: AuthContext, input: PunchInput) {
    const { employee, centre } = await this.self(auth);
    const now = new Date();
    const date = istDateKey(now);

    const last = await this.db.attendanceEvent.findFirst({ where: { employeeId: employee.id }, orderBy: [{ at: "desc" }, { id: "desc" }] });
    if (last && now.getTime() - last.at.getTime() < COOLDOWN_SECONDS * 1000) {
      throw AppError.conflict("TOO_SOON", `You punched a moment ago. Wait ${COOLDOWN_SECONDS} seconds before punching again.`);
    }
    const todays = await this.db.attendanceEvent.findMany({ where: { employeeId: employee.id, date, source: { $ne: "MANUAL" } }, orderBy: { at: "asc" } });
    const type = todays.length && todays[todays.length - 1]!.type === "IN" ? "OUT" : "IN";

    // ---- geofence: when the centre has coordinates, the punch must prove it is there.
    let distanceM: number | null = null;
    let within: boolean | null = null;
    const hasPosition = typeof input.latitude === "number" && typeof input.longitude === "number";
    if (centre.latitude !== null && centre.longitude !== null) {
      if (!hasPosition) throw new AppError("LOCATION_REQUIRED", "Allow location access so we can check you are at the centre.", 422);
      if ((input.accuracy ?? 0) > MAX_ACCURACY_M) {
        throw new AppError("LOCATION_INACCURATE", `Your location is not precise enough (about ${Math.round(input.accuracy!)} m). Move to an open area or turn on GPS and try again.`, 422, { accuracyM: Math.round(input.accuracy!) });
      }
      distanceM = Math.round(distanceMetres({ latitude: input.latitude!, longitude: input.longitude! }, { latitude: centre.latitude, longitude: centre.longitude }));
      within = distanceM <= centre.geofenceRadiusM;
      if (!within) {
        throw new AppError("OUTSIDE_GEOFENCE", `You are about ${distanceM} m from ${centre.name}. You can punch within ${centre.geofenceRadiusM} m.`, 422, {
          distanceM,
          radiusM: centre.geofenceRadiusM,
          centre: centre.name,
        });
      }
    }

    await this.db.transaction(async (tx) => {
      await this.db.attendanceEvent.create({
        data: {
          organizationId: auth.organizationId,
          employeeId: employee.id,
          centreId: centre.id,
          date,
          type,
          at: now,
          source: input.source,
          latitude: hasPosition ? input.latitude : null,
          longitude: hasPosition ? input.longitude : null,
          accuracyM: input.accuracy ?? null,
          distanceM,
          withinGeofence: within,
        },
        tx,
      });
      await this.refreshDay(employee.id, centre, date, auth.organizationId, tx);
    });
    return this.today(auth);
  }

  async today(auth: AuthContext): Promise<AttendanceTodayDto> {
    const date = istDateKey(new Date());
    if (!auth.employeeId) return { date, employeeLinked: false, nextAction: "IN", day: null, events: [], centre: null };
    const { employee, centre } = await this.self(auth);
    const events = await this.db.attendanceEvent.findMany({ where: { employeeId: employee.id, date, source: { $ne: "MANUAL" } }, orderBy: { at: "asc" } });
    const day = await this.db.attendanceDay.findFirst({ where: { employeeId: employee.id, date } });
    return {
      date,
      employeeLinked: true,
      nextAction: events.length && events[events.length - 1]!.type === "IN" ? "OUT" : "IN",
      day: day ? dayDto(date, day, null) : null,
      events: events.map((e: AttendanceEventRow) => ({ id: e.id, type: e.type, at: e.at.toISOString(), source: e.source, withinGeofence: e.withinGeofence, distanceM: e.distanceM })),
      centre: { id: centre.id, name: centre.name, geofence: centre.latitude !== null && centre.longitude !== null, radiusM: centre.geofenceRadiusM, workStart: centre.workStart, workEnd: centre.workEnd },
    };
  }

  // -------------------------------------------------------------------- reading

  private currentMonth = () => istDateKey(new Date()).slice(0, 7);

  /** One employee's month, with implied weekly offs and absences filled in. */
  private async monthFor(employeeId: string, month: string): Promise<AttendanceMonthDto> {
    const employee = await this.db.employee.findByIdOrThrow(employeeId);
    const centre = await this.centreOfEmployee(employeeId);
    const policy = policyOf(centre);
    const { from, to } = monthRange(month);
    const rows = await this.db.attendanceDay.findMany({ where: { employeeId, date: { $gte: from, $lte: to } } });
    const byDate = new Map(rows.map((r) => [r.date, r]));
    const today = istDateKey(new Date());
    const joined = istDateKey(employee.dateOfJoining);

    const days = datesBetween(from, to).map((date): AttendanceDayDto => {
      const row = byDate.get(date);
      if (row) return dayDto(date, row, null);
      if (date < joined || date > today) return dayDto(date, null, null);
      if (policy.weeklyOffs.includes(weekdayOf(date))) return dayDto(date, null, "WEEKLY_OFF", false);
      if (date === today) return dayDto(date, null, null);
      return dayDto(date, null, "ABSENT", false);
    });
    const summary: AttendanceSummaryDto = { present: 0, halfDay: 0, absent: 0, weeklyOff: 0, holiday: 0, leave: 0, late: 0, workedMinutes: 0 };
    for (const d of days) {
      if (d.status === "PRESENT") summary.present++;
      else if (d.status === "HALF_DAY") summary.halfDay++;
      else if (d.status === "ABSENT") summary.absent++;
      else if (d.status === "WEEKLY_OFF") summary.weeklyOff++;
      else if (d.status === "HOLIDAY") summary.holiday++;
      else if (d.status === "LEAVE") summary.leave++;
      if (d.late) summary.late++;
      summary.workedMinutes += d.workedMinutes;
    }
    return { month, employee: { id: employee.id, employeeCode: employee.employeeCode, name: `${employee.firstName} ${employee.lastName}` }, days, summary };
  }

  async myMonth(auth: AuthContext, month = this.currentMonth()) {
    if (!auth.employeeId) throw AppError.conflict("NO_EMPLOYEE_PROFILE", "Your login is not linked to an employee record.");
    return this.monthFor(auth.employeeId, month);
  }

  /** Someone else's month: needs attendance:read over that employee (404 otherwise). */
  async employeeMonth(auth: AuthContext, employeeId: string, month = this.currentMonth()) {
    const employee = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee) throw AppError.notFound("Employee");
    this.access.assertVisible(auth, "attendance:read", await this.employees.contextFor(employeeId), "Employee");
    return this.monthFor(employeeId, month);
  }

  /** Everyone the caller may see, for one date. */
  async team(auth: AuthContext, q: TeamQuery): Promise<TeamAttendanceDto> {
    const date = q.date ?? istDateKey(new Date());
    const today = istDateKey(new Date());
    if (date > today) throw AppError.badRequest("DATE_IN_FUTURE", "Attendance for a future date does not exist yet.");

    const and: Record<string, unknown>[] = [
      { organizationId: auth.organizationId, deletedAt: null, status: { $in: ["ACTIVE", "ON_NOTICE"] }, dateOfJoining: { $lte: istInstant(date, "23:59") } },
      await this.employees.visibility(auth, "attendance:read"),
    ];
    if (q.centreId) and.push({ id: { $in: await this.db.employment.distinct("employeeId", { effectiveTo: null, centreId: q.centreId }) } });
    if (q.search) {
      const term = q.search.trim();
      and.push({ $or: [{ firstName: { $regex: term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }, { lastName: { $regex: term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }, { employeeCode: { $regex: term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }] });
    }
    const people = await this.db.employee.findMany({ where: { $and: and }, orderBy: [{ employeeCode: "asc" }], take: TEAM_LIMIT });
    const ids = people.map((p) => p.id);
    const [employments, days] = await Promise.all([
      ids.length ? this.db.employment.findMany({ where: { employeeId: { $in: ids }, effectiveTo: null } }) : [],
      ids.length ? this.db.attendanceDay.findMany({ where: { employeeId: { $in: ids }, date } }) : [],
    ]);
    const centreIds = [...new Set(employments.map((e) => e.centreId))];
    const [centres, depts, posts] = await Promise.all([
      centreIds.length ? this.db.centre.findMany({ where: { id: { $in: centreIds } } }) : [],
      employments.length ? this.db.department.findMany({ where: { id: { $in: [...new Set(employments.map((e) => e.departmentId))] } } }) : [],
      employments.length ? this.db.designation.findMany({ where: { id: { $in: [...new Set(employments.map((e) => e.designationId))] } } }) : [],
    ]);
    const centreById = new Map(centres.map((c) => [c.id, c]));
    const deptById = new Map(depts.map((d) => [d.id, d]));
    const postById = new Map(posts.map((p) => [p.id, p]));
    const employmentOf = new Map(employments.map((e) => [e.employeeId, e]));
    const dayOf = new Map(days.map((d) => [d.employeeId, d]));

    const rows: TeamAttendanceRowDto[] = people.map((p) => {
      const emp = employmentOf.get(p.id);
      const centre = emp ? centreById.get(emp.centreId) : undefined;
      const row = dayOf.get(p.id);
      let status: RosterStatus;
      if (row) status = row.status;
      else if (centre && policyOf(centre).weeklyOffs.includes(weekdayOf(date))) status = "WEEKLY_OFF";
      else status = date === today ? "NOT_MARKED" : "ABSENT";
      return {
        employee: {
          id: p.id,
          employeeCode: p.employeeCode,
          name: `${p.firstName} ${p.lastName}`,
          designation: emp ? (postById.get(emp.designationId)?.name ?? null) : null,
          department: emp ? (deptById.get(emp.departmentId)?.name ?? null) : null,
          centre: centre?.name ?? null,
        },
        status,
        firstIn: iso(row?.firstIn ?? null),
        lastOut: iso(row?.lastOut ?? null),
        workedMinutes: row?.workedMinutes ?? 0,
        open: row?.open ?? false,
        late: row?.late ?? false,
        lateMinutes: row?.lateMinutes ?? 0,
        source: row?.source ?? null,
        manualReason: row?.manualReason ?? null,
      };
    });

    const summary = { total: rows.length, present: 0, halfDay: 0, absent: 0, weeklyOff: 0, holiday: 0, leave: 0, notMarked: 0, late: 0 };
    for (const r of rows) {
      if (r.status === "PRESENT") summary.present++;
      else if (r.status === "HALF_DAY") summary.halfDay++;
      else if (r.status === "ABSENT") summary.absent++;
      else if (r.status === "WEEKLY_OFF") summary.weeklyOff++;
      else if (r.status === "HOLIDAY") summary.holiday++;
      else if (r.status === "LEAVE") summary.leave++;
      else summary.notMarked++;
      if (r.late) summary.late++;
    }
    const filtered = q.status ? rows.filter((r) => r.status === q.status) : rows;
    const start = (q.page - 1) * q.pageSize;
    return { date, items: filtered.slice(start, start + q.pageSize), total: filtered.length, page: q.page, pageSize: q.pageSize, summary };
  }

  // ------------------------------------------------------------ manual corrections

  private async loadTarget(auth: AuthContext, employeeId: string, date: string, tx?: Tx) {
    const employee = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!employee) throw AppError.notFound("Employee");
    this.access.assertVisible(auth, "attendance:manage", await this.employees.contextFor(employeeId, tx), "Employee");
    if (date > istDateKey(new Date())) throw AppError.badRequest("DATE_IN_FUTURE", "You cannot mark attendance for a future date.");
    if (date < istDateKey(employee.dateOfJoining)) throw AppError.badRequest("BEFORE_JOINING", "That date is before the employee joined.");
    const centre = await this.centreOfEmployee(employeeId, tx);
    if (!centre) throw AppError.conflict("NO_CURRENT_EMPLOYMENT", "This employee has no current centre.");
    return { employee, centre };
  }

  /** Sets a day by hand (for a forgotten punch, a site visit, a correction). Punches stay as recorded. */
  async setManual(auth: AuthContext, employeeId: string, date: string, input: ManualDayInput, meta: RequestMeta) {
    await this.db.transaction(async (tx) => {
      const { centre } = await this.loadTarget(auth, employeeId, date, tx);
      const policy = policyOf(centre);
      const before = await this.db.attendanceDay.findFirst({ where: { employeeId, date }, tx });
      const present = input.status === "PRESENT" || input.status === "HALF_DAY";
      if (!present && (input.inTime || input.outTime)) throw AppError.badRequest("TIMES_NOT_ALLOWED", "In and out times only apply to a present or half day.");

      const firstIn = input.inTime ? istInstant(date, input.inTime) : null;
      const lastOut = input.outTime ? istInstant(date, input.outTime) : null;
      let workedMinutes = 0;
      if (firstIn && lastOut) workedMinutes = Math.round((lastOut.getTime() - firstIn.getTime()) / 60_000);
      else if (input.status === "PRESENT") workedMinutes = policy.fullDayMinutes;
      else if (input.status === "HALF_DAY") workedMinutes = policy.halfDayMinutes;

      // Record the times as manual punches so the history shows who entered them.
      for (const [type, at] of [["IN", firstIn], ["OUT", lastOut]] as const) {
        if (!at) continue;
        await this.db.attendanceEvent.create({
          data: { organizationId: auth.organizationId, employeeId, centreId: centre.id, date, type, at, source: "MANUAL", createdById: auth.userId, note: input.reason },
          tx,
        });
      }
      const lateMs = firstIn ? firstIn.getTime() - (istInstant(date, policy.workStart).getTime() + policy.graceMinutes * 60_000) : 0;
      const data = {
        centreId: centre.id,
        status: input.status,
        firstIn,
        lastOut,
        workedMinutes,
        open: false,
        late: lateMs > 0,
        lateMinutes: lateMs > 0 ? Math.ceil(lateMs / 60_000) : 0,
        source: "MANUAL",
        manualReason: input.reason,
        manualById: auth.userId,
      };
      const after = before
        ? await this.db.attendanceDay.update({ where: { id: before.id }, data, tx })
        : await this.db.attendanceDay.create({ data: { organizationId: auth.organizationId, employeeId, date, ...data }, tx });
      await this.audit.record(
        {
          action: "attendance.manual_set",
          entityType: "AttendanceDay",
          entityId: after.id,
          actor: auth,
          changes: { employeeId, date, reason: input.reason, ...diff(before ? { status: before.status, source: before.source, firstIn: before.firstIn, lastOut: before.lastOut } : null, { status: after.status, source: after.source, firstIn: after.firstIn, lastOut: after.lastOut }) },
          meta,
        },
        tx,
      );
    });
    return this.dayFor(employeeId, date);
  }

  /** Drops a manual entry and goes back to what the punches say (or to no record if there are none). */
  async clearManual(auth: AuthContext, employeeId: string, date: string, meta: RequestMeta) {
    await this.db.transaction(async (tx) => {
      const { centre } = await this.loadTarget(auth, employeeId, date, tx);
      const day = await this.db.attendanceDay.findFirst({ where: { employeeId, date }, tx });
      if (!day || day.source !== "MANUAL") throw AppError.conflict("NOT_MANUAL", "That day was not set by hand.");
      const events = await this.db.attendanceEvent.count({ where: { employeeId, date, source: { $ne: "MANUAL" } }, tx });
      if (events === 0) await this.db.attendanceDay.delete({ where: { id: day.id }, tx });
      else {
        await this.db.attendanceDay.update({ where: { id: day.id }, data: { source: "AUTO", manualReason: null, manualById: null }, tx });
        await this.refreshDay(employeeId, centre, date, auth.organizationId, tx);
      }
      await this.audit.record({ action: "attendance.manual_cleared", entityType: "AttendanceDay", entityId: day.id, actor: auth, changes: { employeeId, date, was: day.status }, meta }, tx);
    });
    return this.dayFor(employeeId, date);
  }

  private async dayFor(employeeId: string, date: string) {
    const month = await this.monthFor(employeeId, date.slice(0, 7));
    return month.days.find((d) => d.date === date)!;
  }
}
