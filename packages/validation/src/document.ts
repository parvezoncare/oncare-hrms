import { z } from "zod";
import { idSchema, optionalText, requiredText } from "./common";
import { isoDateSchema } from "./employee";

const flag = z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]);

/** A short code such as AADHAAR_CARD. Stored upper-case. */
const documentCode = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[A-Za-z][A-Za-z0-9_]*$/, "Use letters, numbers and underscores")
  .transform((v) => v.toUpperCase());

export const documentTypeInputSchema = z.object({
  code: documentCode,
  name: requiredText(80),
  required: flag.default(false),
  hasExpiry: flag.default(false),
});
export type DocumentTypeInput = z.infer<typeof documentTypeInputSchema>;

/** The text fields sent along with an uploaded file. */
export const documentUploadSchema = z.object({
  documentTypeId: idSchema,
  title: optionalText(120),
  expiryDate: z.union([z.literal(""), isoDateSchema]).nullish().transform((v) => v || null),
});
export type DocumentUploadInput = z.infer<typeof documentUploadSchema>;

export const documentVerifySchema = z
  .object({ status: z.enum(["VERIFIED", "REJECTED"]), reason: optionalText(300) })
  .superRefine((v, ctx) => {
    if (v.status === "REJECTED" && !v.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "Say what is wrong with it" });
  });
export type DocumentVerifyInput = z.infer<typeof documentVerifySchema>;

export const CUSTOM_FIELD_TYPES = ["TEXT", "NUMBER", "DATE", "SELECT", "CHECKBOX"] as const;

/** Select options typed one per line (or comma separated) in a form, or sent as a list. */
const options = z
  .union([z.array(z.string()), z.string()])
  .default([])
  .transform((v) => [...new Set((Array.isArray(v) ? v : v.split(/[\r\n,]+/)).map((s) => s.trim()).filter(Boolean))].slice(0, 50));

const customFieldFields = z.object({
  label: requiredText(60),
  type: z.enum(CUSTOM_FIELD_TYPES),
  options,
  required: flag.default(false),
  sensitive: flag.default(false),
  section: z.string().trim().min(1).max(60).default("Additional information"),
  helpText: optionalText(200),
  sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
});
const selectNeedsOptions = (v: { type: string; options: string[] }, ctx: z.RefinementCtx) => {
  if (v.type === "SELECT" && v.options.length < 2) ctx.addIssue({ code: "custom", path: ["options"], message: "A dropdown needs at least two choices" });
};

export const customFieldInputSchema = customFieldFields
  .extend({ key: z.string().trim().min(2).max(40).regex(/^[a-z][a-z0-9_]*$/, "Use lower-case letters, numbers and underscores, starting with a letter") })
  .superRefine(selectNeedsOptions);
export type CustomFieldInput = z.infer<typeof customFieldInputSchema>;

/** The key and type of a field never change; the rest can. */
export const customFieldUpdateSchema = customFieldFields.omit({ type: true }).extend({ options });
export type CustomFieldUpdate = z.infer<typeof customFieldUpdateSchema>;
