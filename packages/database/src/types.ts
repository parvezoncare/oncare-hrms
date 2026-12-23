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
export type EmploymentType = "FULL_TIME" | "PART_TIME" | "CONTRACT" | "INTERN" | "CONSULTANT";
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
  /** Employee code settings: prefix + zero-padded counter, e.g. ONC-001. */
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
  gender: Gender;
  dateOfBirth: Date;
  maritalStatus: MaritalStatus | null;
  bloodGroup: string | null;
  nationality: string;
  mobile: string;
  alternateMobile: string | null;
  workEmail: string | null;
  personalEmail: string | null;
  currentAddress: string | null;
  permanentAddress: string | null;
  emergencyContactName: string | null;
  emergencyContactRelation: string | null;
  emergencyContactPhone: string | null;
  status: EmployeeStatus;
  dateOfJoining: Date;
  probationEndDate: Date | null;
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
