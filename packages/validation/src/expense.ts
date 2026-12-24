import { z } from "zod";
import { codeSchema, idSchema, optionalText, paginationSchema, requiredText } from "./common";
import { isoDateSchema } from "./employee";

/** Rupees with at most two decimals. */
const rupees = z.coerce
  .number({ error: "Enter the amount" })
  .positive("The amount must be more than zero")
  .max(10_000_000, "That is too large for one claim")
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most two decimal places");

/** Sent as form fields together with an optional receipt file. */
export const expenseClaimInputSchema = z.object({
  categoryId: idSchema,
  expenseDate: isoDateSchema,
  amount: rupees,
  description: requiredText(500),
});
export type ExpenseClaimInput = z.infer<typeof expenseClaimInputSchema>;

export const expenseCategoryInputSchema = z.object({
  code: codeSchema,
  name: requiredText(60),
  /** Rupees; blank for no ceiling. */
  maxPerClaim: z
    .union([z.literal(""), z.null(), rupees])
    .optional()
    .transform((v) => (v === "" || v === null || v === undefined ? null : v)),
  requiresReceipt: z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]).default(true),
});
export type ExpenseCategoryInput = z.infer<typeof expenseCategoryInputSchema>;

export const expensePaySchema = z.object({ reference: optionalText(100) });
export const expenseListQuerySchema = paginationSchema.extend({
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED", "PAID"]).optional(),
});