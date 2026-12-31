import { Schema, type SchemaDefinitionProperty } from "mongoose";
import { uuidv7 } from "./uuid";

/** Ids are UUID strings (v7) so every API, URL and client contract stays identical to before. */
const id = { type: String, default: uuidv7 } as const;
const ref = (required = true): SchemaDefinitionProperty => ({ type: String, required, ...(required ? {} : { default: null }) });
/** Optional value that is stored as an explicit null when absent. */
const nullable = (type: unknown, extra: Record<string, unknown> = {}): SchemaDefinitionProperty => ({ type, default: null, ...extra }) as SchemaDefinitionProperty;
const oneOf = (values: readonly string[]) => ({ type: String, enum: values });

const stamped = { timestamps: true, versionKey: false, minimize: false } as const;
const created = { timestamps: { createdAt: true, updatedAt: false }, versionKey: false, minimize: false } as const;

export const USER_STATUS = ["ACTIVE", "DISABLED", "LOCKED"] as const;
export const CLIENT_TYPE = ["WEB", "MOBILE"] as const;
export const SCOPE_TYPE = ["ORGANIZATION", "LEGAL_ENTITY", "CENTRE", "TEAM", "SELF"] as const;
export const LOGIN_FAILURE = ["UNKNOWN_USER", "BAD_PASSWORD", "ACCOUNT_LOCKED", "ACCOUNT_DISABLED", "BAD_MFA_CODE"] as const;
export const EMPLOYEE_STATUS = ["PRE_JOINING", "ACTIVE", "ON_NOTICE", "EXITED", "ARCHIVED"] as const;
export const EMPLOYMENT_TYPE = ["FULL_TIME", "CONTRACT", "INTERN", "CONSULTANT"] as const;
export const GENDER = ["MALE", "FEMALE", "OTHER"] as const;
export const MARITAL_STATUS = ["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"] as const;
export const CENTRE_TYPE = ["HEAD_OFFICE", "HOSPITAL", "OTHER"] as const;

const str = (extra: Record<string, unknown> = {}) => ({ type: String, required: true, ...extra });

export const organizationSchema = new Schema(
  {
    _id: id,
    name: str(),
    legalName: nullable(String),
    timezone: { type: String, default: "Asia/Kolkata" },
    fiscalYearStartMonth: { type: Number, default: 4 },
    brandColor: { type: String, default: "#7126D9" },
    employeeCodePrefix: { type: String, default: "ONC" },
    employeeCodePadding: { type: Number, default: 3 },
    employeeCodeNext: { type: Number, default: 1 },
  },
  stamped,
);

export const legalEntitySchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    code: str(),
    name: str(),
    legalName: str(),
    pan: nullable(String),
    tan: nullable(String),
    gstin: nullable(String),
    cin: nullable(String),
    addressLine1: nullable(String),
    addressLine2: nullable(String),
    city: nullable(String),
    state: nullable(String),
    postalCode: nullable(String),
    isActive: { type: Boolean, default: true },
    deletedAt: nullable(Date),
  },
  stamped,
);
legalEntitySchema.index({ organizationId: 1, code: 1 }, { unique: true });
legalEntitySchema.index({ organizationId: 1, isActive: 1 });

export const centreSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    legalEntityId: ref(),
    code: str(),
    name: str(),
    type: { ...oneOf(CENTRE_TYPE), default: "HOSPITAL" },
    addressLine1: nullable(String),
    addressLine2: nullable(String),
    city: nullable(String),
    state: nullable(String),
    postalCode: nullable(String),
    timezone: { type: String, default: "Asia/Kolkata" },
    latitude: nullable(Number),
    longitude: nullable(Number),
    geofenceRadiusM: { type: Number, default: 100 },
    workStart: { type: String, default: "09:00" },
    workEnd: { type: String, default: "18:00" },
    graceMinutes: { type: Number, default: 15 },
    fullDayMinutes: { type: Number, default: 480 },
    halfDayMinutes: { type: Number, default: 240 },
    weeklyOffs: { type: [Number], default: [0] },
    requireSelfie: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    deletedAt: nullable(Date),
  },
  stamped,
);
centreSchema.index({ organizationId: 1, code: 1 }, { unique: true });
centreSchema.index({ legalEntityId: 1 });
centreSchema.index({ organizationId: 1, isActive: 1 });

export const departmentSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    centreId: ref(),
    parentId: ref(false),
    code: str(),
    name: str(),
    isActive: { type: Boolean, default: true },
    deletedAt: nullable(Date),
  },
  stamped,
);
departmentSchema.index({ centreId: 1, code: 1 }, { unique: true });
departmentSchema.index({ parentId: 1 });
departmentSchema.index({ organizationId: 1, isActive: 1 });

export const designationSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    departmentId: ref(),
    centreId: ref(),
    code: str(),
    name: str(),
    level: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    deletedAt: nullable(Date),
  },
  stamped,
);
designationSchema.index({ departmentId: 1, code: 1 }, { unique: true });
designationSchema.index({ centreId: 1 });
designationSchema.index({ organizationId: 1, isActive: 1 });

export const userSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    email: str({ lowercase: true, trim: true }),
    displayName: str(),
    passwordHash: str(),
    mustChangePassword: { type: Boolean, default: true },
    passwordChangedAt: nullable(Date),
    status: { ...oneOf(USER_STATUS), default: "ACTIVE" },
    employeeId: ref(false),
    mfaEnabled: { type: Boolean, default: false },
    mfaSecretEnc: nullable(String),
    mfaLastStep: nullable(Number),
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: nullable(Date),
    lastLoginAt: nullable(Date),
    deletedAt: nullable(Date),
  },
  stamped,
);
userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ employeeId: 1 }, { unique: true, partialFilterExpression: { employeeId: { $type: "string" } } });
userSchema.index({ organizationId: 1, status: 1 });

