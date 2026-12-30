import { Inject, Injectable } from "@nestjs/common";
import type { AttendanceDayRow, AttendanceEventRow, CentreRow, EmployeeRow, Tx } from "@peopleos/database";
import {
  DEFAULT_POLICY,
  attendanceCycleRange,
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
  PunchPlaceDto,
  RosterStatus,
  TeamAttendanceDto,
  TeamAttendanceRowDto,
} from "@peopleos/shared-types";
import type { ManualDayInput, PunchInput, TeamQuery } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { ENV, type Env } from "../config/env";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { HolidaysService } from "../holidays/holidays.service";
import { ShiftsService } from "../shifts/shifts.service";
import { DB, type Db } from "../infra/infra.module";
import { StorageService } from "../storage/storage.service";

/** A position less precise than this cannot prove the person is inside the geofence. */
const MAX_ACCURACY_M = 200;
const TEAM_LIMIT = 5000;
/** A punch-in older than this is treated as a forgotten punch-out, so the next punch starts a new day. */
const OPEN_SHIFT_HOURS = 18;
const MAX_SELFIE_BYTES = 300_000;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const policyOf = (c: Pick<CentreRow, "workStart" | "workEnd" | "graceMinutes" | "fullDayMinutes" | "halfDayMinutes" | "weeklyOffs"> | null | undefined): AttendancePolicy =>
  c
    ? {
        // A centre record made before attendance existed lacks these fields; each falls back to the standard policy.
        workStart: c.workStart ?? DEFAULT_POLICY.workStart,
        workEnd: c.workEnd ?? DEFAULT_POLICY.workEnd,
        graceMinutes: c.graceMinutes ?? DEFAULT_POLICY.graceMinutes,
        fullDayMinutes: c.fullDayMinutes ?? DEFAULT_POLICY.fullDayMinutes,
        halfDayMinutes: c.halfDayMinutes ?? DEFAULT_POLICY.halfDayMinutes,
        weeklyOffs: c.weeklyOffs ?? DEFAULT_POLICY.weeklyOffs,
      }
    : DEFAULT_POLICY;

/** True when the centre has a position to check punches against. A missing field counts as "no position", like null. */
const hasCentrePoint = (c: Pick<CentreRow, "latitude" | "longitude">): boolean => typeof c.latitude === "number" && typeof c.longitude === "number";

