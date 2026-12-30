import { z } from "zod";
import { idSchema, optionalText, paginationSchema, requiredText } from "./common";
import { isoDateSchema } from "./employee";

export const separationTypes = ["RESIGNATION", "TERMINATION", "ABSCONDING"] as const;

/** Confirm someone's probation, or give them more time. */
export const probationActionSchema = z
  .object({
    action: z.enum(["CONFIRM", "EXTEND"]),
    /** The day they are confirmed from; today when left out. */
    date: isoDateSchema.optional(),
    /** The new end of probation, for an extension. */
    extendTo: isoDateSchema.optional(),
    note: optionalText(300),
  })
  .superRefine((v, ctx) => {
    if (v.action === "EXTEND" && !v.extendTo) ctx.addIssue({ code: "custom", path: ["extendTo"], message: "Choose the new end date of probation" });
  });
export type ProbationActionInput = z.infer<typeof probationActionSchema>;

/** An employee giving notice. */
export const resignationSchema = z.object({ lastWorkingDate: isoDateSchema, reason: requiredText(500) });
export type ResignationInput = z.infer<typeof resignationSchema>;

/** HR ending someone's employment (or recording a resignation for them). */
export const separationInitiateSchema = z
  .object({
    employeeId: idSchema,
    type: z.enum(separationTypes),
    /** Not needed for absconding: the last working day is the day HR records it. */
    lastWorkingDate: isoDateSchema.optional(),
    reason: requiredText(500),
  })
  .superRefine((v, ctx) => {
    if (v.type !== "ABSCONDING" && !v.lastWorkingDate) ctx.addIssue({ code: "custom", path: ["lastWorkingDate"], message: "Choose the last working day" });
  });
export type SeparationInitiateInput = z.infer<typeof separationInitiateSchema>;

export const checklistToggleSchema = z.object({ done: z.boolean(), note: optionalText(200) });
export const separationCompleteSchema = z.object({
  /** Close the exit even though some checklist items are open. */
  force: z.boolean().default(false),
  settlementNote: optionalText(500),
});
export type SeparationCompleteInput = z.infer<typeof separationCompleteSchema>;

export const separationListQuerySchema = paginationSchema.extend({
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED", "COMPLETED"]).optional(),
});
export const probationQuerySchema = z.object({ withinDays: z.coerce.number().int().min(0).max(365).default(60) });

export const letterTemplateInputSchema = z.object({ body: z.string().trim().min(20, "A letter needs some wording").max(8000, "Keep the letter under 8,000 characters") });
export const letterKeySchema = z.enum(["OFFER", "APPOINTMENT", "CONFIRMATION", "EXPERIENCE", "RELIEVING"]);
export type LetterKey = z.infer<typeof letterKeySchema>;