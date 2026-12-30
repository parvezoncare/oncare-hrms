import type { UserDto } from "./dto";

export interface EmploymentDto {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  employmentType: string;
  changeReason: string | null;
  centre: { id: string; name: string; code: string };
  department: { id: string; name: string; code: string };
  designation: { id: string; name: string; code: string };
  reportingManager: { id: string; employeeCode: string; name: string } | null;
}

export interface EmployeeListItemDto {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  status: string;
  mobile: string | null;
  workEmail: string | null;
  dateOfJoining: string | null;
  hasLogin: boolean;
  hasPhoto: boolean;
  /** Profile details still missing (gender, date of birth, mobile, joining date). Empty when complete. */
  missingProfile: string[];
  employment: EmploymentDto | null;
}

export interface EmployeeSensitiveDto {
  revealed: boolean;
  has: { pan: boolean; aadhaar: boolean; uan: boolean; esiNumber: boolean; bank: boolean };
  pan: string | null;
  aadhaar: string | null;
  bankAccountNumber: string | null;
  uan: string | null;
  esiNumber: string | null;
  bankName: string | null;
  bankAccountHolder: string | null;
  bankIfsc: string | null;
}

export interface EmployeeDto {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  gender: string | null;
  dateOfBirth: string | null;
  maritalStatus: string | null;
  bloodGroup: string | null;
  nationality: string;
  mobile: string | null;
  alternateMobile: string | null;
  workEmail: string | null;
  personalEmail: string | null;
  currentAddress: string | null;
  permanentAddress: string | null;
  emergencyContactName: string | null;
  emergencyContactRelation: string | null;
  emergencyContactPhone: string | null;
  status: string;
  dateOfJoining: string | null;
  probationEndDate: string | null;
  /** Ongoing until HR confirms them; Extended once the end date was pushed later; null with no probation set. */
  probationStatus: "ONGOING" | "EXTENDED" | "COMPLETED" | null;
  confirmationDate: string | null;
  hasLogin: boolean;
  hasPhoto: boolean;
  /** Decides this person's leave besides the people their role scope covers. Null means the reporting manager. */
  leaveApprover: { id: string; employeeCode: string; name: string } | null;
  createdAt: string;
  missingForPayroll: string[];
  /** Profile details still missing (gender, date of birth, mobile, joining date). Empty when complete. */
  missingProfile: string[];
  /** Values of the organization's custom fields, by field key. */
  customFields: Record<string, string | number | boolean | null>;
  sensitive: EmployeeSensitiveDto;
  employment: EmploymentDto | null;
  permissions: { update: boolean; archive: boolean; transfer: boolean; revealSensitive: boolean };
}

export interface CreatedUserDto {
  user: UserDto;
  temporaryPassword: string;
  invite: { requested: boolean; delivered: boolean; reason?: string };
}

export interface ImportRowDto {
  /** 1-based line number in the file (the header is line 1). */
  line: number;
  employeeCode: string | null;
  name: string;
  /** Add a new person, complete an existing one (same employee code), or leave the row out on purpose. */
  action: "CREATE" | "UPDATE" | "SKIP";
  status: "VALID" | "ERROR" | "IMPORTED" | "UPDATED" | "UNCHANGED" | "SKIPPED";
  errors: { column: string; message: string }[];
  /** Things ignored or changed on the way in (a skipped manager, for example). The row still saved. */
  warnings: string[];
  employeeId?: string;
}
export interface ImportResultDto {
  dryRun: boolean;
  total: number;
  valid: number;
  imported: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
  unknownColumns: string[];
  rows: ImportRowDto[];
}
export interface ImportTemplateDto {
  filename: string;
  csv: string;
  notes: string[];
}

export interface OrgChartItemDto {
  id: string;
  employeeCode: string;
  name: string;
  designation: string | null;
  department: string | null;
  centre: string | null;
  managerId: string | null;
  hasPhoto: boolean;
}
export interface OrgChartDto {
  /** True when more people exist than the chart returns. */
  truncated: boolean;
  items: OrgChartItemDto[];
}
