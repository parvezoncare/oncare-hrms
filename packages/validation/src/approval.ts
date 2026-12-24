import { z } from "zod";
import { paginationSchema } from "./common";

export const approvalKinds = ["LEAVE", "COMP_OFF", "ENCASHMENT", "REGULARIZATION", "SEPARATION", "EXPENSE"] as const;
export const MAX_APPROVAL_STEPS = 5;

/**
 * Who has to approve a kind of request, in order. A step can be the person's reporting manager
 * (or anyone whose access covers them, or their named approver), the manager's manager, or anyone
 * holding a role. `minDays` makes a step apply only to longer requests (0 means always).
 */
export const approvalPolicyInputSchema = z
  .object({
    steps: z
      .array(
        z.object({
          approver: z.enum(["MANAGER", "SKIP_LEVEL", "ROLE"]),
          roleKey: z.string().trim().max(60).nullish().transform((v) => v || null),
          /** Days for leave and the like; rupees for expense claims. */
          minDays: z.coerce.number().min(0).max(10_000_000).default(0),
        }),
      )
      .max(MAX_APPROVAL_STEPS, `At most ${MAX_APPROVAL_STEPS} steps`),
  })
  .superRefine((v, ctx) => {
    v.steps.forEach((s, i) => {
      if (s.approver === "ROLE" && !s.roleKey) ctx.addIssue({ code: "custom", path: ["steps", i, "roleKey"], message: "Choose the role that approves this step" });
    });
    // Step 1 always applies: a request must always have someone to decide it.
    if (v.steps.length && v.steps[0]!.minDays > 0) ctx.addIssue({ code: "custom", path: ["steps", 0, "minDays"], message: "The first step must apply to every request" });
  });
export type ApprovalPolicyInput = z.infer<typeof approvalPolicyInputSchema>;

export const approvalKindParamSchema = z.enum(approvalKinds);

export const notificationListQuerySchema = paginationSchema.extend({ unread: z.enum(["true", "false"]).transform((v) => v === "true").optional() });