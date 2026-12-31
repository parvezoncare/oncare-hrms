/**
 * The documents a new joiner uploads on their joining form. `docTypeCode` is the employee document
 * type each one is filed under once HR creates the employee.
 */
export const JOINING_DOCUMENTS = [
  { key: "PHOTO", label: "Passport-size photo", required: true, docTypeCode: "PHOTO" },
  { key: "AADHAAR", label: "Aadhaar card", required: true, docTypeCode: "AADHAAR_CARD" },
  { key: "PAN", label: "PAN card", required: true, docTypeCode: "PAN_CARD" },
  { key: "BANK_PROOF", label: "Bank passbook or cancelled cheque", required: true, docTypeCode: "BANK_PROOF" },
  { key: "EDUCATION", label: "Highest education certificate", required: true, docTypeCode: "EDUCATION_CERTIFICATE" },
  { key: "SIGNED_OFFER", label: "Signed offer letter", required: true, docTypeCode: "OFFER_LETTER" },
  { key: "RESUME", label: "Resume", required: false, docTypeCode: "RESUME" },
  { key: "EXPERIENCE", label: "Experience or relieving letter", required: false, docTypeCode: "EXPERIENCE_LETTER" },
  { key: "OTHER", label: "Any other document", required: false, docTypeCode: "OTHER" },
] as const;
export type JoiningDocumentKey = (typeof JOINING_DOCUMENTS)[number]["key"];

export type JoiningFormStatus = "SENT" | "SUBMITTED" | "CHANGES_REQUESTED" | "CONVERTED" | "CANCELLED";
export type JoiningDocumentStatus = "PENDING" | "APPROVED" | "REJECTED";

/** What the new joiner types: names, dates, addresses, emergency contact. */
export const JOINING_DETAIL_KEYS = [
  "firstName",
  "lastName",
  "gender",
  "dateOfBirth",
  "maritalStatus",
  "bloodGroup",
  "mobile",
  "alternateMobile",
  "personalEmail",
  "currentAddress",
  "permanentAddress",
  "emergencyContactName",
  "emergencyContactRelation",
  "emergencyContactPhone",
] as const;
/** PAN, Aadhaar and bank details, stored encrypted. */
export const JOINING_SENSITIVE_KEYS = ["pan", "aadhaar", "bankName", "bankAccountHolder", "bankAccountNumber", "bankIfsc"] as const;

export interface JoiningDocumentDto {
  key: JoiningDocumentKey;
  label: string;
  required: boolean;
  uploaded: boolean;
  fileName: string | null;
  sizeBytes: number | null;
  status: JoiningDocumentStatus | null;
  reason: string | null;
  uploadedAt: string | null;
}

/** What the new joiner sees on their private link. */
export interface JoiningPublicDto {
  name: string;
  dateOfJoining: string;
  status: JoiningFormStatus;
  /** True while they can still change things (sent, or sent back by HR). */
  canEdit: boolean;
  centre: string | null;
  designation: string | null;
  details: Record<string, string>;
  sensitive: Record<string, string>;
  documents: JoiningDocumentDto[];
  sendBackNote: string | null;
}

export interface JoiningFormListItemDto {
  id: string;
  name: string;
  email: string;
  mobile: string | null;
  status: JoiningFormStatus;
  dateOfJoining: string;
  centre: string | null;
  designation: string | null;
  submittedAt: string | null;
  createdAt: string;
  expiresAt: string;
  docs: { total: number; approved: number; rejected: number; pending: number; missing: number };
  employee: { id: string; employeeCode: string } | null;
}

/** HR's view of one form. */
export interface JoiningFormDetailDto extends JoiningFormListItemDto {
  department: string | null;
  employmentType: string;
  reportingManager: string | null;
  details: Record<string, string>;
  /** Masked unless the caller may read sensitive details. */
  sensitive: Record<string, string>;
  documents: JoiningDocumentDto[];
  sendBackNote: string | null;
  /** HR can create the employee: submitted, and every required document approved. */
  canCreateEmployee: boolean;
  blockers: string[];
}

export interface JoiningInviteResultDto {
  form: JoiningFormListItemDto;
  /** The private link, shown once so HR can copy it when email is not set up. */
  link: string;
  emailed: boolean;
  emailReason: string | null;
}

export interface JoiningConvertResultDto {
  employee: { id: string; employeeCode: string; name: string };
  /** The day the sign-in is emailed to the official address. */
  credentialsOn: string;
}

export interface JoiningActivationResultDto {
  activated: number;
  emailed: number;
  notEmailed: { employeeCode: string; reason: string }[];
}
