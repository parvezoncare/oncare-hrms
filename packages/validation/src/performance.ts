import { z } from "zod";
import { idSchema, optionalText, paginationSchema, requiredText } from "./common";
import { isoDateSchema } from "./employee";

const rating = z.coerce.number({ error: "Choose a rating" }).int("Choose a rating from 1 to 5").min(1, "Choose a rating from 1 to 5").max(5, "Choose a rating from 1 to 5");

export const performanceCycleInputSchema = z
  .object({ name: requiredText(80), startDate: isoDateSchema, endDate: isoDateSchema })
  .refine((v) => v.endDate >= v.startDate, { message: "The end date cannot be before the start date", path: ["endDate"] });
export type PerformanceCycleInput = z.infer<typeof performanceCycleInputSchema>;

export const performanceGoalInputSchema = z.object({
  title: requiredText(120),
  description: optionalText(1000),
  weight: z.coerce.number({ error: "Enter the weight" }).int("Use a whole percentage").min(1, "At least 1%").max(100, "At most 100%"),
  progress: z.coerce.number().int().min(0).max(100).default(0),
});
export type PerformanceGoalInput = z.infer<typeof performanceGoalInputSchema>;

export const performanceSelfSubmitSchema = z.object({
  goals: z.array(z.object({ id: idSchema, selfRating: rating, selfComment: optionalText(1000) })).min(1, "Add at least one goal"),
  comment: optionalText(2000),
});
export type PerformanceSelfSubmit = z.infer<typeof performanceSelfSubmitSchema>;

export const performanceManagerSubmitSchema = z.object({
  goals: z.array(z.object({ id: idSchema, managerRating: rating, managerComment: optionalText(1000) })).min(1),
  rating,
  comment: requiredText(2000),
});
export type PerformanceManagerSubmit = z.infer<typeof performanceManagerSubmitSchema>;

export const performanceReviewListQuerySchema = paginationSchema.extend({
  status: z.enum(["SELF_PENDING", "MANAGER_PENDING", "COMPLETED"]).optional(),
  search: z.string().trim().max(60).optional(),
});