function dayDto(date: string, row: AttendanceDayRow | null | undefined, implied: AttendanceDayDto["status"], recorded = !!row, label: string | null = null): AttendanceDayDto {
  return {
    date,
    label,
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
    private readonly storage: StorageService,
    private readonly holidays: HolidaysService,
    private readonly shifts: ShiftsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** After a punch, the next one has to wait this long: the button stays off until then. */
  private get lockMs() {
    return this.env.PUNCH_LOCK_SECONDS * 1000;
  }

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
    const employee = await this.db.employee.findByIdOrThrow(employeeId, tx);
    const resolver = await this.shifts.resolver([employee], new Map([[employeeId, centre]]), date, date, tx);
    const d = deriveDay(events, resolver.policyFor(employeeId, date), date);
    const data = { status: d.status, firstIn: d.firstIn, lastOut: d.lastOut, workedMinutes: d.workedMinutes, open: d.open, late: d.late, lateMinutes: d.lateMinutes, centreId: centre.id, source: "AUTO" };
    if (existing) return this.db.attendanceDay.update({ where: { id: existing.id }, data, tx });
    return this.db.attendanceDay.create({ data: { organizationId, employeeId, date, ...data }, tx });
  }

  // ------------------------------------------------------------------- punching

  async punch(auth: AuthContext, input: PunchInput) {
    const { employee, centre } = await this.self(auth);
    const now = new Date();

    const last = await this.db.attendanceEvent.findFirst({ where: { employeeId: employee.id, source: { $ne: "MANUAL" } }, orderBy: [{ at: "desc" }, { id: "desc" }] });
    if (last && now.getTime() - last.at.getTime() < this.lockMs) {
      const wait = this.env.PUNCH_LOCK_SECONDS;
      const text = wait >= 120 ? `${Math.ceil(wait / 60)} minutes` : `${wait} seconds`;
      throw AppError.conflict("TOO_SOON", `You punched a moment ago. Wait ${text} between punches (it opens again at ${new Date(last.at.getTime() + this.lockMs).toISOString()}).`);
    }
    // An open punch-in closes with this punch, even after midnight (night shifts); the OUT belongs to the day of the IN.
    const closing = !!last && last.type === "IN" && now.getTime() - last.at.getTime() < OPEN_SHIFT_HOURS * 3_600_000;
    const type = closing ? "OUT" : "IN";
    const date = closing ? last!.date : istDateKey(now);
    // ---- geofence: when the centre has coordinates, the punch must prove it is there.
    let distanceM: number | null = null;
    let within: boolean | null = null;
    const hasPosition = typeof input.latitude === "number" && typeof input.longitude === "number";
    if (hasCentrePoint(centre)) {
      if (!hasPosition) throw new AppError("LOCATION_REQUIRED", "Allow location access so we can check you are at the centre.", 422);
      if ((input.accuracy ?? 0) > MAX_ACCURACY_M) {
        throw new AppError("LOCATION_INACCURATE", `Your location is not precise enough (about ${Math.round(input.accuracy!)} m). Move to an open area or turn on GPS and try again.`, 422, { accuracyM: Math.round(input.accuracy!) });
      }
      distanceM = Math.round(distanceMetres({ latitude: input.latitude!, longitude: input.longitude! }, { latitude: centre.latitude as number, longitude: centre.longitude as number }));
      within = distanceM <= centre.geofenceRadiusM;
      if (!within) {
        throw new AppError("OUTSIDE_GEOFENCE", `You are about ${distanceM} m from ${centre.name}. You can punch within ${centre.geofenceRadiusM} m.`, 422, {
          distanceM,
          radiusM: centre.geofenceRadiusM,
          centre: centre.name,
        });
      }
    }

    // ---- selfie: required at some centres, accepted everywhere. Stored privately, never in the database.
    let selfieKey: string | null = null;
    if (input.selfie) {
      const bytes = Buffer.from(input.selfie.slice("data:image/jpeg;base64,".length), "base64");
      if (bytes.length < 1000 || bytes.length > MAX_SELFIE_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
        throw new AppError("SELFIE_INVALID", "That selfie could not be read. Take it again.", 422);
      }
      selfieKey = await this.storage.put("selfies", "jpg", bytes);
    } else if (centre.requireSelfie) {
      throw new AppError("SELFIE_REQUIRED", `${centre.name} needs a selfie with each punch. Allow the camera and try again.`, 422);
    }

    try {
    await this.db.transaction(async (tx) => {
      await this.db.attendanceEvent.create({
        data: {
          organizationId: auth.organizationId,
          employeeId: employee.id,
          centreId: centre.id,
          date,
          selfieKey,
          type,
          at: now,
          source: input.source,
          latitude: hasPosition ? input.latitude : null,
          longitude: hasPosition ? input.longitude : null,
          accuracyM: input.accuracy ?? null,
          distanceM,
          withinGeofence: within,
          placeName: hasPosition ? (input.place ?? null) : null,
        },
        tx,
      });
      await this.refreshDay(employee.id, centre, date, auth.organizationId, tx);
    });
    } catch (e) {
      if (selfieKey) await this.storage.remove(selfieKey).catch(() => undefined);
      throw e;
    }
    return this.today(auth);
  }

  /** Punches of one person for one date (their own, or anyone the caller may read), with whether each has a selfie. */
  async eventsFor(auth: AuthContext, employeeId: string, date: string) {
    await this.assertCanSee(auth, employeeId);
    const events = await this.db.attendanceEvent.findMany({ where: { employeeId, date }, orderBy: { at: "asc" } });
    return { date, items: events.map((e) => ({ id: e.id, type: e.type, at: e.at.toISOString(), source: e.source, withinGeofence: e.withinGeofence, distanceM: e.distanceM, hasSelfie: !!e.selfieKey, placeName: e.placeName ?? null, note: e.note })) };
  }

  /** The selfie bytes of one punch, for the person themselves or someone with attendance:read over them. */
  async selfie(auth: AuthContext, eventId: string): Promise<Buffer> {
    const event = await this.db.attendanceEvent.findFirst({ where: { id: eventId, organizationId: auth.organizationId } });
    if (!event || !event.selfieKey) throw AppError.notFound("Selfie");
    await this.assertCanSee(auth, event.employeeId);
    return this.storage.get(event.selfieKey);
  }

  private async assertCanSee(auth: AuthContext, employeeId: string) {
    if (auth.employeeId === employeeId) return;
    const employee = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee) throw AppError.notFound("Employee");
    this.access.assertVisible(auth, "attendance:read", await this.employees.contextFor(employeeId), "Employee");
  }

  async today(auth: AuthContext): Promise<AttendanceTodayDto> {
    let date = istDateKey(new Date());
    if (!auth.employeeId) return { date, employeeLinked: false, nextAction: "IN", day: null, events: [], lockedUntil: null, centre: null };
    const { employee, centre } = await this.self(auth);
    // Someone still punched in from before midnight (a night shift) is shown on the day they came in.
    const last = await this.db.attendanceEvent.findFirst({ where: { employeeId: employee.id, source: { $ne: "MANUAL" } }, orderBy: [{ at: "desc" }, { id: "desc" }] });
    if (last && last.type === "IN" && Date.now() - last.at.getTime() < OPEN_SHIFT_HOURS * 3_600_000) date = last.date;
    const events = await this.db.attendanceEvent.findMany({ where: { employeeId: employee.id, date, source: { $ne: "MANUAL" } }, orderBy: { at: "asc" } });
    const day = await this.db.attendanceDay.findFirst({ where: { employeeId: employee.id, date } });
    return {
      date,
      employeeLinked: true,
      nextAction: events.length && events[events.length - 1]!.type === "IN" ? "OUT" : "IN",
      day: day ? dayDto(date, day, null) : null,
      events: events.map((e: AttendanceEventRow) => ({ id: e.id, type: e.type, at: e.at.toISOString(), source: e.source, withinGeofence: e.withinGeofence, distanceM: e.distanceM, hasSelfie: !!e.selfieKey, placeName: e.placeName ?? null })),
      lockedUntil: last && last.at.getTime() + this.lockMs > Date.now() ? new Date(last.at.getTime() + this.lockMs).toISOString() : null,
      centre: { id: centre.id, name: centre.name, geofence: hasCentrePoint(centre), radiusM: centre.geofenceRadiusM ?? 100, workStart: centre.workStart ?? "09:00", workEnd: centre.workEnd ?? "18:00", requireSelfie: centre.requireSelfie ?? false },
    };
  }

  // -------------------------------------------------------------------- reading

  private currentMonth = () => istDateKey(new Date()).slice(0, 7);

  /** The day-by-day status for one employee over an explicit date range, with implied weekly offs and absences filled in. */
  private async daysFor(employeeId: string, from: string, to: string): Promise<{ employee: EmployeeRow; days: AttendanceDayDto[] }> {
    const employee = await this.db.employee.findByIdOrThrow(employeeId);
    const centre = await this.centreOfEmployee(employeeId);
    const resolver = await this.shifts.resolver([employee], new Map(centre ? [[employeeId, centre]] : []), from, to);
    const rows = await this.db.attendanceDay.findMany({ where: { employeeId, date: { $gte: from, $lte: to } } });
    const byDate = new Map(rows.map((r) => [r.date, r]));
    const today = istDateKey(new Date());
    // A joining date HR has not entered yet means no lower limit.
    const joined = employee.dateOfJoining ? istDateKey(employee.dateOfJoining) : "1970-01-01";
    const calendar = await this.holidays.calendar(employee.organizationId, from, to);
    // Approved leave shows as LEAVE on days the person did not punch.
    const leaves = await this.db.leaveRequest.findMany({ where: { employeeId, status: "APPROVED", kind: { $nin: ["COMP_OFF", "ENCASHMENT"] }, fromDate: { $lte: to }, toDate: { $gte: from } } });
    const leaveTypes = new Map((leaves.length ? await this.db.leaveType.findMany({ where: { id: { $in: [...new Set(leaves.map((l) => l.leaveTypeId))] } } }) : []).map((t) => [t.id, t]));
    const leaveOn = (date: string) => {
      const l = leaves.find((x) => x.fromDate <= date && date <= x.toDate);
      if (!l) return null;
      const t = leaveTypes.get(l.leaveTypeId);
      return { label: `${t?.name ?? "Leave"}${l.halfDay ? " (half day)" : ""}`, workFromHome: t?.kind === "WFH" };
    };

    const days = datesBetween(from, to).map((date): AttendanceDayDto => {
      const row = byDate.get(date);
      if (row) return dayDto(date, row, null);
      const onLeave = date >= joined ? leaveOn(date) : null;
      // Work from home is approved remote work: it counts as present.
      if (onLeave) return dayDto(date, null, onLeave.workFromHome ? "PRESENT" : "LEAVE", false, onLeave.label);
      if (date < joined || date > today) return dayDto(date, null, null);
      const holiday = centre ? calendar.nameOn(date, centre.id) : null;
      if (holiday) return dayDto(date, null, "HOLIDAY", false, holiday);
      if (resolver.isWeeklyOff(employeeId, date)) return dayDto(date, null, "WEEKLY_OFF", false);
      if (date === today) return dayDto(date, null, null);
      return dayDto(date, null, "ABSENT", false);
    });
    return { employee, days };
  }

  /** One employee's calendar month, with a summary. Used for the attendance screens, not for payroll (see `lossOfPay`). */
  private async monthFor(employeeId: string, month: string): Promise<AttendanceMonthDto> {
    const { from, to } = monthRange(month);
    const { employee, days } = await this.daysFor(employeeId, from, to);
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

  /**
   * Days payroll does not pay for: absences, half days and unpaid leave. Counted over Oncare's
   * attendance cycle (the 26th of the previous month to the 25th of this one), not the calendar
   * month that salary covers, so a late absence is caught by next month's payroll instead of being
   * missed. Clipped to `until` when given (the last working day of someone who left).
   */
  async lossOfPay(employeeId: string, month: string, until?: string): Promise<{ absent: number; halfDays: number; unpaidLeave: number }> {
    const { from, to } = attendanceCycleRange(month);
    const { days: allDays } = await this.daysFor(employeeId, from, to);
    const days = until ? allDays.filter((d) => d.date <= until) : allDays;
    let unpaidLeave = 0;
    const onLeave = days.filter((d) => d.status === "LEAVE");
    if (onLeave.length > 0) {
      const leaves = await this.db.leaveRequest.findMany({ where: { employeeId, status: "APPROVED", kind: "LEAVE", fromDate: { $lte: to }, toDate: { $gte: from } } });
      const types = new Map((leaves.length ? await this.db.leaveType.findMany({ where: { id: { $in: [...new Set(leaves.map((l) => l.leaveTypeId))] } } }) : []).map((t) => [t.id, t]));
      for (const d of onLeave) {
        const l = leaves.find((x) => x.fromDate <= d.date && d.date <= x.toDate);
        if (l && types.get(l.leaveTypeId)?.paid === false) unpaidLeave += l.halfDay ? 0.5 : 1;
      }
    }
    return { absent: days.filter((d) => d.status === "ABSENT").length, halfDays: days.filter((d) => d.status === "HALF_DAY").length, unpaidLeave };
  }  async myMonth(auth: AuthContext, month = this.currentMonth()) {
    if (!auth.employeeId) throw AppError.conflict("NO_EMPLOYEE_PROFILE", "Your login is not linked to an employee record.");
    const m = await this.monthFor(auth.employeeId, month);
    return this.withPlaces(m, auth.employeeId);
  }

  /**
   * Adds, to each day of a person's own month, where the first punch-in and the last punch-out were made.
   * The place is the name the phone looked up, else the centre's name when the punch was inside its geofence.
   */
  private async withPlaces(m: AttendanceMonthDto, employeeId: string): Promise<AttendanceMonthDto> {
    const { from, to } = monthRange(m.month);
    const [events, centre] = await Promise.all([
      this.db.attendanceEvent.findMany({ where: { employeeId, date: { $gte: from, $lte: to } }, orderBy: [{ at: "asc" }, { id: "asc" }] }),
      this.centreOfEmployee(employeeId),
    ]);
    const place = (e: AttendanceEventRow | undefined): PunchPlaceDto | null => {
      if (!e || typeof e.latitude !== "number" || typeof e.longitude !== "number") return null;
      return { label: e.placeName ?? (e.withinGeofence && centre ? centre.name : null), latitude: e.latitude, longitude: e.longitude, distanceM: e.distanceM, withinGeofence: e.withinGeofence };
    };
    const byDate = new Map<string, AttendanceEventRow[]>();
    for (const e of events) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
    return {
      ...m,
      days: m.days.map((d) => {
        const list = byDate.get(d.date) ?? [];
        return { ...d, inPlace: place(list.find((e) => e.type === "IN")), outPlace: place([...list].reverse().find((e) => e.type === "OUT")) };
      }),
    };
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
    // A future date is allowed: it shows who is already on leave, on a holiday or on a weekly off.

    const and: Record<string, unknown>[] = [
      { organizationId: auth.organizationId, deletedAt: null, status: { $in: ["ACTIVE", "ON_NOTICE"] }, $or: [{ dateOfJoining: null }, { dateOfJoining: { $lte: istInstant(date, "23:59") } }] },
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
    const calendar = await this.holidays.calendar(auth.organizationId, date, date);
    const resolver = await this.shifts.resolver(people, new Map(people.flatMap((p) => { const c = centreById.get(employmentOf.get(p.id)?.centreId ?? ""); return c ? [[p.id, c] as const] : []; })), date, date);
    const leaves = ids.length ? await this.db.leaveRequest.findMany({ where: { employeeId: { $in: ids }, status: "APPROVED", kind: { $nin: ["COMP_OFF", "ENCASHMENT"] }, fromDate: { $lte: date }, toDate: { $gte: date } } }) : [];
    const leaveOf = new Map(leaves.map((l) => [l.employeeId, l]));
    const leaveTypeOf = new Map((leaves.length ? await this.db.leaveType.findMany({ where: { id: { $in: [...new Set(leaves.map((l) => l.leaveTypeId))] } } }) : []).map((t) => [t.id, t]));

    const rows: TeamAttendanceRowDto[] = people.map((p) => {
      const emp = employmentOf.get(p.id);
      const centre = emp ? centreById.get(emp.centreId) : undefined;
      const row = dayOf.get(p.id);
      let status: RosterStatus;
      let label: string | null = null;
      const leave = leaveOf.get(p.id);
      if (row) status = row.status;
      else if (leave) {
        const t = leaveTypeOf.get(leave.leaveTypeId);
        // Work from home is approved remote work: it counts as present.
        status = t?.kind === "WFH" ? "PRESENT" : "LEAVE";
        label = `${t?.name ?? "Leave"}${leave.halfDay ? " (half day)" : ""}`;
      } else if (centre && calendar.isHoliday(date, centre.id)) {
        status = "HOLIDAY";
        label = calendar.nameOn(date, centre.id);
      } else if (resolver.isWeeklyOff(p.id, date)) status = "WEEKLY_OFF";
      else status = date >= today ? "NOT_MARKED" : "ABSENT";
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
        label,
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
    const pageRows = filtered.slice(start, start + q.pageSize);
    // Where each person punched in and out: only for the rows being shown.
    const shownIds = pageRows.map((r) => r.employee.id);
    const events = shownIds.length ? await this.db.attendanceEvent.findMany({ where: { employeeId: { $in: shownIds }, date }, orderBy: { at: "asc" } }) : [];
    const eventsOf = new Map<string, AttendanceEventRow[]>();
    for (const e of events) eventsOf.set(e.employeeId, [...(eventsOf.get(e.employeeId) ?? []), e]);
    const centreNameOf = new Map(people.map((p) => [p.id, centreById.get(employmentOf.get(p.id)?.centreId ?? "")?.name ?? null]));
    const placeOf = (employeeId: string, e: AttendanceEventRow | undefined): PunchPlaceDto | null => {
      if (!e || typeof e.latitude !== "number" || typeof e.longitude !== "number") return null;
      return { label: e.placeName ?? (e.withinGeofence ? (centreNameOf.get(employeeId) ?? null) : null), latitude: e.latitude, longitude: e.longitude, distanceM: e.distanceM, withinGeofence: e.withinGeofence };
    };
    const items = pageRows.map((r) => {
      const list = eventsOf.get(r.employee.id) ?? [];
      return { ...r, inPlace: placeOf(r.employee.id, list.find((e) => e.type === "IN")), outPlace: placeOf(r.employee.id, [...list].reverse().find((e) => e.type === "OUT")) };
    });
    return { date, items, total: filtered.length, page: q.page, pageSize: q.pageSize, summary };
  }

  // ------------------------------------------------------------ manual corrections

  private async loadTarget(auth: AuthContext, employeeId: string, date: string, tx?: Tx, permission: "attendance:manage" | "attendance:approve" = "attendance:manage") {
    const employee = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!employee) throw AppError.notFound("Employee");
    this.access.assertVisible(auth, permission, await this.employees.contextFor(employeeId, tx), "Employee");
    if (date > istDateKey(new Date())) throw AppError.badRequest("DATE_IN_FUTURE", "You cannot mark attendance for a future date.");
    if (date < (employee.dateOfJoining ? istDateKey(employee.dateOfJoining) : "1970-01-01")) throw AppError.badRequest("BEFORE_JOINING", "That date is before the employee joined.");
    const centre = await this.centreOfEmployee(employeeId, tx);
    if (!centre) throw AppError.conflict("NO_CURRENT_EMPLOYMENT", "This employee has no current centre.");
    return { employee, centre };
  }

  /** Sets a day by hand (for a forgotten punch, a site visit, a correction). Punches stay as recorded. */
  async setManual(auth: AuthContext, employeeId: string, date: string, input: ManualDayInput, meta: RequestMeta) {
    await this.db.transaction((tx) => this.manualWithin(tx, auth, employeeId, date, input, meta, "attendance:manage"));
    return this.dayFor(employeeId, date);
  }

  /**
   * Writes a manual day inside the caller's transaction. Used by HR directly and, with
   * `attendance:approve`, when a manager approves an employee's correction request.
   */
  async manualWithin(tx: Tx, auth: AuthContext, employeeId: string, date: string, input: ManualDayInput, meta: RequestMeta, permission: "attendance:manage" | "attendance:approve") {
    {
      const { employee, centre } = await this.loadTarget(auth, employeeId, date, tx, permission);
      const policy = (await this.shifts.resolver([employee], new Map([[employeeId, centre]]), date, date, tx)).policyFor(employeeId, date);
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
    }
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
