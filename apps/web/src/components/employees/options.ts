export const GENDER_OPTIONS = [
  { value: "MALE", label: "Male" },
  { value: "FEMALE", label: "Female" },
  { value: "OTHER", label: "Other" },
];

export const MARITAL_OPTIONS = [
  { value: "SINGLE", label: "Single" },
  { value: "MARRIED", label: "Married" },
  { value: "DIVORCED", label: "Divorced" },
  { value: "WIDOWED", label: "Widowed" },
];

export const BLOOD_GROUP_OPTIONS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((v) => ({ value: v, label: v }));

export const EMPLOYMENT_TYPE_OPTIONS = [
  { value: "FULL_TIME", label: "Full time" },
  { value: "PART_TIME", label: "Part time" },
  { value: "CONTRACT", label: "Contract" },
  { value: "INTERN", label: "Intern" },
  { value: "CONSULTANT", label: "Consultant" },
];

export const EMPLOYMENT_TYPE_LABEL: Record<string, string> = Object.fromEntries(EMPLOYMENT_TYPE_OPTIONS.map((o) => [o.value, o.label]));

export const STATUS_LABEL: Record<string, { label: string; tone: "success" | "neutral" | "warning" | "info" }> = {
  ACTIVE: { label: "Active", tone: "success" },
  PRE_JOINING: { label: "Pre-joining", tone: "info" },
  ON_NOTICE: { label: "On notice", tone: "warning" },
  EXITED: { label: "Exited", tone: "neutral" },
  ARCHIVED: { label: "Archived", tone: "neutral" },
};

export const fullName = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;

/** Server error codes that belong to a specific form field. */
export const ERROR_CODE_FIELD: Record<string, string> = {
  EMAIL_IN_USE: "workEmail",
  PAN_IN_USE: "pan",
  AADHAAR_IN_USE: "aadhaar",
  MANAGER_NOT_FOUND: "reportingManagerId",
  MANAGER_CYCLE: "reportingManagerId",
  MANAGER_IS_SELF: "reportingManagerId",
  MANAGER_INACTIVE: "reportingManagerId",
  DEPARTMENT_NOT_IN_CENTRE: "departmentId",
  POST_NOT_IN_DEPARTMENT: "designationId",
  TRANSFER_DATE_INVALID: "effectiveFrom",
};
