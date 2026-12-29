import { z } from "zod";
import { monthSchema } from "./attendance";
import { idSchema, optionalText, requiredText } from "./common";
import { isoDateSchema } from "./employee";

const money = (max: number) =>
  z.coerce
    .number({ error: "Enter an amount" })
    .min(0, "The amount cannot be negative")
    .max(max, "That is too large")
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most two decimal places");

const flag = z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]);

/** Monthly pay terms in rupees. */
export const salaryStructureInputSchema = z
  .object({
    effectiveFrom: isoDateSchema,
    basic: money(10_000_000).refine((v) => v > 0, "Basic pay must be more than zero"),
    hra: money(10_000_000).default(0),
    other: money(10_000_000).default(0),
    pfApplicable: flag.default(false),
    esiApplicable: flag.default(false),
    ptApplicable: flag.default(false),
    /** Paid in full regardless of attendance, for example a promoter or founder. */
    payWithoutAttendance: flag.default(false),
    note: optionalText(300),
  })
  .strict();
export type SalaryStructureInput = z.infer<typeof salaryStructureInputSchema>;

export const salaryListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(60).optional(),
  missing: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
});

export const payrollRunInputSchema = z.object({ month: monthSchema });

export const payslipAdjustmentsSchema = z.object({
  adjustments: z
    .array(z.object({ kind: z.enum(["ADD", "DEDUCT"]), label: requiredText(60), amount: money(10_000_000).refine((v) => v > 0, "Enter an amount") }))
    .max(10, "At most 10 adjustments on one payslip"),
  /** Days not paid, to use instead of what attendance says. Blank to go back to attendance. */
  lopDays: z
    .union([z.literal(""), z.null(), z.coerce.number().min(0).max(31)])
    .optional()
    .transform((v) => (v === "" || v === null || v === undefined ? null : v)),
  /** Whether this payout is held for next month's payroll, instead of what joining date implies. Blank to go back to that. */
  hold: z
    .union([z.literal(""), z.null(), z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")])
    .optional()
    .transform((v) => (v === "" || v === null || v === undefined ? null : v)),
});
export type PayslipAdjustmentsInput = z.infer<typeof payslipAdjustmentsSchema>;

export const payrollIdParam = idSchema;