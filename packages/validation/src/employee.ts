import { z } from "zod";
import { EMPLOYMENT_TYPES, EMPLOYEE_STATUSES, GENDERS, MARITAL_STATUSES } from "@peopleos/shared-types";
import { emailSchema } from "./auth";
import { customFieldValuesSchema, idSchema, optionalText, paginationSchema, requiredText } from "./common";

// ---------------------------------------------------------------- Verhoeff (Aadhaar checksum)

const D = [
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
] as const;
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
] as const;
const INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9] as const;

export function verhoeffCheckDigit(base: string): number {
  let c = 0;
  const digits = base.split("").reverse().map(Number);
  digits.forEach((n, i) => {
    c = D[c]![P[(i + 1) % 8]![n]!]!;
  });
  return INV[c]!;
}

export function verhoeffValid(num: string): boolean {
  let c = 0;
  num
    .split("")
    .reverse()
    .map(Number)
    .forEach((n, i) => {
      c = D[c]![P[i % 8]![n]!]!;
    });
  return c === 0;
}

// ------------------------------------------------------------------------ field rules

const digitsOnly = (v: string) => v.replace(/[\s-]/g, "");

/** Indian mobile number. Accepts +91 / 0 prefixes and spaces; stored as 10 digits. */
export const mobileSchema = z
  .string()
  .trim()
  .transform((v) => digitsOnly(v).replace(/^(\+?91|0)(?=\d{10}$)/, ""))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"));

export const aadhaarSchema = z
  .string()
  .trim()
  .transform(digitsOnly)
  .pipe(
    z
      .string()
      .regex(/^[2-9]\d{11}$/, "Aadhaar must be 12 digits")
      .refine(verhoeffValid, "This Aadhaar number is not valid"),
  );

export const panSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "Invalid PAN format"));

export const ifscSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid IFSC code"));

export const bankAccountSchema = z
  .string()
  .trim()
  .transform(digitsOnly)
  .pipe(z.string().regex(/^\d{9,18}$/, "Account number must be 9 to 18 digits"));

export const uanSchema = z.string().trim().transform(digitsOnly).pipe(z.string().regex(/^\d{12}$/, "UAN must be 12 digits"));
export const esiSchema = z.string().trim().transform(digitsOnly).pipe(z.string().regex(/^(\d{10}|\d{17})$/, "ESI number must be 10 or 17 digits"));

/** Calendar date as YYYY-MM-DD. Kept as a string on the wire; the API converts to a date. */
export const isoDateSchema = z
  .string({ error: "Required" })
  .trim()
  .min(1, "Required")
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Enter a real date");

const optionalDate = isoDateSchema.or(z.literal("")).nullish().transform((v) => (v ? v : null));
const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.union([z.enum(values), z.literal("")]).nullish().transform((v) => (v ? (v as T[number]) : null));
const optionalOf = <T extends z.ZodType>(schema: T) =>
  z.union([z.literal(""), schema]).nullish().transform((v) => (v === "" || v === undefined ? null : v)) as z.ZodType<z.output<T> | null>;

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