export const roleSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    key: str(),
    name: str(),
    description: nullable(String),
    isSystem: { type: Boolean, default: false },
    permissions: { type: [String], default: [] },
    seededPermissions: { type: [String], default: undefined },
  },
  stamped,
);
roleSchema.index({ organizationId: 1, key: 1 }, { unique: true });

export const userRoleAssignmentSchema = new Schema(
  {
    _id: id,
    userId: ref(),
    roleId: ref(),
    scopeType: { ...oneOf(SCOPE_TYPE), required: true },
    scopeKey: str(),
    legalEntityId: ref(false),
    centreId: ref(false),
    createdById: ref(false),
  },
  created,
);
userRoleAssignmentSchema.index({ userId: 1, roleId: 1, scopeKey: 1 }, { unique: true });
userRoleAssignmentSchema.index({ roleId: 1 });
userRoleAssignmentSchema.index({ centreId: 1 });
// Scope identifiers must match the scope type.
userRoleAssignmentSchema.pre("validate", function () {
  const g = this as unknown as { scopeType: string; centreId: string | null; legalEntityId: string | null };
  const ok =
    (g.scopeType === "CENTRE" && g.centreId && !g.legalEntityId) ||
    (g.scopeType === "LEGAL_ENTITY" && g.legalEntityId && !g.centreId) ||
    (["ORGANIZATION", "TEAM", "SELF"].includes(g.scopeType) && !g.centreId && !g.legalEntityId);
  if (!ok) throw new Error("Role assignment scope identifiers do not match the scope type");
});

export const sessionSchema = new Schema(
  {
    _id: id,
    userId: ref(),
    clientType: { ...oneOf(CLIENT_TYPE), required: true },
    refreshHash: str(),
    previousRefreshHash: nullable(String),
    rotatedAt: nullable(Date),
    userAgent: nullable(String),
    ipAddress: nullable(String),
    lastUsedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    revokedAt: nullable(Date),
    revokedReason: nullable(String),
  },
  created,
);
sessionSchema.index({ userId: 1, revokedAt: 1 });
sessionSchema.index({ expiresAt: 1 });

export const loginHistorySchema = new Schema(
  {
    _id: id,
    userId: ref(false),
    emailAttempted: str(),
    success: { type: Boolean, required: true },
    failureReason: { ...oneOf(LOGIN_FAILURE), default: null },
    ipAddress: nullable(String),
    userAgent: nullable(String),
  },
  created,
);
loginHistorySchema.index({ userId: 1, createdAt: -1 });
loginHistorySchema.index({ emailAttempted: 1, createdAt: -1 });
loginHistorySchema.index({ ipAddress: 1, createdAt: -1 });

export const passwordResetTokenSchema = new Schema(
  {
    _id: id,
    userId: ref(),
    tokenHash: str(),
    purpose: str(),
    expiresAt: { type: Date, required: true },
    usedAt: nullable(Date),
  },
  created,
);
passwordResetTokenSchema.index({ tokenHash: 1 }, { unique: true });
passwordResetTokenSchema.index({ userId: 1, usedAt: 1 });

const unique = (field: string) => ({ unique: true, partialFilterExpression: { [field]: { $type: "string" } } });

export const employeeSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeCode: str(),
    firstName: str(),
    lastName: str(),
    // Gender, date of birth, mobile and joining date are null for people brought in from the old system until HR completes the profile.
    gender: { ...oneOf(GENDER), default: null },
    dateOfBirth: nullable(Date),
    maritalStatus: { ...oneOf(MARITAL_STATUS), default: null },
    bloodGroup: nullable(String),
    nationality: { type: String, default: "Indian" },
    mobile: nullable(String),
    alternateMobile: nullable(String),
    workEmail: nullable(String),
    personalEmail: nullable(String),
    currentAddress: nullable(String),
    permanentAddress: nullable(String),
    emergencyContactName: nullable(String),
    emergencyContactRelation: nullable(String),
    emergencyContactPhone: nullable(String),
    status: { ...oneOf(EMPLOYEE_STATUS), default: "ACTIVE" },
    shiftId: ref(false),
    customFields: { type: Schema.Types.Mixed, default: {} },
    dateOfJoining: nullable(Date),
    photoKey: nullable(String),
    photoMime: nullable(String),
    /** Who decides this person's leave in addition to the people their role scope covers. Empty means the reporting manager. */
    leaveApproverId: ref(false),
    probationEndDate: nullable(Date),
    /** True once HR has pushed the end of probation later (the policy allows one extension). */
    probationExtended: { type: Boolean, default: false },
    confirmationDate: nullable(Date),
    panEnc: nullable(String),
    panLast4: nullable(String),
    panHash: nullable(String),
    aadhaarEnc: nullable(String),
    aadhaarLast4: nullable(String),
    aadhaarHash: nullable(String),
    uan: nullable(String),
    esiNumber: nullable(String),
    bankName: nullable(String),
    bankAccountHolder: nullable(String),
    bankAccountEnc: nullable(String),
    bankAccountLast4: nullable(String),
    bankIfsc: nullable(String),
    deletedAt: nullable(Date),
  },
  stamped,
);
employeeSchema.index({ organizationId: 1, employeeCode: 1 }, { unique: true });
employeeSchema.index({ organizationId: 1, workEmail: 1 }, unique("workEmail"));
employeeSchema.index({ organizationId: 1, panHash: 1 }, unique("panHash"));
employeeSchema.index({ organizationId: 1, aadhaarHash: 1 }, unique("aadhaarHash"));
employeeSchema.index({ organizationId: 1, status: 1 });
employeeSchema.index({ organizationId: 1, mobile: 1 });
employeeSchema.index({ lastName: 1, firstName: 1 });

