/**
 * Row types: the shape of every document the API reads. Nullable fields are always stored as
 * `null` (never missing), so `row.field === null` is a reliable check.
 * Enum value lists live in @peopleos/shared-types; the unions here are kept identical by a test.
 */
export type UserStatus = "ACTIVE" | "DISABLED" | "LOCKED";
export type ClientType = "WEB" | "MOBILE";
export type ScopeType = "ORGANIZATION" | "LEGAL_ENTITY" | "CENTRE" | "TEAM" | "SELF";
export type LoginFailureReason = "UNKNOWN_USER" | "BAD_PASSWORD" | "ACCOUNT_LOCKED" | "ACCOUNT_DISABLED" | "BAD_MFA_CODE";
export type EmployeeStatus = "PRE_JOINING" | "ACTIVE" | "ON_NOTICE" | "EXITED" | "ARCHIVED";
export type EmploymentType = "FULL_TIME" | "CONTRACT" | "INTERN" | "CONSULTANT";
export type ApprovalKind = "LEAVE" | "COMP_OFF" | "ENCASHMENT" | "REGULARIZATION" | "SEPARATION" | "EXPENSE";
export interface ExpenseCategoryRow {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  maxPerClaimPaise: number | null;
  requiresReceipt: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
export interface ExpenseClaimRow {
  id: string;
  organizationId: string;
  employeeId: string;
  centreId: string;
  categoryId: string;
  expenseDate: string;
  amountPaise: number;
  description: string;
  receiptKey: string | null;
  receiptMime: string | null;
  receiptName: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "PAID";
  decidedById: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  steps: ApprovalStepRow[];
  step: number;
  trail: ApprovalTrailRow[];
  paidAt: Date | null;
  paidById: string | null;
  paymentReference: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export type SeparationType = "RESIGNATION" | "TERMINATION" | "ABSCONDING";
export interface SeparationChecklistRow {
  key: string;
  label: string;
  done: boolean;
  doneAt: Date | null;
  doneById: string | null;
  note: string | null;
}
export interface SeparationRow {
  id: string;
  organizationId: string;
  employeeId: string;
  centreId: string;
  type: SeparationType;
  reason: string;
  noticeDate: string;
  lastWorkingDate: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "COMPLETED";
  requestedById: string;
  decidedById: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  steps: ApprovalStepRow[];
  step: number;
  trail: ApprovalTrailRow[];
  checklist: SeparationChecklistRow[];
  completedAt: Date | null;
  completedById: string | null;
  settlementNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface LetterTemplateRow {
  id: string;
  organizationId: string;
  key: string;
  body: string;
  createdAt: Date;
  updatedAt: Date;
}
export type ApproverType = "MANAGER" | "SKIP_LEVEL" | "ROLE";
export interface ApprovalStepRow {
  approver: ApproverType;
  roleKey: string | null;
}
export interface ApprovalTrailRow {
  userId: string;
  name: string;
  step: number;
  decision: "APPROVE" | "REJECT";
  note: string | null;
  at: Date;
}
export interface ApprovalPolicyRow {
  id: string;
  organizationId: string;
  kind: ApprovalKind;
  steps: (ApprovalStepRow & { minDays: number })[];
  createdAt: Date;
  updatedAt: Date;
}
export interface NotificationRow {
  id: string;
  organizationId: string;
  userId: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
}
export type LeaveTypeKind = "REGULAR" | "COMP_OFF" | "WFH";
export type LeaveRequestKind = "LEAVE" | "COMP_OFF" | "ENCASHMENT";
export type Gender = "MALE" | "FEMALE" | "OTHER";
export type MaritalStatus = "SINGLE" | "MARRIED" | "DIVORCED" | "WIDOWED";
export type CentreType = "HEAD_OFFICE" | "HOSPITAL" | "OTHER";

interface Stamped {
  id: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrganizationRow extends Stamped {
  name: string;
  legalName: string | null;
  timezone: string;
  /** Month (1-12) in which the financial year starts. India: 4 (April). */
  fiscalYearStartMonth: number;
  brandColor: string;
  /** Employee code settings: prefix + zero-padded counter, e.g. ONC001. */
  employeeCodePrefix: string;
  employeeCodePadding: number;
  /** Counter handed to the next employee; incremented atomically when one is created. */
  employeeCodeNext: number;
}

export interface LegalEntityRow extends Stamped {
  organizationId: string;
  code: string;
  name: string;
  legalName: string;
  pan: string | null;
  tan: string | null;
  gstin: string | null;
  cin: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  isActive: boolean;
  deletedAt: Date | null;
}

export interface CentreRow extends Stamped {
  organizationId: string;
  legalEntityId: string;
  code: string;
  name: string;
  type: CentreType;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  timezone: string;
  /** Where the centre is. With coordinates set, punches must be made within `geofenceRadiusM` metres of it. */
  latitude: number | null;
  longitude: number | null;
  geofenceRadiusM: number;
  /** Attendance policy for people working here (times are IST, "HH:MM"). */
  workStart: string;
  workEnd: string;
  graceMinutes: number;
  fullDayMinutes: number;
  halfDayMinutes: number;
  /** Weekly off days, 0 = Sunday. */
  weeklyOffs: number[];
  /** Punches here must include a selfie. */
  requireSelfie: boolean;
  isActive: boolean;
  deletedAt: Date | null;
}

export interface DepartmentRow extends Stamped {
  organizationId: string;
  centreId: string;
  parentId: string | null;
  code: string;
  name: string;
  isActive: boolean;
  deletedAt: Date | null;
}

export interface DesignationRow extends Stamped {
  organizationId: string;
  departmentId: string;
  /** Denormalised from the department (a department never changes centre) so scope filters need no join. */
  centreId: string;
  code: string;
  name: string;
  /** Seniority ordering within the department (0 = most junior). */
  level: number;
  isActive: boolean;
  deletedAt: Date | null;
}

export interface UserRow extends Stamped {
  organizationId: string;
  /** Always stored lower-case. */
  email: string;
  displayName: string;
  /** argon2id PHC string. Never returned by any API. */
  passwordHash: string;
  mustChangePassword: boolean;
  passwordChangedAt: Date | null;
  status: UserStatus;
  employeeId: string | null;
  mfaEnabled: boolean;
  /** AES-256-GCM envelope. Present once enrolment starts. */
  mfaSecretEnc: string | null;
  /** Last accepted TOTP time-step, to stop a code being replayed within its window. */
  mfaLastStep: number | null;
  failedLoginCount: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  deletedAt: Date | null;
}

export interface RoleRow extends Stamped {
  organizationId: string;
  key: string;
  name: string;
  description: string | null;
  /** System roles are seeded from the shared catalog; their key cannot change or be deleted. */
  isSystem: boolean;
  /** Permission codes (see the catalog in @peopleos/shared-types). */
  permissions: string[];
  /** System roles only: permissions the catalog already offered when last synced, so a later sync adds only new ones and never undoes an administrator's removal. */
  seededPermissions?: string[];
}

/** Grants a role to a user within a scope. */
export interface UserRoleAssignmentRow {
  id: string;
  userId: string;
  roleId: string;
  scopeType: ScopeType;
  /** Derived from scopeType + identifiers; gives a null-safe uniqueness key. */
  scopeKey: string;
  legalEntityId: string | null;
  centreId: string | null;
  createdById: string | null;
  createdAt: Date;
}

export interface SessionRow {
  id: string;
  userId: string;
  clientType: ClientType;
  /** SHA-256 of the current refresh secret. */
  refreshHash: string;
  /** Previous secret, kept briefly so a concurrent refresh is not mistaken for theft. */
  previousRefreshHash: string | null;
  rotatedAt: Date | null;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  /** Absolute lifetime. Sliding refresh never extends past this. */
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
}

export interface LoginHistoryRow {
  id: string;
  userId: string | null;
  emailAttempted: string;
  success: boolean;
  failureReason: LoginFailureReason | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

/** Single-use token behind "set your password" / "forgot password" emails (only its SHA-256 is stored). */
export interface PasswordResetTokenRow {
  id: string;
  userId: string;
  tokenHash: string;
  purpose: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export interface EmployeeRow extends Stamped {
  organizationId: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  /** Null until HR completes the profile of a person imported from the old system. */
  gender: Gender | null;
  dateOfBirth: Date | null;
  maritalStatus: MaritalStatus | null;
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
  status: EmployeeStatus;
  /** Default shift, when the person works a shift other than the centre's standard hours. */
  shiftId: string | null;
  /** Values of the organization's custom fields, by field key. */
  customFields: Record<string, string | number | boolean | null>;
  dateOfJoining: Date | null;
  /** Profile photo kept in StorageService; null when there is none. */
  photoKey: string | null;
  photoMime: string | null;
  /** Who decides this person's leave in addition to their role scope. Null means the reporting manager. */
  leaveApproverId: string | null;
  probationEndDate: Date | null;
  probationExtended?: boolean;
  confirmationDate: Date | null;
  panEnc: string | null;
  panLast4: string | null;
  panHash: string | null;
  aadhaarEnc: string | null;
  aadhaarLast4: string | null;
  aadhaarHash: string | null;
  uan: string | null;
  esiNumber: string | null;
  bankName: string | null;
  bankAccountHolder: string | null;
  bankAccountEnc: string | null;
  bankAccountLast4: string | null;
  bankIfsc: string | null;
  deletedAt: Date | null;
}

/**
 * One row per period of employment terms. The row with effectiveTo = null is current; a unique
 * partial index guarantees one current row per employee. Transfers close the current row and
 * open a new one.
 */
export interface EmploymentRow {
  id: string;
  employeeId: string;
  legalEntityId: string;
  centreId: string;
  departmentId: string;
  designationId: string;
  reportingManagerId: string | null;
  employmentType: EmploymentType;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  changeReason: string | null;
  createdAt: Date;
}

/** Append-only: the application can insert but never update or delete (see schemas.ts). */
export interface AuditLogRow {
  id: string;
  organizationId: string | null;
  actorUserId: string | null;
  actorEmail: string | null;
  /** Dotted verb, e.g. `centre.create`, `auth.login_failed`. */
  action: string;
  entityType: string;
  entityId: string | null;
  /** Field-level change set. Sensitive values are redacted before being written. */
  changes: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  createdAt: Date;
}

export type PunchType = "IN" | "OUT";
export type PunchSource = "WEB" | "MOBILE" | "MANUAL";
export type AttendanceStatus = "PRESENT" | "HALF_DAY" | "ABSENT" | "WEEKLY_OFF" | "HOLIDAY" | "LEAVE";

/** One punch. Append-only: a wrong punch is corrected with a manual entry, never edited or deleted. */
export interface AttendanceEventRow {
  id: string;
  organizationId: string;
  employeeId: string;
  centreId: string;
  /** IST calendar date of `at` (YYYY-MM-DD). */
  date: string;
  type: PunchType;
  at: Date;
  source: PunchSource;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  /** Distance from the centre in metres, when both positions are known. */
  distanceM: number | null;
  withinGeofence: boolean | null;
  /** A readable name for the spot, looked up on the phone ("MG Road, Bengaluru"). Informational only. */
  placeName: string | null;
  /** Storage key of the selfie taken at the punch (centres that require one). */
  selfieKey: string | null;
  /** Who entered a manual punch. */
  createdById: string | null;
  note: string | null;
  createdAt: Date;
}

/** The result for one employee and date, derived from punches or entered by hand. One row per employee per date. */
export interface AttendanceDayRow {
  id: string;
  organizationId: string;
  employeeId: string;
  centreId: string;
  date: string;
  status: AttendanceStatus;
  firstIn: Date | null;
  lastOut: Date | null;
  workedMinutes: number;
  open: boolean;
  late: boolean;
  lateMinutes: number;
  /** AUTO from punches, MANUAL when HR set it. A manual day is not overwritten by later punches. */
  source: "AUTO" | "MANUAL";
  manualReason: string | null;
  manualById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type HolidayType = "PUBLIC" | "OPTIONAL";

/** A day off for the whole company or for chosen centres (an empty `centreIds` means every centre). */
export interface CompanyPolicyRow {
  id: string;
  organizationId: string;
  title: string;
  category: string | null;
  version: string | null;
  effectiveDate: string | null;
  mandatory: boolean;
  published: boolean;
  summary: string | null;
  content: string;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** One employee's acceptance of one version of a policy. */
export interface PolicyAcknowledgementRow {
  id: string;
  organizationId: string;
  policyId: string;
  policyVersion: string | null;
  employeeId: string;
  acknowledgedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface HolidayRow {
  id: string;
  organizationId: string;
  /** YYYY-MM-DD */
  date: string;
  name: string;
  type: HolidayType;
  centreIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

export type LeaveRequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type LeaveAccrual = "YEARLY" | "MONTHLY";
export type LedgerKind = "GRANT" | "ACCRUAL" | "CARRY" | "USED" | "REVERSAL" | "ADJUST";

export interface LeaveTypeRow {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  description: string | null;
  /** Paid leave does not reduce pay; unpaid (loss of pay) will in payroll. */
  paid: boolean;
  /** No balance limit: used for loss of pay. */
  unlimited: boolean;
  daysPerYear: number;
  accrual: LeaveAccrual;
  /** Most days that roll over from one leave year into the next. */
  carryForwardMax: number;
  allowHalfDay: boolean;
  maxConsecutiveDays: number | null;
  /** Only for this gender (for example maternity leave). */
  gender: "MALE" | "FEMALE" | null;
  /** REGULAR leave has a yearly quota. COMP_OFF is credited from approved claims. WFH needs approval but never uses a balance. */
  kind: LeaveTypeKind;
  /** Weekly offs and holidays inside the dates count as leave days. */
  countHolidays: boolean;
  encashable: boolean;
  /** Most days a person can encash in one leave year. */
  maxEncashDays: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Every change to a leave balance, as a row. The balance is the sum of the days. */
export interface LeaveLedgerRow {
  id: string;
  organizationId: string;
  employeeId: string;
  leaveTypeId: string;
  /** Leave year, named by the calendar year it starts in. */
  year: number;
  kind: LedgerKind;
  /** Positive adds to the balance, negative uses it. */
  days: number;
  /** Makes accruals idempotent: "2025-04" for a month, "YEAR" for an upfront grant, "CARRY". */
  period: string | null;
  requestId: string | null;
  note: string | null;
  createdById: string | null;
  createdAt: Date;
}

export interface LeaveRequestRow {
  id: string;
  organizationId: string;
  employeeId: string;
  centreId: string;
  leaveTypeId: string;
  /** LEAVE is time off. COMP_OFF is a claim for working on a day off. ENCASHMENT turns balance days into pay. */
  kind: LeaveRequestKind;
  fromDate: string;
  toDate: string;
  halfDay: "FIRST" | "SECOND" | null;
  /** Working days counted (weekly offs and holidays excluded). */
  days: number;
  reason: string;
  status: LeaveRequestStatus;
  decidedById: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  /** The approvers this request has to pass, in order, and the one it is waiting for. */
  steps: ApprovalStepRow[];
  step: number;
  trail: ApprovalTrailRow[];
  /** The payroll month that paid this encashment, once finalized. */
  payrollMonth: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** An employee's request to correct one attendance day, decided by a manager or HR. */
export interface RegularizationRow {
  id: string;
  organizationId: string;
  employeeId: string;
  centreId: string;
  date: string;
  requestedStatus: "PRESENT" | "HALF_DAY";
  inTime: string | null;
  outTime: string | null;
  reason: string;
  status: LeaveRequestStatus;
  decidedById: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  steps: ApprovalStepRow[];
  step: number;
  trail: ApprovalTrailRow[];
  createdAt: Date;
  updatedAt: Date;
}

/** A named working pattern. `endTime` earlier than `startTime` means it runs past midnight. */
export interface ShiftRow {
  id: string;
  organizationId: string;
  /** Limited to one centre, or null for every centre. */
  centreId: string | null;
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  fullDayMinutes: number;
  halfDayMinutes: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** One person's plan for one date: a shift, or `shiftId` null for a day off. Without an entry the default shift (or the centre's hours) applies. */
export interface RosterEntryRow {
  id: string;
  organizationId: string;
  employeeId: string;
  date: string;
  shiftId: string | null;
  note: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type DocumentStatus = "PENDING" | "VERIFIED" | "REJECTED";

/** One employee's consent for background verification. */
export interface BgvRecordRow {
  id: string;
  organizationId: string;
  employeeId: string;
  consent: boolean;
  consentOn: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type BgvItemStatus = "PENDING" | "VERIFIED" | "REJECTED" | "WAIVED";

/** One check (PAN, Aadhaar, a reference, ...) for one employee. */
export interface BgvItemRow {
  id: string;
  organizationId: string;
  employeeId: string;
  checkType: string;
  value: string | null;
  fileKey: string | null;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  notApplicable: boolean;
  status: BgvItemStatus;
  mismatch: boolean;
  mismatchNote: string | null;
  hrRemarks: string | null;
  verifiedById: string | null;
  verifiedAt: Date | null;
  submittedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface JoiningDocumentRow {
  key: string;
  fileKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reason: string | null;
  uploadedAt: Date;
  decidedById: string | null;
  decidedAt: Date | null;
}
/** A new joiner's form: filled in by them through a private link, then checked by HR. */
export interface JoiningFormRow {
  id: string;
  organizationId: string;
  tokenHash: string;
  name: string;
  email: string;
  mobile: string | null;
  centreId: string;
  departmentId: string;
  designationId: string;
  employmentType: EmploymentType;
  reportingManagerId: string | null;
  dateOfJoining: string;
  status: "SENT" | "SUBMITTED" | "CHANGES_REQUESTED" | "CONVERTED" | "CANCELLED";
  details: Record<string, string>;
  sensitiveEnc: string | null;
  documents: JoiningDocumentRow[];
  sendBackNote: string | null;
  submittedAt: Date | null;
  expiresAt: Date;
  employeeId: string | null;
  convertedAt: Date | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface DocumentTypeRow {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  /** Every employee should have one (shown as missing until uploaded). */
  required: boolean;
  /** Documents of this type carry an expiry date (a registration, a licence). */
  hasExpiry: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** A file kept for an employee. The bytes live in file storage; only the key is stored here. */
export interface EmployeeDocumentRow {
  id: string;
  organizationId: string;
  employeeId: string;
  documentTypeId: string;
  title: string | null;
  fileKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  expiryDate: string | null;
  status: DocumentStatus;
  verifiedById: string | null;
  verifiedAt: Date | null;
  rejectionReason: string | null;
  uploadedById: string;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CustomFieldType = "TEXT" | "NUMBER" | "DATE" | "SELECT" | "CHECKBOX";

/** An extra field HR adds to the employee record (blood donor, union membership, council registration number). */
export interface CustomFieldRow {
  id: string;
  organizationId: string;
  /** Stable identifier used to store values. Never changes. */
  key: string;
  label: string;
  type: CustomFieldType;
  options: string[];
  required: boolean;
  /** Only people who may see identity numbers can see the value. */
  sensitive: boolean;
  section: string;
  helpText: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface SalaryStructureRow {
  id: string;
  organizationId: string;
  employeeId: string;
  effectiveFrom: string;
  basicPaise: number;
  hraPaise: number;
  otherPaise: number;
  pfApplicable: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
  /** Paid in full regardless of attendance, for example a promoter or founder. */
  payWithoutAttendance: boolean;
  note: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface PayLineRow {
  code: string;
  label: string;
  paise: number;
}
export interface EarningLineRow {
  code: string;
  label: string;
  fullPaise: number;
  earnedPaise: number;
}
export interface PayrollRunRow {
  id: string;
  organizationId: string;
  month: string;
  status: "DRAFT" | "FINALIZED";
  calculatedAt: Date | null;
  finalizedAt: Date | null;
  finalizedById: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface PayslipRow {
  id: string;
  organizationId: string;
  runId: string;
  employeeId: string;
  centreId: string | null;
  month: string;
  monthDays: number;
  paidDays: number;
  lopDays: number;
  lopAuto: number;
  lopOverride: number | null;
  earnings: EarningLineRow[];
  earnedGrossPaise: number;
  additions: PayLineRow[];
  deductions: PayLineRow[];
  employer: PayLineRow[];
  grossPaise: number;
  totalDeductionsPaise: number;
  netPaise: number;
  adjustments: { kind: "ADD" | "DEDUCT"; label: string; paise: number }[];
  expenseClaimIds: string[];
  encashmentRequestIds: string[];
  warnings: string[];
  /** True when the employee joined after the 25th of this month, so the payout is held for next month's payroll. */
  holdAuto: boolean;
  holdOverride: boolean | null;
  /** Set once the held payout is actually released (with a later month's payroll). */
  releasedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface PerformanceCycleRow {
  id: string;
  organizationId: string;
  name: string;
  startDate: string;
  endDate: string;
  status: "DRAFT" | "ACTIVE" | "CLOSED";
  resultsReleased: boolean;
  launchedAt: Date | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface PerformanceReviewRow {
  id: string;
  organizationId: string;
  cycleId: string;
  employeeId: string;
  managerEmployeeId: string | null;
  status: "SELF_PENDING" | "MANAGER_PENDING" | "COMPLETED";
  selfComment: string | null;
  selfSubmittedAt: Date | null;
  managerComment: string | null;
  managerRating: number | null;
  managerSubmittedAt: Date | null;
  managerSubmittedById: string | null;
  finalRating: number | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface PerformanceGoalRow {
  id: string;
  organizationId: string;
  reviewId: string;
  employeeId: string;
  title: string;
  description: string | null;
  weight: number;
  progress: number;
  selfRating: number | null;
  selfComment: string | null;
  managerRating: number | null;
  managerComment: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export type ApplicationStage = "APPLIED" | "SCREENING" | "INTERVIEW" | "OFFER" | "HIRED" | "REJECTED" | "WITHDRAWN";
export interface JobOpeningRow {
  id: string;
  organizationId: string;
  title: string;
  centreId: string | null;
  departmentId: string | null;
  designationId: string | null;
  employmentType: EmploymentType;
  openings: number;
  description: string | null;
  requirements: string | null;
  hiringManagerId: string | null;
  status: "OPEN" | "ON_HOLD" | "CLOSED" | "PENDING_APPROVAL" | "REJECTED";
  /** Yearly pay range for the post, in paise. Set by HR only. */
  ctcMinPaise?: number | null;
  ctcMaxPaise?: number | null;
  /** Set when a manager asked for the hire: the user who asked, and the two approvals it needs. */
  requestedById?: string | null;
  requestType?: string | null;
  neededBy?: string | null;
  justification?: string | null;
  experience?: string | null;
  hrApprovedById?: string | null;
  hrApprovedAt?: Date | null;
  finalApprovedById?: string | null;
  finalApprovedAt?: Date | null;
  decisionNote?: string | null;
  closedAt: Date | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface JobApplicationRow {
  id: string;
  organizationId: string;
  jobId: string;
  firstName: string;
  lastName: string;
  email: string;
  mobile: string | null;
  source: "REFERRAL" | "JOB_PORTAL" | "WEBSITE" | "WALK_IN" | "CAMPUS" | "AGENCY" | "OTHER";
  currentCompany: string | null;
  experienceYears: number | null;
  currentCtcPaise: number | null;
  expectedCtcPaise: number | null;
  resumeKey: string | null;
  resumeMime: string | null;
  resumeName: string | null;
  stage: ApplicationStage;
  stageHistory: { stage: ApplicationStage; at: Date; byName: string; note: string | null }[];
  rejectionReason: string | null;
  offerCtcPaise: number | null;
  offerJoiningDate: string | null;
  offerExtendedAt: Date | null;
  offerResponse: "PENDING" | "ACCEPTED" | null;
  hiredEmployeeId: string | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export interface InterviewRow {
  id: string;
  organizationId: string;
  applicationId: string;
  round: string;
  mode: "IN_PERSON" | "VIDEO" | "PHONE";
  scheduledAt: Date;
  durationMinutes: number;
  location: string | null;
  interviewerIds: string[];
  status: "SCHEDULED" | "COMPLETED" | "CANCELLED";
  feedback: { interviewerId: string; rating: number; recommendation: "HIRE" | "MAYBE" | "NO_HIRE"; comment: string; submittedAt: Date }[];
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export type OnboardingAssignee = "HR" | "MANAGER" | "EMPLOYEE" | "IT" | "FINANCE";
export interface OnboardingTemplateTaskRow {
  key: string;
  title: string;
  description: string | null;
  assignee: OnboardingAssignee;
  dueDays: number;
}
export interface OnboardingTemplateRow {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  tasks: OnboardingTemplateTaskRow[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
export interface OnboardingTaskRow {
  key: string;
  title: string;
  description: string | null;
  assignee: OnboardingAssignee;
  dueDate: string;
  done: boolean;
  doneAt: Date | null;
  doneByName: string | null;
  note: string | null;
}
export interface OnboardingRow {
  id: string;
  organizationId: string;
  employeeId: string;
  templateName: string;
  joiningDate: string;
  status: "IN_PROGRESS" | "COMPLETED";
  tasks: OnboardingTaskRow[];
  completedAt: Date | null;
  startedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export type AssetCategory = "LAPTOP" | "DESKTOP" | "PHONE" | "SIM_CARD" | "ID_CARD" | "ACCESS_CARD" | "UNIFORM" | "EQUIPMENT" | "FURNITURE" | "OTHER";
export type AssetCondition = "NEW" | "GOOD" | "FAIR" | "DAMAGED";
export interface AssetHistoryRow {
  employeeId: string;
  assignedAt: Date;
  returnedAt: Date | null;
  returnCondition: AssetCondition | null;
  note: string | null;
  byName: string;
}
export interface AssetRow {
  id: string;
  organizationId: string;
  assetTag: string;
  name: string;
  category: AssetCategory;
  serialNumber: string | null;
  purchaseDate: string | null;
  purchaseCostPaise: number | null;
  condition: AssetCondition;
  status: "AVAILABLE" | "ASSIGNED" | "IN_REPAIR" | "RETIRED";
  centreId: string | null;
  assignedToEmployeeId: string | null;
  assignedAt: Date | null;
  acknowledgedAt: Date | null;
  notes: string | null;
  history: AssetHistoryRow[];
  createdAt: Date;
  updatedAt: Date;
}
export type TicketCategory = "HR_QUERY" | "PAYROLL" | "LEAVE_ATTENDANCE" | "IT_SUPPORT" | "ASSET" | "FACILITIES" | "OTHER";
export type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type TicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING" | "RESOLVED" | "CLOSED";
export interface TicketCommentRow {
  id: string;
  authorUserId: string;
  authorName: string;
  authorIsAgent: boolean;
  body: string;
  internal: boolean;
  at: Date;
}
export interface TicketRow {
  id: string;
  organizationId: string;
  number: number;
  subject: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  requesterEmployeeId: string | null;
  requesterUserId: string;
  assigneeUserId: string | null;
  assigneeName: string | null;
  dueAt: Date;
  firstResponseAt: Date | null;
  resolvedAt: Date | null;
  closedAt: Date | null;
  comments: TicketCommentRow[];
  createdAt: Date;
  updatedAt: Date;
}