import { z } from "zod";
import { optionalText } from "./common";

const flag = z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]);

// Keep this list in sync with BGV_CHECK_CODES in @peopleos/business-rules (validation cannot
// depend on business-rules, since business-rules already depends on this package).
export const BGV_CHECK_CODES = [
  "PAN",
  "AADHAAR",
  "PERSONAL_EMAIL",
  "PERSONAL_MOBILE",
  "ADDRESS_PROOF",
  "EDUCATION_CERTIFICATE",
  "OTHER_EDUCATION_CERTIFICATES",
  "PREVIOUS_EMPLOYMENT_LETTER",
  "LAST_3_MONTHS_PAYSLIPS",
  "BANK_PROOF",
  "POLICE_VERIFICATION",
  "REFERENCE_1",
  "REFERENCE_2",
] as const;

export const bgvCheckTypeSchema = z.enum(BGV_CHECK_CODES);

export const bgvConsentSchema = z.object({
  consent: flag.refine((v) => v === true, "You need to give consent first"),
});

/** The text fields sent along with an item, with or without a file. */
export const bgvSubmitSchema = z.object({
  checkType: bgvCheckTypeSchema,
  value: optionalText(300),
  notApplicable: flag.default(false),
});
export type BgvSubmitInput = z.infer<typeof bgvSubmitSchema>;

export const bgvVerifySchema = z
  .object({ status: z.enum(["VERIFIED", "REJECTED", "WAIVED"]), remarks: optionalText(300) })
  .superRefine((v, ctx) => {
    if (v.status === "REJECTED" && !v.remarks) ctx.addIssue({ code: "custom", path: ["remarks"], message: "Say what is wrong with it" });
  });
export type BgvVerifyInput = z.infer<typeof bgvVerifySchema>;

export const bgvStatusFilterSchema = z.enum(["NOT_STARTED", "WAITING_FOR_HR", "NEEDS_CORRECTION", "FULLY_VERIFIED"]).optional();
