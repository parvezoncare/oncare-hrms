export type AttendanceDayStatus = "PRESENT" | "HALF_DAY" | "ABSENT" | "WEEKLY_OFF" | "HOLIDAY" | "LEAVE";
/** What a roster shows for someone who has not punched yet today. */
export type RosterStatus = AttendanceDayStatus | "NOT_MARKED";

export interface AttendanceDayDto {
  date: string;
  /** null for days that have not happened yet or are before the employee joined. */
  status: AttendanceDayStatus | null;
  /** False when the status is implied (a weekly off, or an absence with no punches at all). */
  recorded: boolean;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  open: boolean;
  late: boolean;
  lateMinutes: number;
  source: "AUTO" | "MANUAL" | null;
  manualReason: string | null;
}

export interface AttendanceSummaryDto {
  present: number;
  halfDay: number;
  absent: number;
  weeklyOff: number;
  holiday: number;
  leave: number;
  late: number;
  workedMinutes: number;
}

export interface AttendanceMonthDto {
  month: string;
  employee: { id: string; employeeCode: string; name: string };
  days: AttendanceDayDto[];
  summary: AttendanceSummaryDto;
}

export interface PunchEventDto {
  id: string;
  type: "IN" | "OUT";
  at: string;
  source: "WEB" | "MOBILE" | "MANUAL";
  withinGeofence: boolean | null;
  distanceM: number | null;
}

export interface AttendanceTodayDto {
  date: string;
  /** False when the login is not linked to an employee record, so there is nothing to punch for. */
  employeeLinked: boolean;
  nextAction: "IN" | "OUT";
  day: AttendanceDayDto | null;
  events: PunchEventDto[];
  centre: {
    id: string;
    name: string;
    geofence: boolean;
    radiusM: number;
    workStart: string;
    workEnd: string;
  } | null;
}

export interface TeamAttendanceRowDto {
  employee: { id: string; employeeCode: string; name: string; designation: string | null; department: string | null; centre: string | null };
  status: RosterStatus;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  open: boolean;
  late: boolean;
  lateMinutes: number;
  source: "AUTO" | "MANUAL" | null;
  manualReason: string | null;
}

export interface TeamAttendanceDto {
  date: string;
  items: TeamAttendanceRowDto[];
  total: number;
  page: number;
  pageSize: number;
  summary: { total: number; present: number; halfDay: number; absent: number; weeklyOff: number; holiday: number; leave: number; notMarked: number; late: number };
}
