/**
 * Background verification (BGV): the thirteen checks, and the format checks that run the
 * moment an employee submits a value, before any human looks at it. Record-level comparisons
 * (does this PAN match the one already on the employee's profile) need the employee row and
 * live in the API service instead, since this package has no database or crypto access.
 */
export const BGV_CHECK_TYPES = [
  { code: "PAN", label: "PAN Card", optional: false, needsAttachment: true },
  { code: "AADHAAR", label: "Aadhaar Card", optional: false, needsAttachment: true },
  { code: "PERSONAL_EMAIL", label: "Personal Email", optional: false, needsAttachment: false },
  { code: "PERSONAL_MOBILE", label: "Personal Mobile", optional: false, needsAttachment: false },
  { code: "ADDRESS_PROOF", label: "Address Proof", optional: false, needsAttachment: true },
  { code: "EDUCATION_CERTIFICATE", label: "Highest Education Certificate", optional: false, needsAttachment: true },
  { code: "OTHER_EDUCATION_CERTIFICATES", label: "Other Education Certificates", optional: true, needsAttachment: true },
  { code: "PREVIOUS_EMPLOYMENT_LETTER", label: "Previous Employment Letter", optional: true, needsAttachment: true },
  { code: "LAST_3_MONTHS_PAYSLIPS", label: "Last 3 Months' Payslips", optional: true, needsAttachment: true },
  { code: "BANK_PROOF", label: "Bank Proof", optional: false, needsAttachment: true },
  { code: "POLICE_VERIFICATION", label: "Police Verification", optional: true, needsAttachment: true },
  { code: "REFERENCE_1", label: "Reference 1", optional: false, needsAttachment: false },
  { code: "REFERENCE_2", label: "Reference 2", optional: false, needsAttachment: false },
] as const;

export type BgvCheckType = (typeof BGV_CHECK_TYPES)[number]["code"];
export const BGV_CHECK_CODES: readonly BgvCheckType[] = BGV_CHECK_TYPES.map((c) => c.code);
export const bgvCheckLabel = (code: string): string => BGV_CHECK_TYPES.find((c) => c.code === code)?.label ?? code;
export const bgvCheckIsOptional = (code: string): boolean => BGV_CHECK_TYPES.find((c) => c.code === code)?.optional ?? false;
export const bgvCheckNeedsAttachment = (code: string): boolean => BGV_CHECK_TYPES.find((c) => c.code === code)?.needsAttachment ?? false;

/** Verhoeff checksum, the algorithm UIDAI uses for Aadhaar numbers. */
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function verhoeffValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let c = 0;
  const reversed = digits.split("").reverse();
  for (let i = 0; i < reversed.length; i++) c = VERHOEFF_D[c]![VERHOEFF_P[i % 8]![Number(reversed[i])]!]!;
  return c === 0;
}

export function isValidPan(pan: string): boolean {
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan) && pan[3] === "P";
}

/** The PAN's 5th letter is meant to be the first letter of the holder's surname. */
export function panSurnameMatches(pan: string, lastName: string): boolean {
  return !!lastName && pan.length === 10 && pan[4] === lastName.trim()[0]?.toUpperCase();
}

export function isValidAadhaar(aadhaar: string): boolean {
  return /^[2-9]\d{11}$/.test(aadhaar) && verhoeffValid(aadhaar);
}

export function isValidIndianMobile(mobile: string): boolean {
  return /^(?:\+91|91)?[6-9]\d{9}$/.test(mobile.replace(/[\s-]/g, ""));
}

export function isValidPersonalEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidIfsc(ifsc: string): boolean {
  return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc);
}

export function isValidBankAccountNumber(account: string): boolean {
  return /^\d{9,18}$/.test(account);
}

export interface BgvFormatCheck {
  valid: boolean;
  reason?: string;
}

/**
 * The format check that runs the moment a value is submitted, independent of anything already
 * on the employee's profile. Checks with no format of their own (certificates, proofs that are
 * just an attachment) always pass here.
 */
export function checkBgvFormat(checkType: string, value: string): BgvFormatCheck {
  const v = value.trim();
  switch (checkType) {
    case "PAN":
      return isValidPan(v.toUpperCase()) ? { valid: true } : { valid: false, reason: "Not a valid PAN (10 characters, 4th letter P for an individual)" };
    case "AADHAAR":
      return isValidAadhaar(v.replace(/\s/g, "")) ? { valid: true } : { valid: false, reason: "Not a valid 12-digit Aadhaar number" };
    case "PERSONAL_EMAIL":
      return isValidPersonalEmail(v) ? { valid: true } : { valid: false, reason: "Not a valid email address" };
    case "PERSONAL_MOBILE":
      return isValidIndianMobile(v) ? { valid: true } : { valid: false, reason: "Not a valid 10-digit Indian mobile number" };
    case "BANK_PROOF": {
      const [ifsc, account] = v.split(/\s+/);
      if (!ifsc || !isValidIfsc(ifsc.toUpperCase())) return { valid: false, reason: "Enter the IFSC code, then the account number, separated by a space" };
      if (!account || !isValidBankAccountNumber(account)) return { valid: false, reason: "The account number should be 9 to 18 digits" };
      return { valid: true };
    }
    case "REFERENCE_1":
    case "REFERENCE_2":
      return /@/.test(v) || /\d{7,}/.test(v.replace(/[\s-]/g, "")) ? { valid: true } : { valid: false, reason: "Give a phone number or an email for this reference" };
    default:
      return { valid: true };
  }
}

export type BgvStatusFilter = "NOT_STARTED" | "WAITING_FOR_HR" | "NEEDS_CORRECTION" | "FULLY_VERIFIED";

/** The one-word status a BGV progress summary resolves to, for HR's filter. */
export function bgvOverallStatus(summary: { total: number; verifiedOrWaived: number; rejected: number; submitted: number }): BgvStatusFilter {
  if (summary.submitted === 0) return "NOT_STARTED";
  if (summary.rejected > 0) return "NEEDS_CORRECTION";
  if (summary.verifiedOrWaived >= summary.total) return "FULLY_VERIFIED";
  return "WAITING_FOR_HR";
}
