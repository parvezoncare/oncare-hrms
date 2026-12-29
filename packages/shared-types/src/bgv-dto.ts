export type BgvItemStatus = "PENDING" | "VERIFIED" | "REJECTED" | "WAIVED";

export interface BgvItemDto {
  checkType: string;
  label: string;
  optional: boolean;
  needsAttachment: boolean;
  value: string | null;
  fileName: string | null;
  notApplicable: boolean;
  status: BgvItemStatus;
  mismatch: boolean;
  mismatchNote: string | null;
  hrRemarks: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  submittedAt: string | null;
  can: { submit: boolean; verify: boolean };
}

export interface BgvRecordDto {
  employeeId: string;
  consent: boolean;
  consentOn: string | null;
  items: BgvItemDto[];
  progress: { total: number; verified: number; pending: number; rejected: number; waived: number; notApplicable: number };
  overallStatus: "NOT_STARTED" | "WAITING_FOR_HR" | "NEEDS_CORRECTION" | "FULLY_VERIFIED";
  can: { submit: boolean; verify: boolean };
}

export interface BgvStatusRowDto {
  employeeId: string;
  employeeCode: string;
  name: string;
  consent: boolean;
  total: number;
  verified: number;
  rejected: number;
  overallStatus: "NOT_STARTED" | "WAITING_FOR_HR" | "NEEDS_CORRECTION" | "FULLY_VERIFIED";
}