export const employmentSchema = new Schema(
  {
    _id: id,
    employeeId: ref(),
    legalEntityId: ref(),
    centreId: ref(),
    departmentId: ref(),
    designationId: ref(),
    reportingManagerId: ref(false),
    employmentType: { ...oneOf(EMPLOYMENT_TYPE), default: "FULL_TIME" },
    effectiveFrom: { type: Date, required: true },
    effectiveTo: nullable(Date),
    changeReason: nullable(String),
  },
  created,
);
employmentSchema.index({ employeeId: 1, effectiveFrom: -1 });
employmentSchema.index({ centreId: 1 });
employmentSchema.index({ legalEntityId: 1 });
employmentSchema.index({ departmentId: 1 });
employmentSchema.index({ reportingManagerId: 1 });
// At most one current (effectiveTo = null) row per employee.
employmentSchema.index({ employeeId: 1 }, { unique: true, partialFilterExpression: { effectiveTo: { $type: "null" } } });
employmentSchema.pre("validate", function () {
  const e = this as unknown as { effectiveFrom: Date; effectiveTo: Date | null; reportingManagerId: string | null; employeeId: string };
  if (e.effectiveTo && e.effectiveTo < e.effectiveFrom) throw new Error("Employment period cannot end before it starts");
  if (e.reportingManagerId && e.reportingManagerId === e.employeeId) throw new Error("An employee cannot report to themself");
});

export const auditLogSchema = new Schema(
  {
    _id: id,
    organizationId: ref(false),
    actorUserId: ref(false),
    actorEmail: nullable(String),
    action: str(),
    entityType: str(),
    entityId: nullable(String),
    changes: { type: Schema.Types.Mixed, default: null },
    ipAddress: nullable(String),
    userAgent: nullable(String),
    requestId: nullable(String),
  },
  created,
);
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1 });
auditLogSchema.index({ actorUserId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
// Append-only: any update or delete through the application layer is rejected. Production database
// users must additionally be granted insert/find only on this collection (docs/SECURITY.md).
const immutable = () => {
  throw new Error("AuditLog is append-only (update and delete are not permitted)");
};
auditLogSchema.pre(["updateOne", "updateMany", "findOneAndUpdate", "findOneAndReplace", "replaceOne", "deleteOne", "deleteMany", "findOneAndDelete"], immutable);
auditLogSchema.pre("save", function () {
  if (!this.isNew) immutable();
});

const PUNCH_TYPE = ["IN", "OUT"] as const;
const PUNCH_SOURCE = ["WEB", "MOBILE", "MANUAL"] as const;
const DAY_STATUS = ["PRESENT", "HALF_DAY", "ABSENT", "WEEKLY_OFF", "HOLIDAY", "LEAVE"] as const;

export const attendanceEventSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    centreId: ref(),
    date: str(),
    type: { ...oneOf(PUNCH_TYPE), required: true },
    at: { type: Date, required: true },
    source: { ...oneOf(PUNCH_SOURCE), required: true },
    latitude: nullable(Number),
    longitude: nullable(Number),
    accuracyM: nullable(Number),
    distanceM: nullable(Number),
    withinGeofence: nullable(Boolean),
    placeName: nullable(String),
    selfieKey: nullable(String),
    createdById: ref(false),
    note: nullable(String),
  },
  created,
);
attendanceEventSchema.index({ employeeId: 1, at: 1 });
attendanceEventSchema.index({ employeeId: 1, date: 1 });
attendanceEventSchema.index({ centreId: 1, date: 1 });
attendanceEventSchema.pre(["updateOne", "updateMany", "findOneAndUpdate", "findOneAndReplace", "replaceOne", "deleteOne", "deleteMany", "findOneAndDelete"], () => {
  throw new Error("Attendance punches are append-only (correct a day with a manual entry instead)");
});

export const attendanceDaySchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    centreId: ref(),
    date: str(),
    status: { ...oneOf(DAY_STATUS), required: true },
    firstIn: nullable(Date),
    lastOut: nullable(Date),
    workedMinutes: { type: Number, default: 0 },
    open: { type: Boolean, default: false },
    late: { type: Boolean, default: false },
    lateMinutes: { type: Number, default: 0 },
    source: { ...oneOf(["AUTO", "MANUAL"]), default: "AUTO" },
    manualReason: nullable(String),
    manualById: ref(false),
  },
  stamped,
);
attendanceDaySchema.index({ employeeId: 1, date: 1 }, { unique: true });
attendanceDaySchema.index({ centreId: 1, date: 1 });
attendanceDaySchema.index({ organizationId: 1, date: 1 });

export const holidaySchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    date: str(),
    name: str(),
    type: { ...oneOf(["PUBLIC", "OPTIONAL"]), default: "PUBLIC" },
    centreIds: { type: [String], default: [] },
  },
  stamped,
);
holidaySchema.index({ organizationId: 1, date: 1, name: 1 }, { unique: true });
holidaySchema.index({ organizationId: 1, date: 1 });

export const companyPolicySchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    title: str(),
    category: nullable(String),
    version: nullable(String),
    effectiveDate: nullable(String),
    mandatory: { type: Boolean, default: true },
    published: { type: Boolean, default: false },
    summary: nullable(String),
    content: str(),
    createdById: ref(false),
  },
  stamped,
);
companyPolicySchema.index({ organizationId: 1, published: 1 });

/** One employee's acceptance of one version of a policy. A new version needs a new acceptance. */
export const policyAcknowledgementSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    policyId: ref(),
    policyVersion: nullable(String),
    employeeId: ref(),
    acknowledgedAt: { type: Date, required: true },
  },
  stamped,
);
policyAcknowledgementSchema.index({ policyId: 1, employeeId: 1, policyVersion: 1 }, { unique: true });
policyAcknowledgementSchema.index({ employeeId: 1 });

