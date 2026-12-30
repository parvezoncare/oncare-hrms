import type { ApprovalProgressDto } from "./leave-dto";

export interface ProbationItemDto {
  employee: { id: string; employeeCode: string; name: string; designation: string | null; department: string | null; centre: string | null; hasPhoto: boolean };
  dateOfJoining: string | null;
  probationEndDate: string;
  probationStatus: "ONGOING" | "EXTENDED" | "COMPLETED" | null;
  /** Days until probation ends; negative when it is already over and not yet confirmed. */
  daysLeft: number;
}

export type SeparationType = "RESIGNATION" | "TERMINATION" | "ABSCONDING";
export type SeparationStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "COMPLETED";

export interface SeparationDto {
  id: string;
  employee: { id: string; employeeCode: string; name: string; centre: string | null; designation: string | null; hasPhoto: boolean };
  type: SeparationType;
  reason: string;
  noticeDate: string;
  lastWorkingDate: string;
  /** Days from today to the last working day; negative once it has passed. */
  daysLeft: number;
  status: SeparationStatus;
  requestedBy: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  completedAt: string | null;
  approval: ApprovalProgressDto;
  checklist: { key: string; label: string; done: boolean; doneAt: string | null; note: string | null }[];
  settlementNote: string | null;
  can: { cancel: boolean; decide: boolean; manage: boolean };
}

/** What to look at before closing an exit: open leave balance, requests still waiting, and people who still report to them. */
export interface SeparationSummaryDto {
  separation: SeparationDto;
  leaveBalances: { leaveType: string; balance: number; encashable: boolean }[];
  pendingRequests: number;
  activeReports: number;
}

export interface LetterTemplateDto {
  key: string;
  name: string;
  body: string;
  isCustom: boolean;
  /** Names that can be written in double braces, for example {{employee_name}}. */
  placeholders: string[];
}
export interface LetterDto {
  key: string;
  title: string;
  /** The letter's paragraphs, with the employee's details filled in. */
  paragraphs: string[];
  issuedOn: string;
  employee: { id: string; name: string; employeeCode: string };
}