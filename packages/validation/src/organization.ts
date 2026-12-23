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

/** A latitude or longitude typed into a form (text) or sent as a number; blank means "not set". */
const coordinate = (min: number, max: number) =>
  z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null;
      const n = typeof v === "number" ? v : Number(v.trim());
      if (!Number.isFinite(n) || n < min || n > max) {
        ctx.addIssue({ code: "custom", message: `Enter a number between ${min} and ${max}` });
        return z.NEVER;
      }
      return n;
    });

const timeOfDay = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use the 24-hour format HH:MM");

/** Weekly off days (0 = Sunday ... 6 = Saturday), as a list or as a form choice such as "0,6" or "none". */
const weeklyOffs = z.union([
  z.array(z.number().int().min(0).max(6)).max(7),
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "" || v === "none") return [] as number[];
      const days = v.split(",").map(Number);
      if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
        ctx.addIssue({ code: "custom", message: "Choose a valid weekly off" });
        return z.NEVER;
      }
      return days;
    }),
]);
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
  /** Where the centre is. Set both to turn on the geofence for punches. Blank clears them. */
  latitude: coordinate(-90, 90),
  longitude: coordinate(-180, 180),
  geofenceRadiusM: z.coerce.number().int().min(20, "At least 20 m").max(5000, "At most 5000 m").default(100),
  workStart: timeOfDay.default("09:00"),
  workEnd: timeOfDay.default("18:00"),
  graceMinutes: z.coerce.number().int().min(0).max(180).default(15),
  fullDayMinutes: z.coerce.number().int().min(60, "At least 60").max(960).default(480),
  halfDayMinutes: z.coerce.number().int().min(30, "At least 30").max(960).default(240),
  weeklyOffs: weeklyOffs.default([0]),
  /** Punches at this centre must include a selfie. A form sends "true" or "false". */
  requireSelfie: z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]).default(false),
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