const REQUEST_STATUS = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"] as const;

export const leaveTypeSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    code: str(),
    name: str(),
    description: nullable(String),
    paid: { type: Boolean, default: true },
    unlimited: { type: Boolean, default: false },
    daysPerYear: { type: Number, default: 0 },
    accrual: { ...oneOf(["YEARLY", "MONTHLY"]), default: "YEARLY" },
    carryForwardMax: { type: Number, default: 0 },
    allowHalfDay: { type: Boolean, default: true },
    maxConsecutiveDays: nullable(Number),
    gender: { ...oneOf(["MALE", "FEMALE"]), default: null },
    /** REGULAR leave has a yearly quota. COMP_OFF is credited from approved claims. WFH needs approval but never uses a balance. */
    kind: { ...oneOf(["REGULAR", "COMP_OFF", "WFH"]), default: "REGULAR" },
    /** Weekly offs and holidays inside the dates count as leave days. */
    countHolidays: { type: Boolean, default: false },
    encashable: { type: Boolean, default: false },
    /** Most days a person can encash in one leave year. */
    maxEncashDays: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  stamped,
);
leaveTypeSchema.index({ organizationId: 1, code: 1 }, { unique: true });

export const leaveLedgerSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    leaveTypeId: ref(),
    year: { type: Number, required: true },
    kind: { ...oneOf(["GRANT", "ACCRUAL", "CARRY", "USED", "REVERSAL", "ADJUST"]), required: true },
    days: { type: Number, required: true },
    period: nullable(String),
    requestId: ref(false),
    note: nullable(String),
    createdById: ref(false),
  },
  created,
);
leaveLedgerSchema.index({ employeeId: 1, leaveTypeId: 1, year: 1 });
leaveLedgerSchema.index({ requestId: 1 });
// An accrual, grant or carry-forward for a period can exist only once.
leaveLedgerSchema.index({ employeeId: 1, leaveTypeId: 1, year: 1, kind: 1, period: 1 }, { unique: true, partialFilterExpression: { period: { $type: "string" } } });

/** One step of a request's approval chain, as it was when the request was made. */
const approvalStep = { approver: { ...oneOf(["MANAGER", "SKIP_LEVEL", "ROLE"]), required: true }, roleKey: nullable(String) };
const approvalTrail = { userId: ref(), name: str(), step: { type: Number, required: true }, decision: { ...oneOf(["APPROVE", "REJECT"]), required: true }, note: nullable(String), at: { type: Date, required: true } };
export const leaveRequestSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    centreId: ref(),
    leaveTypeId: ref(),
    /** LEAVE is time off. COMP_OFF is a claim for working on a day off. ENCASHMENT turns balance days into pay. */
    kind: { ...oneOf(["LEAVE", "COMP_OFF", "ENCASHMENT"]), default: "LEAVE" },
    fromDate: str(),
    toDate: str(),
    halfDay: { ...oneOf(["FIRST", "SECOND"]), default: null },
    days: { type: Number, required: true },
    reason: str(),
    status: { ...oneOf(REQUEST_STATUS), default: "PENDING" },
    decidedById: ref(false),
    decidedAt: nullable(Date),
    decisionNote: nullable(String),
    /** The approvers this request has to pass, in order, and the one it is waiting for. */
    steps: { type: [new Schema(approvalStep, { _id: false })], default: [] },
    step: { type: Number, default: 0 },
    trail: { type: [new Schema(approvalTrail, { _id: false })], default: [] },
    /** The payroll month that paid this encashment, once finalized. */
    payrollMonth: nullable(String),
  },
  stamped,
);
leaveRequestSchema.index({ employeeId: 1, fromDate: 1 });
leaveRequestSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
leaveRequestSchema.index({ centreId: 1, status: 1 });

export const regularizationSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    centreId: ref(),
    date: str(),
    requestedStatus: { ...oneOf(["PRESENT", "HALF_DAY"]), required: true },
    inTime: nullable(String),
    outTime: nullable(String),
    reason: str(),
    status: { ...oneOf(REQUEST_STATUS), default: "PENDING" },
    decidedById: ref(false),
    decidedAt: nullable(Date),
    decisionNote: nullable(String),
    steps: { type: [new Schema(approvalStep, { _id: false })], default: [] },
    step: { type: Number, default: 0 },
    trail: { type: [new Schema(approvalTrail, { _id: false })], default: [] },
  },
  stamped,
);
regularizationSchema.index({ employeeId: 1, date: 1 }, { unique: true, partialFilterExpression: { status: "PENDING" }, name: "one_pending_per_day" });
regularizationSchema.index({ organizationId: 1, status: 1, createdAt: -1 });

export const shiftSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    centreId: ref(false),
    code: str(),
    name: str(),
    startTime: str(),
    endTime: str(),
    graceMinutes: { type: Number, default: 15 },
    fullDayMinutes: { type: Number, default: 480 },
    halfDayMinutes: { type: Number, default: 240 },
    isActive: { type: Boolean, default: true },
  },
  stamped,
);
shiftSchema.index({ organizationId: 1, code: 1 }, { unique: true });

export const rosterEntrySchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    date: str(),
    shiftId: ref(false),
    note: nullable(String),
    createdById: ref(false),
  },
  stamped,
);
rosterEntrySchema.index({ employeeId: 1, date: 1 }, { unique: true });
rosterEntrySchema.index({ organizationId: 1, date: 1 });

/** One employee's consent for background verification. The checklist itself lives in BgvItem. */
export const bgvRecordSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    consent: { type: Boolean, default: false },
    consentOn: nullable(Date),
  },
  stamped,
);
bgvRecordSchema.index({ organizationId: 1, employeeId: 1 }, { unique: true });

