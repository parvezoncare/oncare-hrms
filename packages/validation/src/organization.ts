import { z } from "zod";
import { CENTRE_TYPES } from "@peopleos/shared-types";
import { codeSchema, optionalText, requiredText, idSchema, paginationSchema, booleanQuery } from "./common";

const pan = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "Invalid PAN format");
const tan = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{4}[0-9]{5}[A-Z]$/, "Invalid TAN format");
const gstin = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "Invalid GSTIN format");
const pincode = z.string().trim().regex(/^[1-9][0-9]{5}$/, "Enter a 6-digit PIN code");

const optionalOf = <T extends z.ZodType>(schema: T) =>
  z
    .union([z.literal(""), schema])
    .nullish()
    .transform((v) => (v === "" || v === undefined ? null : v)) as z.ZodType<z.output<T> | null>;

export const organizationUpdateSchema = z.object({
  name: requiredText(120),
  legalName: optionalText(200),
  timezone: z.string().trim().min(1).max(64).default("Asia/Kolkata"),
  fiscalYearStartMonth: z.number().int().min(1).max(12).default(4),
  brandColor: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, "Use a hex colour like #7126D9")
    .default("#7126D9"),
  // Statutory identity of the company (used by payroll and statutory filings).
  pan: optionalOf(pan),
  tan: optionalOf(tan),
  gstin: optionalOf(gstin),
  cin: optionalText(25),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(80),
  state: optionalText(80),
  postalCode: optionalOf(pincode),
});
export type OrganizationUpdateInput = z.infer<typeof organizationUpdateSchema>;

export const legalEntityInputSchema = z.object({
  code: codeSchema,
  name: requiredText(120),
  legalName: requiredText(200),
  pan: optionalOf(pan),
  tan: optionalOf(tan),
  gstin: optionalOf(gstin),
  cin: optionalText(25),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(80),
  state: optionalText(80),
  postalCode: optionalOf(pincode),
});
export type LegalEntityInput = z.infer<typeof legalEntityInputSchema>;

export const centreInputSchema = z.object({
  code: codeSchema,
  name: requiredText(120),
  type: z.enum(CENTRE_TYPES).default("HOSPITAL"),
  /** Optional: Oncare is a single company, so omitted means "the company". */
  legalEntityId: idSchema.optional(),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(80),
  state: optionalText(80),
  postalCode: optionalOf(pincode),
  timezone: z.string().trim().min(1).max(64).default("Asia/Kolkata"),
});
export type CentreInput = z.infer<typeof centreInputSchema>;

export const departmentInputSchema = z.object({
  centreId: idSchema,
  code: codeSchema,
  name: requiredText(120),
  parentId: idSchema.nullish().transform((v) => v ?? null),
});
export type DepartmentInput = z.infer<typeof departmentInputSchema>;

export const designationInputSchema = z.object({
  departmentId: idSchema,
  code: codeSchema,
  name: requiredText(120),
  level: z.number().int().min(0).max(50).default(0),
});
export type DesignationInput = z.infer<typeof designationInputSchema>;

export const copyDepartmentsSchema = z.object({
  sourceCentreId: idSchema,
  includeDesignations: z.boolean().default(true),
});
export type CopyDepartmentsInput = z.infer<typeof copyDepartmentsSchema>;

export const listQuerySchema = paginationSchema.extend({
  isActive: booleanQuery,
});
export type ListQuery = z.infer<typeof listQuerySchema>;

export const setActiveSchema = z.object({ isActive: z.boolean() });
