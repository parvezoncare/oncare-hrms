export type AttendanceDayStatus = "PRESENT" | "HALF_DAY" | "ABSENT" | "WEEKLY_OFF" | "HOLIDAY" | "LEAVE";
/** What a roster shows for someone who has not punched yet today. */
export type RosterStatus = AttendanceDayStatus | "NOT_MARKED";

export interface AttendanceDayDto {
  date: string;
  /** Name of the holiday (or, later, the kind of leave) behind an implied status. */
  label: string | null;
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
  /** Where the first punch-in of the day was made. Only on a person's own month, and only when a position was sent. */
  inPlace?: PunchPlaceDto | null;
  /** Where the last punch-out of the day was made. Same rules as `inPlace`. */
  outPlace?: PunchPlaceDto | null;
}

/** Where a punch was made. */
export interface PunchPlaceDto {
  /** A readable name: what the phone looked up, else the centre's name when the punch was inside its geofence. */
  label: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Metres from the centre, when the centre has a position. */
  distanceM: number | null;
  withinGeofence: boolean | null;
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
  hasSelfie: boolean;
  /** The readable place the phone reported for this punch, if any. */
  placeName: string | null;
}

export interface AttendanceTodayDto {
  date: string;
  /** False when the login is not linked to an employee record, so there is nothing to punch for. */
  employeeLinked: boolean;
  nextAction: "IN" | "OUT";
  day: AttendanceDayDto | null;
  events: PunchEventDto[];
  /** When the punch button opens again: a punch locks it for two hours. Null when it is open now. */
  lockedUntil: string | null;
  centre: {
    id: string;
    name: string;
    geofence: boolean;
    radiusM: number;
    workStart: string;
    workEnd: string;
    requireSelfie: boolean;
  } | null;
}

export interface TeamAttendanceRowDto {
  /** Where the first punch-in and the last punch-out of the day were made, when a position was sent. */
  inPlace?: PunchPlaceDto | null;
  outPlace?: PunchPlaceDto | null;
  employee: { id: string; employeeCode: string; name: string; designation: string | null; department: string | null; centre: string | null };
  status: RosterStatus;
  /** Holiday or leave behind the status. */
  label: string | null;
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

export interface AttendanceEventDto extends PunchEventDto {
  note: string | null;
}

export interface HolidayDto {
  id: string;
  date: string;
  name: string;
  type: "PUBLIC" | "OPTIONAL";
  /** Empty means every centre. */
  centreIds: string[];
}

export interface ShiftDto {
  id: string;
  code: string;
  name: string;
  centreId: string | null;
  centreName: string | null;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  fullDayMinutes: number;
  halfDayMinutes: number;
  isActive: boolean;
}

export interface RosterDto {
  centre: { id: string; name: string; weeklyOffs: number[] };
  dates: string[];
  shifts: { id: string; code: string; name: string; startTime: string; endTime: string }[];
  items: {
    employee: { id: string; employeeCode: string; name: string; shiftId: string | null };
    /** `value` is a shift id, "OFF" for a day off, or "DEFAULT" for no plan. */
    days: { date: string; value: string }[];
  }[];
}
