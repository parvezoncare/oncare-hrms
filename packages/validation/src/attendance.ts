import { z } from "zod";
import { idSchema, paginationSchema, requiredText } from "./common";
import { isoDateSchema } from "./employee";

const time = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use the 24-hour format HH:MM");

export const monthSchema = z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use the format YYYY-MM");

/** A punch from a phone or browser. The server decides IN or OUT and uses its own clock. */
export const punchSchema = z.object({
  latitude: z.number().min(-90).max(90).nullish(),
  longitude: z.number().min(-180).max(180).nullish(),
  /** Reported accuracy of the position, in metres. */
  accuracy: z.number().min(0).max(100_000).nullish(),
  /**
   * A readable name for the spot ("MG Road, Bengaluru"), looked up on the phone from the position.
   * It is shown beside the punch in the history. The coordinates, not this text, are what counts.
   */
  place: z
    .string()
    .trim()
    .max(160)
    .nullish()
    .transform((v) => v || null),
  source: z.enum(["WEB", "MOBILE"]).default("WEB"),
  /** A small JPEG as a data URL, for centres that require a selfie with each punch. */
  selfie: z
    .string()
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, "The selfie must be a JPEG image")
    .max(450_000, "The selfie is too large")
    .nullish(),
});
export type PunchInput = z.infer<typeof punchSchema>;

export const monthQuerySchema = z.object({ month: monthSchema.optional() });

export const attendanceDayStatuses = ["PRESENT", "HALF_DAY", "ABSENT", "WEEKLY_OFF", "HOLIDAY", "LEAVE"] as const;

export const teamQuerySchema = paginationSchema.extend({
  date: isoDateSchema.optional(),
  centreId: idSchema.optional(),
  status: z.enum([...attendanceDayStatuses, "NOT_MARKED"]).optional(),
});
export type TeamQuery = z.infer<typeof teamQuerySchema>;

/** HR entering or correcting a day by hand. A reason is mandatory and goes to the audit log. */
export const manualDaySchema = z
  .object({
    status: z.enum(attendanceDayStatuses),
    inTime: z.union([time, z.literal("")]).nullish().transform((v) => v || null),
    outTime: z.union([time, z.literal("")]).nullish().transform((v) => v || null),
    reason: requiredText(300),
  })
  .superRefine((v, ctx) => {
    if (v.inTime && v.outTime && v.outTime <= v.inTime) ctx.addIssue({ code: "custom", path: ["outTime"], message: "Out time must be after in time" });
    if (v.outTime && !v.inTime) ctx.addIssue({ code: "custom", path: ["inTime"], message: "Enter the in time as well" });
  });
export type ManualDayInput = z.infer<typeof manualDaySchema>;

export const dateParamSchema = isoDateSchema;

export const holidayInputSchema = z.object({
  date: isoDateSchema,
  name: requiredText(100),
  type: z.enum(["PUBLIC", "OPTIONAL"]).default("PUBLIC"),
  /** Centres this holiday applies to. Empty means every centre. */
  centreIds: z.array(idSchema).max(50).default([]),
});
export type HolidayInput = z.infer<typeof holidayInputSchema>;

export const holidayQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  centreId: idSchema.optional(),
});