export function ageOn(dateOfBirth: string, on: Date = new Date()): number {
  const dob = new Date(`${dateOfBirth}T00:00:00Z`);
  let age = on.getUTCFullYear() - dob.getUTCFullYear();
  const beforeBirthday = on.getUTCMonth() < dob.getUTCMonth() || (on.getUTCMonth() === dob.getUTCMonth() && on.getUTCDate() < dob.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

export const MIN_WORKING_AGE = 18;

// -------------------------------------------------------------------- employee records

/** Fields every employee must have from day one. Everything else can be completed later. */
const personal = {
  firstName: requiredText(60),
  lastName: requiredText(60),
  gender: z.enum(GENDERS, { error: "Select a gender" }),
  dateOfBirth: isoDateSchema.refine((v) => ageOn(v) >= MIN_WORKING_AGE, `Employee must be at least ${MIN_WORKING_AGE} years old`),
  mobile: mobileSchema,
};

const optionalProfile = {
  maritalStatus: optionalEnum(MARITAL_STATUSES),
  bloodGroup: optionalEnum(BLOOD_GROUPS),
  alternateMobile: optionalOf(mobileSchema),
  workEmail: optionalOf(emailSchema),
  personalEmail: optionalOf(emailSchema),
  currentAddress: optionalText(300),
  permanentAddress: optionalText(300),
  emergencyContactName: optionalText(100),
  emergencyContactRelation: optionalText(50),
  emergencyContactPhone: optionalOf(mobileSchema),
};

/** Statutory and bank details are collected at hiring or during onboarding and are needed before payroll. */
const sensitive = {
  pan: optionalOf(panSchema),
  aadhaar: optionalOf(aadhaarSchema),
  uan: optionalOf(uanSchema),
  esiNumber: optionalOf(esiSchema),
  bankName: optionalText(100),
  bankAccountHolder: optionalText(100),
  bankAccountNumber: optionalOf(bankAccountSchema),
  bankIfsc: optionalOf(ifscSchema),
};

const emergencyAllOrNone = (v: { emergencyContactName?: string | null; emergencyContactRelation?: string | null; emergencyContactPhone?: string | null }, ctx: z.RefinementCtx) => {
  const filled = [v.emergencyContactName, v.emergencyContactRelation, v.emergencyContactPhone].filter(Boolean).length;
  if (filled > 0 && filled < 3) ctx.addIssue({ code: "custom", path: ["emergencyContactName"], message: "Enter the emergency contact's name, relation and phone together" });
};
const bankAllOrNone = (v: { bankAccountNumber?: string | null; bankIfsc?: string | null }, ctx: z.RefinementCtx) => {
  if (!!v.bankAccountNumber !== !!v.bankIfsc) ctx.addIssue({ code: "custom", path: ["bankIfsc"], message: "Enter the account number and IFSC together" });
};

const employmentTerms = {
  centreId: idSchema,
  departmentId: idSchema,
  designationId: idSchema,
  employmentType: z.enum(EMPLOYMENT_TYPES, { error: "Select an employment type" }),
  reportingManagerId: idSchema.nullish().transform((v) => v ?? null),
};

export const employeeCreateSchema = z
  .object({
    ...personal,
    ...optionalProfile,
    ...sensitive,
    ...employmentTerms,
    dateOfJoining: isoDateSchema,
    probationEndDate: optionalDate,
    customFields: customFieldValuesSchema,
  })
  .superRefine((v, ctx) => {
    emergencyAllOrNone(v, ctx);
    bankAllOrNone(v, ctx);
    if (v.dateOfJoining < v.dateOfBirth) ctx.addIssue({ code: "custom", path: ["dateOfJoining"], message: "Joining date cannot be before the date of birth" });
    if (v.probationEndDate && v.probationEndDate < v.dateOfJoining) ctx.addIssue({ code: "custom", path: ["probationEndDate"], message: "Probation cannot end before joining" });
  });
export type EmployeeCreateInput = z.infer<typeof employeeCreateSchema>;

/**
 * One row of a bulk import. Unlike hiring, gender, date of birth, mobile and joining date may be
 * blank: people brought over from the old system start with an incomplete profile, and HR completes
 * it by importing the old system's export again (rows are matched by employee code).
 */
export const employeeImportRowSchema = z
  .object({
    firstName: personal.firstName,
    lastName: personal.lastName,
    gender: optionalEnum(GENDERS),
    dateOfBirth: optionalOf(personal.dateOfBirth),
    mobile: optionalOf(mobileSchema),
    ...optionalProfile,
    ...sensitive,
    ...employmentTerms,
    dateOfJoining: optionalDate,
    probationEndDate: optionalDate,
    customFields: customFieldValuesSchema,
  })
  .superRefine((v, ctx) => {
    emergencyAllOrNone(v, ctx);
    bankAllOrNone(v, ctx);
    if (v.dateOfJoining && v.dateOfBirth && v.dateOfJoining < v.dateOfBirth) ctx.addIssue({ code: "custom", path: ["dateOfJoining"], message: "Joining date cannot be before the date of birth" });
    if (v.probationEndDate && v.dateOfJoining && v.probationEndDate < v.dateOfJoining) ctx.addIssue({ code: "custom", path: ["probationEndDate"], message: "Probation cannot end before joining" });
  });
export type EmployeeImportRowInput = z.infer<typeof employeeImportRowSchema>;
/**
 * Update replaces personal and contact details. Sensitive fields are replace-only: leave them
 * blank to keep the stored value. Employment terms change through a transfer so history is kept.
 */
export const employeeUpdateSchema = z
  .object({
    ...personal,
    ...optionalProfile,
    ...sensitive,
    probationEndDate: optionalDate,
    confirmationDate: optionalDate,
    customFields: customFieldValuesSchema,
    /** Left out means unchanged; blank or null means the reporting manager decides. */
    leaveApproverId: z.union([z.literal(""), idSchema]).nullish().transform((v) => (v === undefined ? undefined : v || null)),
  })
  .superRefine((v, ctx) => {
    emergencyAllOrNone(v, ctx);
    bankAllOrNone(v, ctx);
  });
export type EmployeeUpdateInput = z.infer<typeof employeeUpdateSchema>;

export const employeeTransferSchema = z.object({
  effectiveFrom: isoDateSchema,
  ...employmentTerms,
  reason: optionalText(200),
});
export type EmployeeTransferInput = z.infer<typeof employeeTransferSchema>;

export const employeeListQuerySchema = paginationSchema.extend({
  centreId: idSchema.optional(),
  departmentId: idSchema.optional(),
  status: z.enum(EMPLOYEE_STATUSES).optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
});
export type EmployeeListQuery = z.infer<typeof employeeListQuerySchema>;

export const employeeStatusSchema = z.object({ status: z.enum(["ACTIVE", "ARCHIVED"]) });

export const createLoginSchema = z.object({ sendInvite: z.boolean().default(true) });

/** Bulk import: the CSV text plus whether to only check it (preview) or also save the valid rows. */
export const employeeImportSchema = z.object({ csv: z.string().min(1, "Choose a file").max(900_000, "The file is too large"), dryRun: z.boolean().default(true) });
export type EmployeeImportInput = z.infer<typeof employeeImportSchema>;

export const orgChartQuerySchema = z.object({ centreId: idSchema.optional() });

// ------------------------------------------------------------------- joining form

/**
 * What a new joiner must have filled in before they can submit their joining form. It is stricter
 * than a plain employee record: HR needs the address, an emergency contact and the bank and tax
 * numbers before payroll can include them.
 */
export const joiningDetailsSchema = z
  .object({
    ...personal,
    maritalStatus: optionalProfile.maritalStatus,
    bloodGroup: optionalProfile.bloodGroup,
    alternateMobile: optionalProfile.alternateMobile,
    personalEmail: emailSchema,
    currentAddress: requiredText(300),
    permanentAddress: optionalText(300),
    emergencyContactName: requiredText(100),
    emergencyContactRelation: requiredText(50),
    emergencyContactPhone: mobileSchema,
    pan: panSchema,
    aadhaar: aadhaarSchema,
    bankName: requiredText(100),
    bankAccountHolder: requiredText(100),
    bankAccountNumber: bankAccountSchema,
    bankIfsc: ifscSchema,
  });
export type JoiningDetailsInput = z.infer<typeof joiningDetailsSchema>;

/** A draft save: any of the known fields, as text. Checked properly only when the form is submitted. */
export const joiningDraftSchema = z.record(z.string().max(60), z.string().max(400)).default({});

/** HR sends a joining form to a new joiner, with what is already decided about the job. */
export const joiningInviteSchema = z.object({
  name: requiredText(120),
  email: emailSchema,
  mobile: optionalOf(mobileSchema),
  ...employmentTerms,
  dateOfJoining: isoDateSchema,
});
export type JoiningInviteInput = z.infer<typeof joiningInviteSchema>;

export const joiningDocumentDecisionSchema = z
  .object({ status: z.enum(["APPROVED", "REJECTED"]), reason: optionalText(300) })
  .superRefine((v, ctx) => {
    if (v.status === "REJECTED" && !v.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "Say what is wrong with it" });
  });
export const joiningSendBackSchema = z.object({ note: requiredText(500) });
/** HR creates the employee: the official email is where the sign-in is sent on the joining day. */
export const joiningConvertSchema = z.object({ workEmail: emailSchema });