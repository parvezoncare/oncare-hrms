import { z } from "zod";
import { codeSchema, idSchema, paginationSchema, requiredText } from "./common";
import { isoDateSchema } from "./employee";

const time = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use the 24-hour format HH:MM");

const shiftFields = z.object({
    code: codeSchema,
    name: requiredText(60),
    /** Blank means every centre. */
    centreId: z.union([z.literal(""), idSchema]).nullish().transform((v) => v || null),
    startTime: time,
    endTime: time,
    graceMinutes: z.coerce.number().int().min(0).max(180).default(15),
    fullDayMinutes: z.coerce.number().int().min(60, "At least 60").max(960).default(480),
    halfDayMinutes: z.coerce.number().int().min(30, "At least 30").max(960).default(240),
});
const shiftRules = (v: { halfDayMinutes: number; fullDayMinutes: number; startTime: string; endTime: string }, ctx: z.RefinementCtx) => {
  if (v.halfDayMinutes > v.fullDayMinutes) ctx.addIssue({ code: "custom", path: ["halfDayMinutes"], message: "A half day cannot need more minutes than a full day" });
  if (v.startTime === v.endTime) ctx.addIssue({ code: "custom", path: ["endTime"], message: "End must differ from start" });
};
export const shiftInputSchema = shiftFields.superRefine(shiftRules);
export const shiftUpdateSchema = shiftFields.omit({ code: true }).superRefine(shiftRules);
export type ShiftInput = z.infer<typeof shiftInputSchema>;

export const shiftListQuerySchema = paginationSchema.extend({ isActive: z.enum(["true", "false"]).transform((v) => v === "true").optional(), centreId: idSchema.optional() });

export const rosterQuerySchema = z.object({ centreId: idSchema, weekStart: isoDateSchema.optional(), search: z.string().trim().max(60).optional() });

/** Each cell is a shift id, "OFF" for a day off, or "DEFAULT" to clear the plan for that day. */
export const rosterUpdateSchema = z.object({
  entries: z
    .array(z.object({ employeeId: idSchema, date: isoDateSchema, value: z.union([z.literal("OFF"), z.literal("DEFAULT"), idSchema]) }))
    .min(1)
    .max(700),
});
export type RosterUpdateInput = z.infer<typeof rosterUpdateSchema>;

export const defaultShiftSchema = z.object({ shiftId: z.union([z.literal(""), idSchema]).nullish().transform((v) => v || null) });