/** One check (PAN, Aadhaar, a reference, ...) for one employee. */
export const bgvItemSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    checkType: str(),
    value: nullable(String),
    fileKey: nullable(String),
    fileName: nullable(String),
    mimeType: nullable(String),
    sizeBytes: nullable(Number),
    notApplicable: { type: Boolean, default: false },
    status: { ...oneOf(["PENDING", "VERIFIED", "REJECTED", "WAIVED"]), default: "PENDING" },
    mismatch: { type: Boolean, default: false },
    mismatchNote: nullable(String),
    hrRemarks: nullable(String),
    verifiedById: ref(false),
    verifiedAt: nullable(Date),
    submittedAt: nullable(Date),
  },
  stamped,
);
bgvItemSchema.index({ employeeId: 1, checkType: 1 }, { unique: true });
bgvItemSchema.index({ organizationId: 1, status: 1 });

/**
 * A new joiner's own form, sent to them as a private link before they join. They fill in their
 * details and upload documents; HR checks each document, then creates the employee from it.
 */
const joiningDocument = {
  key: str(),
  fileKey: str(),
  fileName: str(),
  mimeType: str(),
  sizeBytes: { type: Number, required: true },
  status: { ...oneOf(["PENDING", "APPROVED", "REJECTED"]), default: "PENDING" },
  reason: nullable(String),
  uploadedAt: { type: Date, required: true },
  decidedById: ref(false),
  decidedAt: nullable(Date),
};
export const joiningFormSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    tokenHash: str(),
    name: str(),
    email: str(),
    mobile: nullable(String),
    /** What HR already decided for this person. */
    centreId: ref(),
    departmentId: ref(),
    designationId: ref(),
    employmentType: { ...oneOf(EMPLOYMENT_TYPE), default: "FULL_TIME" },
    reportingManagerId: ref(false),
    dateOfJoining: str(),
    status: { ...oneOf(["SENT", "SUBMITTED", "CHANGES_REQUESTED", "CONVERTED", "CANCELLED"]), default: "SENT" },
    /** What the person typed (names, dates, addresses, emergency contact). */
    details: { type: Schema.Types.Mixed, default: {} },
    /** PAN, Aadhaar and bank account number, encrypted as one JSON text. */
    sensitiveEnc: nullable(String),
    documents: { type: [new Schema(joiningDocument, { _id: false })], default: [] },
    sendBackNote: nullable(String),
    submittedAt: nullable(Date),
    expiresAt: { type: Date, required: true },
    employeeId: ref(false),
    convertedAt: nullable(Date),
    createdById: ref(),
  },
  stamped,
);
joiningFormSchema.index({ tokenHash: 1 }, { unique: true });
joiningFormSchema.index({ organizationId: 1, status: 1, createdAt: -1 });

export const documentTypeSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    code: str(),
    name: str(),
    required: { type: Boolean, default: false },
    hasExpiry: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  stamped,
);
documentTypeSchema.index({ organizationId: 1, code: 1 }, { unique: true });

export const employeeDocumentSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    documentTypeId: ref(),
    title: nullable(String),
    fileKey: str(),
    fileName: str(),
    mimeType: str(),
    sizeBytes: { type: Number, required: true },
    expiryDate: nullable(String),
    status: { ...oneOf(["PENDING", "VERIFIED", "REJECTED"]), default: "PENDING" },
    verifiedById: ref(false),
    verifiedAt: nullable(Date),
    rejectionReason: nullable(String),
    uploadedById: ref(),
    deletedAt: nullable(Date),
  },
  stamped,
);
employeeDocumentSchema.index({ employeeId: 1, deletedAt: 1 });
employeeDocumentSchema.index({ organizationId: 1, status: 1 });

export const customFieldSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    key: str(),
    label: str(),
    type: { ...oneOf(["TEXT", "NUMBER", "DATE", "SELECT", "CHECKBOX"]), required: true },
    options: { type: [String], default: [] },
    required: { type: Boolean, default: false },
    sensitive: { type: Boolean, default: false },
    section: { type: String, default: "Additional information" },
    helpText: nullable(String),
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  stamped,
);
customFieldSchema.index({ organizationId: 1, key: 1 }, { unique: true });

/** Who has to approve each kind of request, in order. No policy means the reporting manager alone. */
export const approvalPolicySchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    kind: { ...oneOf(["LEAVE", "COMP_OFF", "ENCASHMENT", "REGULARIZATION", "SEPARATION", "EXPENSE"]), required: true },
    steps: { type: [new Schema({ ...approvalStep, /** The step applies only to requests of at least this many days (0 = always). */ minDays: { type: Number, default: 0 } }, { _id: false })], default: [] },
  },
  stamped,
);
approvalPolicySchema.index({ organizationId: 1, kind: 1 }, { unique: true });
/** Something a person should know about, shown under the bell and (when possible) emailed. */
export const notificationSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    userId: ref(),
    kind: str(),
    title: str(),
    body: nullable(String),
    /** App path to open, for example /approvals. */
    link: nullable(String),
    readAt: nullable(Date),
  },
  created,
);
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });

