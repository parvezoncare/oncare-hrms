import { z } from "zod";
import { codeSchema, idSchema, optionalText, paginationSchema, requiredText } from "./common";
import { isoDateSchema } from "./employee";

/** A checkbox or a "true"/"false" form choice. */
const flag = z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]);
/** Optional value where a blank form field means "none". */
const blankToNull = <T extends z.ZodType>(schema: T) =>
  z
    .union([z.literal(""), schema])
    .nullish()
    .transform((v) => (v === "" || v === undefined || v === null ? null : v)) as unknown as z.ZodType<z.output<T> | null, unknown>;

export const leaveTypeInputSchema = z.object({
  code: codeSchema,
  name: requiredText(60),
  description: optionalText(300),
  paid: flag.default(true),
  /** No balance limit (loss of pay). */
  unlimited: flag.default(false),
  daysPerYear: z.coerce.number().min(0).max(365).multipleOf(0.5, "Use whole or half days").default(0),
  accrual: z.enum(["YEARLY", "MONTHLY"]).default("YEARLY"),
  carryForwardMax: z.coerce.number().min(0).max(365).multipleOf(0.5, "Use whole or half days").default(0),
  allowHalfDay: flag.default(true),
  maxConsecutiveDays: blankToNull(z.coerce.number().int().min(1).max(365)),
  gender: blankToNull(z.enum(["MALE", "FEMALE"])),
  kind: z.enum(["REGULAR", "COMP_OFF", "WFH"]).default("REGULAR"),
  /** Weekly offs and holidays inside the dates count as leave days. */
  countHolidays: flag.default(false),
  encashable: flag.default(false),
  maxEncashDays: z.coerce.number().min(0).max(365).multipleOf(0.5, "Use whole or half days").default(0),
});
export type LeaveTypeInput = z.infer<typeof leaveTypeInputSchema>;

export const leaveApplySchema = z
  .object({
    leaveTypeId: idSchema,
    fromDate: isoDateSchema,
    toDate: isoDateSchema,
    halfDay: blankToNull(z.enum(["FIRST", "SECOND"])),
    reason: requiredText(500),
  })
  .superRefine((v, ctx) => {
    if (v.toDate < v.fromDate) ctx.addIssue({ code: "custom", path: ["toDate"], message: "The last day cannot be before the first day" });
    if (v.halfDay && v.fromDate !== v.toDate) ctx.addIssue({ code: "custom", path: ["halfDay"], message: "A half day applies to a single date" });
  });
export type LeaveApplyInput = z.infer<typeof leaveApplySchema>;

/** A claim for a day off in return for working on a weekly off or a holiday. */
export const compOffClaimSchema = z.object({
  workedDate: isoDateSchema,
  halfDay: flag.default(false),
  reason: requiredText(500),
});
export type CompOffClaimInput = z.infer<typeof compOffClaimSchema>;
/** A request to turn leave days into pay. */
export const encashmentSchema = z.object({
  leaveTypeId: idSchema,
  days: z.coerce.number().min(0.5).max(365).multipleOf(0.5, "Use whole or half days"),
  reason: requiredText(500),
});
export type EncashmentInput = z.infer<typeof encashmentSchema>;
/** Approve or reject. A rejection must say why. */
export const decisionSchema = z
  .object({ decision: z.enum(["APPROVE", "REJECT"]), note: optionalText(300) })
  .superRefine((v, ctx) => {
    if (v.decision === "REJECT" && !v.note) ctx.addIssue({ code: "custom", path: ["note"], message: "Say why you are rejecting it" });
  });
export type DecisionInput = z.infer<typeof decisionSchema>;

export const leaveAdjustmentSchema = z.object({
  employeeId: idSchema,
  leaveTypeId: idSchema,
  days: z.coerce.number().min(-365).max(365).multipleOf(0.5, "Use whole or half days").refine((v) => v !== 0, "Enter the days to add or remove"),
  note: requiredText(200),
});
export type LeaveAdjustmentInput = z.infer<typeof leaveAdjustmentSchema>;

export const requestStatuses = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"] as const;

export const leaveListQuerySchema = paginationSchema.extend({
  status: z.enum(requestStatuses).optional(),
  employeeId: idSchema.optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export const leaveBalanceQuerySchema = z.object({ employeeId: idSchema.optional() });

const time = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use the 24-hour format HH:MM");

/** An employee asking for one attendance day to be corrected. */
export const regularizationInputSchema = z
  .object({
    date: isoDateSchema,
    status: z.enum(["PRESENT", "HALF_DAY"]),
    inTime: blankToNull(time),
    outTime: blankToNull(time),
    reason: requiredText(300),
  })
  .superRefine((v, ctx) => {
    if (v.inTime && v.outTime && v.outTime <= v.inTime) ctx.addIssue({ code: "custom", path: ["outTime"], message: "Out time must be after in time" });
    if (v.outTime && !v.inTime) ctx.addIssue({ code: "custom", path: ["inTime"], message: "Enter the in time as well" });
  });
export type RegularizationInput = z.infer<typeof regularizationInputSchema>;

export const approvalsQuerySchema = paginationSchema.extend({
  status: z.enum(requestStatuses).default("PENDING"),
  type: z.enum(["LEAVE", "REGULARIZATION", "SEPARATION", "EXPENSE"]).optional(),
});
export type ApprovalsQuery = z.infer<typeof approvalsQuerySchema>;
