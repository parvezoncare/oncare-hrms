/**
 * Attendance rules as pure functions: no database, no clock, no framework. The API feeds them
 * stored punches and a centre's policy and stores the result, so the same rules can be tested
 * exhaustively and reused by clients (for example to preview a day).
 */

export const IST_OFFSET_MINUTES = 330;

/** Calendar date (YYYY-MM-DD) of an instant in India Standard Time. */
export function istDateKey(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
}

/** The instant for a wall-clock time ("HH:MM") on an IST calendar date. */
export function istInstant(date: string, time: string): Date {
  const [h, m] = time.split(":").map(Number);
  return new Date(Date.parse(`${date}T00:00:00Z`) + ((h ?? 0) * 60 + (m ?? 0) - IST_OFFSET_MINUTES) * 60_000);
}

/** Minutes since midnight IST for an instant. */
export function istMinutesOfDay(at: Date): number {
  const shifted = new Date(at.getTime() + IST_OFFSET_MINUTES * 60_000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

/** Weekday of an IST calendar date: 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Great-circle distance in metres between two coordinates (haversine). */
export function distanceMetres(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const R = 6_371_008.8;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface AttendancePolicy {
  /** "HH:MM" (IST). */
  workStart: string;
  workEnd: string;
  /** Minutes after workStart that still count as on time. */
  graceMinutes: number;
  /** Worked minutes for a full day, and the minimum for a half day. */
  fullDayMinutes: number;
  halfDayMinutes: number;
  /** Weekdays that are weekly offs (0 = Sunday). */
  weeklyOffs: number[];
}

export const DEFAULT_POLICY: AttendancePolicy = {
  workStart: "09:00",
  workEnd: "18:00",
  graceMinutes: 15,
  fullDayMinutes: 480,
  halfDayMinutes: 240,
  weeklyOffs: [0],
};

export interface Punch {
  type: "IN" | "OUT";
  at: Date;
}

export type DayStatus = "PRESENT" | "HALF_DAY" | "ABSENT" | "WEEKLY_OFF" | "HOLIDAY" | "LEAVE";

export interface DerivedDay {
  status: "PRESENT" | "HALF_DAY" | "ABSENT";
  firstIn: Date | null;
  lastOut: Date | null;
  /** Sum of closed IN to OUT intervals, in whole minutes. */
  workedMinutes: number;
  /** An IN with no OUT yet (the person is still at work, or forgot to punch out). */
  open: boolean;
  late: boolean;
  lateMinutes: number;
}

/**
 * Works a day out from its punches. Punches are paired in time order: each IN is closed by the
 * next OUT; a repeated IN or a stray OUT is ignored. While someone is still punched in the day
 * counts as PRESENT (`open`), because the final hours are not known yet. A closed day is PRESENT
 * from `fullDayMinutes`, HALF_DAY from `halfDayMinutes`, and ABSENT below that (HR can correct it
 * by hand, which is what the manual entry is for).
 */
export function deriveDay(punches: Punch[], policy: AttendancePolicy, date: string): DerivedDay {
  const sorted = [...punches].sort((a, b) => a.at.getTime() - b.at.getTime());
  let openSince: Date | null = null;
  let worked = 0;
  let firstIn: Date | null = null;
  let lastOut: Date | null = null;
  for (const p of sorted) {
    if (p.type === "IN") {
      if (!openSince) openSince = p.at;
      firstIn ??= p.at;
    } else if (openSince) {
      worked += Math.max(0, p.at.getTime() - openSince.getTime());
      lastOut = p.at;
      openSince = null;
    }
  }
  const workedMinutes = Math.floor(worked / 60_000);
  const open = openSince !== null;
  const dueBy = istInstant(date, policy.workStart).getTime() + policy.graceMinutes * 60_000;
  const lateMs = firstIn ? firstIn.getTime() - dueBy : 0;
  let status: DerivedDay["status"];
  if (!firstIn) status = "ABSENT";
  else if (open) status = "PRESENT";
  else if (workedMinutes >= policy.fullDayMinutes) status = "PRESENT";
  else if (workedMinutes >= policy.halfDayMinutes) status = "HALF_DAY";
  else status = "ABSENT";
  return { status, firstIn, lastOut, workedMinutes, open, late: lateMs > 0, lateMinutes: lateMs > 0 ? Math.ceil(lateMs / 60_000) : 0 };
}

/** Every date from `from` to `to` inclusive (YYYY-MM-DD), at most `limit` days. */
export function datesBetween(from: string, to: string, limit = 400): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`) && out.length < limit; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** First and last date of a month given as YYYY-MM. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/**
 * Oncare's attendance cycle for loss of pay: the 26th of the previous month to the 25th of this
 * one, so an absence in the last few days of a month is caught by next month's payroll instead of
 * being missed. Salary itself still covers the calendar month (`monthRange`); only the window used
 * to count absences and unpaid leave is shifted.
 */
export function attendanceCycleRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  return { from: `${py}-${String(pm).padStart(2, "0")}-26`, to: `${month}-25` };
}