export const SEPARATION_TYPE = ["RESIGNATION", "TERMINATION", "ABSCONDING"] as const;
/** Someone leaving: asked for by the employee (resignation) or started by HR, approved, then closed once the exit checklist is done. */
export const separationSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    centreId: ref(),
    type: { ...oneOf(SEPARATION_TYPE), required: true },
    reason: str(),
    noticeDate: str(),
    lastWorkingDate: str(),
    status: { ...oneOf(["PENDING", "APPROVED", "REJECTED", "CANCELLED", "COMPLETED"]), default: "PENDING" },
    requestedById: ref(),
    decidedById: ref(false),
    decidedAt: nullable(Date),
    decisionNote: nullable(String),
    steps: { type: [new Schema(approvalStep, { _id: false })], default: [] },
    step: { type: Number, default: 0 },
    trail: { type: [new Schema(approvalTrail, { _id: false })], default: [] },
    checklist: { type: [new Schema({ key: str(), label: str(), done: { type: Boolean, default: false }, doneAt: nullable(Date), doneById: ref(false), note: nullable(String) }, { _id: false })], default: [] },
    completedAt: nullable(Date),
    completedById: ref(false),
    settlementNote: nullable(String),
  },
  stamped,
);
separationSchema.index({ employeeId: 1, status: 1 });
separationSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
/** Wording of a letter that HR has changed from the built-in one. */
export const letterTemplateSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    key: str(),
    body: str(),
  },
  stamped,
);
letterTemplateSchema.index({ organizationId: 1, key: 1 }, { unique: true });

/** Something an employee can claim back, with an optional ceiling per claim. */
export const expenseCategorySchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    code: str(),
    name: str(),
    /** Most that one claim may be, in paise; null for no ceiling. */
    maxPerClaimPaise: nullable(Number),
    requiresReceipt: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
  },
  stamped,
);
expenseCategorySchema.index({ organizationId: 1, code: 1 }, { unique: true });
/** An employee's claim for money spent for work. Amounts are kept in paise so they add up exactly. */
export const expenseClaimSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    centreId: ref(),
    categoryId: ref(),
    expenseDate: str(),
    amountPaise: { type: Number, required: true },
    description: str(),
    receiptKey: nullable(String),
    receiptMime: nullable(String),
    receiptName: nullable(String),
    status: { ...oneOf(["PENDING", "APPROVED", "REJECTED", "CANCELLED", "PAID"]), default: "PENDING" },
    decidedById: ref(false),
    decidedAt: nullable(Date),
    decisionNote: nullable(String),
    steps: { type: [new Schema(approvalStep, { _id: false })], default: [] },
    step: { type: Number, default: 0 },
    trail: { type: [new Schema(approvalTrail, { _id: false })], default: [] },
    paidAt: nullable(Date),
    paidById: ref(false),
    paymentReference: nullable(String),
  },
  stamped,
);
expenseClaimSchema.index({ employeeId: 1, createdAt: -1 });
expenseClaimSchema.index({ organizationId: 1, status: 1, createdAt: -1 });

// ------------------------------------------------------------------ payroll
/** A person's monthly pay terms from a date. A new row replaces the old one from its start date; old rows stay as history. */
export const salaryStructureSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    effectiveFrom: str(),
    basicPaise: { type: Number, required: true },
    hraPaise: { type: Number, required: true },
    otherPaise: { type: Number, required: true },
    pfApplicable: { type: Boolean, default: false },
    esiApplicable: { type: Boolean, default: false },
    ptApplicable: { type: Boolean, default: false },
    /** Paid in full regardless of attendance, for example a promoter or founder. */
    payWithoutAttendance: { type: Boolean, default: false },
    note: nullable(String),
    createdById: ref(false),
  },
  stamped,
);
salaryStructureSchema.index({ employeeId: 1, effectiveFrom: -1 }, { unique: true });
salaryStructureSchema.index({ organizationId: 1 });

const payLine = { code: str(), label: str(), paise: { type: Number, required: true } };
const earningLine = { code: str(), label: str(), fullPaise: { type: Number, required: true }, earnedPaise: { type: Number, required: true } };
const adjustmentLine = { kind: oneOf(["ADD", "DEDUCT"]), label: str(), paise: { type: Number, required: true } };

/** One month's payroll. DRAFT can be recalculated; FINALIZED is locked and visible to employees. */
export const payrollRunSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    month: str(),
    status: { ...oneOf(["DRAFT", "FINALIZED"]), default: "DRAFT" },
    calculatedAt: nullable(Date),
    finalizedAt: nullable(Date),
    finalizedById: ref(false),
    createdById: ref(false),
  },
  stamped,
);
payrollRunSchema.index({ organizationId: 1, month: 1 }, { unique: true });

export const payslipSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    runId: ref(),
    employeeId: ref(),
    centreId: nullable(String),
    month: str(),
    monthDays: { type: Number, required: true },
    paidDays: { type: Number, required: true },
    /** Days not paid: what attendance says, unless HR typed another number. */
    lopDays: { type: Number, required: true },
    lopAuto: { type: Number, required: true },
    lopOverride: nullable(Number),
    earnings: { type: [new Schema(earningLine, { _id: false })], default: [] },
    earnedGrossPaise: { type: Number, required: true },
    additions: { type: [new Schema(payLine, { _id: false })], default: [] },
    deductions: { type: [new Schema(payLine, { _id: false })], default: [] },
    employer: { type: [new Schema(payLine, { _id: false })], default: [] },
    grossPaise: { type: Number, required: true },
    totalDeductionsPaise: { type: Number, required: true },
    netPaise: { type: Number, required: true },
    /** Typed in by HR on a draft; kept when the run is recalculated. */
    adjustments: { type: [new Schema(adjustmentLine, { _id: false })], default: [] },
    /** Approved expense claims included as reimbursement; marked PAID when the run is finalized. */
    expenseClaimIds: { type: [String], default: [] },
    /** Approved leave encashments paid in this payslip; marked with the month when the run is finalized. */
    encashmentRequestIds: { type: [String], default: [] },
    warnings: { type: [String], default: [] },
    /** True when the employee joined after the 25th of this month, so the payout is held for next month's payroll. HR can override with `holdOverride`. */
    holdAuto: { type: Boolean, default: false },
    holdOverride: nullable(Boolean),
    /** Set once the held payout is actually released (with a later month's payroll). */
    releasedAt: nullable(Date),
  },
  stamped,
);
payslipSchema.index({ runId: 1, employeeId: 1 }, { unique: true });
payslipSchema.index({ employeeId: 1, month: -1 });
// ------------------------------------------------------------------ performance
/** A round of reviews, for example "Annual review 2025-26". DRAFT until launched, then ACTIVE, then CLOSED. */
export const performanceCycleSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    name: str(),
    startDate: str(),
    endDate: str(),
    status: { ...oneOf(["DRAFT", "ACTIVE", "CLOSED"]), default: "DRAFT" },
    /** Until HR releases results, employees see only their own goals and self review. */
    resultsReleased: { type: Boolean, default: false },
    launchedAt: nullable(Date),
    createdById: ref(false),
  },
  stamped,
);
performanceCycleSchema.index({ organizationId: 1, status: 1, startDate: -1 });

