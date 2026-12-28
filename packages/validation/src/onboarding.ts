import { z } from "zod";
import { idSchema, optionalText, paginationSchema, requiredText } from "./common";

export const ONBOARDING_ASSIGNEES = ["HR", "MANAGER", "EMPLOYEE", "IT", "FINANCE"] as const;

export const onboardingTemplateInputSchema = z.object({
  name: requiredText(80),
  description: optionalText(300),
  tasks: z
    .array(
      z.object({
        title: requiredText(120),
        description: optionalText(500),
        assignee: z.enum(ONBOARDING_ASSIGNEES),
        /** Days after joining that the task is due. Negative for before joining. */
        dueDays: z.coerce.number({ error: "Enter the days" }).int("Use whole days").min(-30, "At most 30 days before").max(365, "At most 365 days after"),
      }),
    )
    .min(1, "Add at least one task")
    .max(40, "At most 40 tasks"),
});
export type OnboardingTemplateInput = z.infer<typeof onboardingTemplateInputSchema>;

export const onboardingStartSchema = z.object({ employeeId: idSchema, templateId: idSchema });
export const onboardingTaskSchema = z.object({ done: z.boolean(), note: optionalText(300) });
export const onboardingListQuerySchema = paginationSchema.extend({ status: z.enum(["IN_PROGRESS", "COMPLETED"]).optional(), search: z.string().trim().max(60).optional() });