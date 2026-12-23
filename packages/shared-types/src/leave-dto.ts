export interface LeaveTypeDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  paid: boolean;
  unlimited: boolean;
  daysPerYear: number;
  accrual: "YEARLY" | "MONTHLY";
  carryForwardMax: number;
  allowHalfDay: boolean;
  maxConsecutiveDays: number | null;
  gender: "MALE" | "FEMALE" | null;
  /** REGULAR has a yearly quota, COMP_OFF is credited from approved claims, WFH never uses a balance. */
  kind: "REGULAR" | "COMP_OFF" | "WFH";
  /** Weekly offs and holidays inside the dates count as leave days. */
  countHolidays: boolean;
  encashable: boolean;
  maxEncashDays: number;
  isActive: boolean;
}

export type RequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export interface LeaveBalanceDto {
  leaveType: { id: string; code: string; name: string; paid: boolean; unlimited: boolean; allowHalfDay: boolean; kind: "REGULAR" | "COMP_OFF" | "WFH"; encashable: boolean; maxEncashDays: number };
  /** Leave year, named by the calendar year it starts in. */
  year: number;
  /** Everything credited this year (accruals, grants, carry-forward, positive adjustments). */
  credited: number;
  used: number;
  /** Days in requests still waiting for a decision. */
  pending: number;
  /** null for leave with no limit (loss of pay). */
  balance: number | null;
  /** What can still be requested: balance minus pending. null for leave with no limit. */
  available: number | null;
}

export interface LeaveBalancesDto {
  employee: { id: string; employeeCode: string; name: string };
  year: number;
  yearFrom: string;
  yearTo: string;
  items: LeaveBalanceDto[];
}

export interface LeaveRequestDto {
  id: string;
  /** LEAVE is time off, COMP_OFF a claim for working on a day off, ENCASHMENT balance days turned into pay. */
  kind: "LEAVE" | "COMP_OFF" | "ENCASHMENT";
  employee: { id: string; employeeCode: string; name: string; centre: string | null };
  leaveType: { id: string; code: string; name: string; kind: "REGULAR" | "COMP_OFF" | "WFH" };
  fromDate: string;
  toDate: string;
  halfDay: "FIRST" | "SECOND" | null;
  days: number;
  reason: string;
  status: RequestStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  /** What the viewer may do with it right now. */
  can: { cancel: boolean; decide: boolean };
}

export interface RegularizationDto {
  id: string;
  employee: { id: string; employeeCode: string; name: string; centre: string | null };
  date: string;
  requestedStatus: "PRESENT" | "HALF_DAY";
  inTime: string | null;
  outTime: string | null;
  reason: string;
  status: RequestStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  can: { cancel: boolean; decide: boolean };
}

/** One row of the approvals inbox, whichever kind of request it is. */
export interface ApprovalItemDto {
  type: "LEAVE" | "COMP_OFF" | "ENCASHMENT" | "REGULARIZATION";
  id: string;
  employee: { id: string; employeeCode: string; name: string; centre: string | null };
  title: string;
  detail: string;
  reason: string;
  status: RequestStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  can: { cancel: boolean; decide: boolean };
}