export const performanceReviewSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    cycleId: ref(),
    employeeId: ref(),
    /** The reporting manager when the cycle was launched. */
    managerEmployeeId: ref(false),
    status: { ...oneOf(["SELF_PENDING", "MANAGER_PENDING", "COMPLETED"]), default: "SELF_PENDING" },
    selfComment: nullable(String),
    selfSubmittedAt: nullable(Date),
    managerComment: nullable(String),
    managerRating: nullable(Number),
    managerSubmittedAt: nullable(Date),
    managerSubmittedById: ref(false),
    /** Goals weighted by the manager's goal ratings, set when the manager submits. */
    finalRating: nullable(Number),
  },
  stamped,
);
performanceReviewSchema.index({ cycleId: 1, employeeId: 1 }, { unique: true });
performanceReviewSchema.index({ managerEmployeeId: 1, status: 1 });
performanceReviewSchema.index({ employeeId: 1, createdAt: -1 });

export const performanceGoalSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    reviewId: ref(),
    employeeId: ref(),
    title: str(),
    description: nullable(String),
    /** Whole percent of the review; all goals in a review add up to 100 when the self review is submitted. */
    weight: { type: Number, required: true },
    /** How far along the employee says the goal is, 0 to 100. */
    progress: { type: Number, default: 0 },
    selfRating: nullable(Number),
    selfComment: nullable(String),
    managerRating: nullable(Number),
    managerComment: nullable(String),
  },
  stamped,
);
performanceGoalSchema.index({ reviewId: 1, createdAt: 1 });
// ------------------------------------------------------------------ recruitment
export const APPLICATION_STAGE = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "HIRED", "REJECTED", "WITHDRAWN"] as const;

export const jobOpeningSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    title: str(),
    centreId: ref(false),
    departmentId: ref(false),
    designationId: ref(false),
    employmentType: { ...oneOf(EMPLOYMENT_TYPE), default: "FULL_TIME" },
    /** How many people this opening is for. */
    openings: { type: Number, default: 1 },
    description: nullable(String),
    requirements: nullable(String),
    hiringManagerId: ref(false),
    status: { ...oneOf(["OPEN", "ON_HOLD", "CLOSED", "PENDING_APPROVAL", "REJECTED"]), default: "OPEN" },
    closedAt: nullable(Date),
    createdById: ref(false),
    ctcMinPaise: nullable(Number),
    ctcMaxPaise: nullable(Number),
    requestedById: ref(false),
    /** Why a manager asked for the hire: a new position, a replacement or an expansion. */
    requestType: nullable(String),
    neededBy: nullable(String),
    justification: nullable(String),
    experience: nullable(String),
    hrApprovedById: ref(false),
    hrApprovedAt: nullable(Date),
    finalApprovedById: ref(false),
    finalApprovedAt: nullable(Date),
    decisionNote: nullable(String),
  },
  stamped,
);
jobOpeningSchema.index({ organizationId: 1, status: 1, createdAt: -1 });

const stageEntry = { stage: oneOf(APPLICATION_STAGE), at: { type: Date, required: true }, byName: str(), note: nullable(String) };

export const jobApplicationSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    jobId: ref(),
    firstName: str(),
    lastName: str(),
    /** Stored lower-case; one application per person per opening. */
    email: str(),
    mobile: nullable(String),
    source: { ...oneOf(["REFERRAL", "JOB_PORTAL", "WEBSITE", "WALK_IN", "CAMPUS", "AGENCY", "OTHER"]), default: "OTHER" },
    currentCompany: nullable(String),
    experienceYears: nullable(Number),
    currentCtcPaise: nullable(Number),
    expectedCtcPaise: nullable(Number),
    resumeKey: nullable(String),
    resumeMime: nullable(String),
    resumeName: nullable(String),
    stage: { ...oneOf(APPLICATION_STAGE), default: "APPLIED" },
    stageHistory: { type: [new Schema(stageEntry, { _id: false })], default: [] },
    rejectionReason: nullable(String),
    offerCtcPaise: nullable(Number),
    offerJoiningDate: nullable(String),
    offerExtendedAt: nullable(Date),
    offerResponse: { ...oneOf(["PENDING", "ACCEPTED"]), default: null },
    hiredEmployeeId: ref(false),
    createdById: ref(false),
  },
  stamped,
);
jobApplicationSchema.index({ jobId: 1, email: 1 }, { unique: true });
jobApplicationSchema.index({ jobId: 1, stage: 1, createdAt: -1 });
jobApplicationSchema.index({ organizationId: 1, email: 1 });

const feedbackEntry = {
  interviewerId: ref(),
  rating: { type: Number, required: true },
  recommendation: oneOf(["HIRE", "MAYBE", "NO_HIRE"]),
  comment: str(),
  submittedAt: { type: Date, required: true },
};

export const interviewSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    applicationId: ref(),
    round: str(),
    mode: { ...oneOf(["IN_PERSON", "VIDEO", "PHONE"]), default: "IN_PERSON" },
    scheduledAt: { type: Date, required: true },
    durationMinutes: { type: Number, default: 45 },
    location: nullable(String),
    interviewerIds: { type: [String], default: [] },
    status: { ...oneOf(["SCHEDULED", "COMPLETED", "CANCELLED"]), default: "SCHEDULED" },
    feedback: { type: [new Schema(feedbackEntry, { _id: false })], default: [] },
    createdById: ref(false),
  },
  stamped,
);
interviewSchema.index({ applicationId: 1, scheduledAt: 1 });
interviewSchema.index({ interviewerIds: 1, scheduledAt: -1 });
// ------------------------------------------------------------------ onboarding, assets, helpdesk
export const ONBOARDING_ASSIGNEE = ["HR", "MANAGER", "EMPLOYEE", "IT", "FINANCE"] as const;

const templateTask = { key: str(), title: str(), description: nullable(String), assignee: oneOf(ONBOARDING_ASSIGNEE), dueDays: { type: Number, default: 0 } };

export const onboardingTemplateSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    name: str(),
    description: nullable(String),
    tasks: { type: [new Schema(templateTask, { _id: false })], default: [] },
    isActive: { type: Boolean, default: true },
  },
  stamped,
);
onboardingTemplateSchema.index({ organizationId: 1, name: 1 }, { unique: true });

const onboardingTask = {
  key: str(),
  title: str(),
  description: nullable(String),
  assignee: oneOf(ONBOARDING_ASSIGNEE),
  dueDate: str(),
  done: { type: Boolean, default: false },
  doneAt: nullable(Date),
  doneByName: nullable(String),
  note: nullable(String),
};

export const onboardingSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    employeeId: ref(),
    templateName: str(),
    joiningDate: str(),
    status: { ...oneOf(["IN_PROGRESS", "COMPLETED"]), default: "IN_PROGRESS" },
    tasks: { type: [new Schema(onboardingTask, { _id: false })], default: [] },
    completedAt: nullable(Date),
    startedById: ref(false),
  },
  stamped,
);
onboardingSchema.index({ employeeId: 1 }, { unique: true });
onboardingSchema.index({ organizationId: 1, status: 1, joiningDate: -1 });

export const ASSET_CATEGORY = ["LAPTOP", "DESKTOP", "PHONE", "SIM_CARD", "ID_CARD", "ACCESS_CARD", "UNIFORM", "EQUIPMENT", "FURNITURE", "OTHER"] as const;
export const ASSET_CONDITION = ["NEW", "GOOD", "FAIR", "DAMAGED"] as const;

const assetHistory = { employeeId: ref(), assignedAt: { type: Date, required: true }, returnedAt: nullable(Date), returnCondition: { type: String, enum: ASSET_CONDITION, default: null }, note: nullable(String), byName: str() };

export const assetSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    assetTag: str(),
    name: str(),
    category: { ...oneOf(ASSET_CATEGORY), default: "OTHER" },
    serialNumber: nullable(String),
    purchaseDate: nullable(String),
    purchaseCostPaise: nullable(Number),
    condition: { ...oneOf(ASSET_CONDITION), default: "NEW" },
    status: { ...oneOf(["AVAILABLE", "ASSIGNED", "IN_REPAIR", "RETIRED"]), default: "AVAILABLE" },
    centreId: ref(false),
    assignedToEmployeeId: ref(false),
    assignedAt: nullable(Date),
    acknowledgedAt: nullable(Date),
    notes: nullable(String),
    history: { type: [new Schema(assetHistory, { _id: false })], default: [] },
  },
  stamped,
);
assetSchema.index({ organizationId: 1, assetTag: 1 }, { unique: true });
assetSchema.index({ assignedToEmployeeId: 1 });
assetSchema.index({ organizationId: 1, status: 1 });

export const TICKET_CATEGORY = ["HR_QUERY", "PAYROLL", "LEAVE_ATTENDANCE", "IT_SUPPORT", "ASSET", "FACILITIES", "OTHER"] as const;
export const TICKET_PRIORITY = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export const TICKET_STATUS = ["OPEN", "IN_PROGRESS", "WAITING", "RESOLVED", "CLOSED"] as const;

const ticketComment = { id, authorUserId: ref(), authorName: str(), authorIsAgent: { type: Boolean, default: false }, body: str(), internal: { type: Boolean, default: false }, at: { type: Date, required: true } };

export const ticketSchema = new Schema(
  {
    _id: id,
    organizationId: ref(),
    number: { type: Number, required: true },
    subject: str(),
    description: str(),
    category: { ...oneOf(TICKET_CATEGORY), default: "OTHER" },
    priority: { ...oneOf(TICKET_PRIORITY), default: "MEDIUM" },
    status: { ...oneOf(TICKET_STATUS), default: "OPEN" },
    requesterEmployeeId: ref(false),
    requesterUserId: ref(),
    assigneeUserId: ref(false),
    assigneeName: nullable(String),
    dueAt: { type: Date, required: true },
    firstResponseAt: nullable(Date),
    resolvedAt: nullable(Date),
    closedAt: nullable(Date),
    comments: { type: [new Schema(ticketComment, { _id: false })], default: [] },
  },
  stamped,
);
ticketSchema.index({ organizationId: 1, number: 1 }, { unique: true });
ticketSchema.index({ requesterUserId: 1, createdAt: -1 });
ticketSchema.index({ organizationId: 1, status: 1, dueAt: 1 });
ticketSchema.index({ assigneeUserId: 1, status: 1 });