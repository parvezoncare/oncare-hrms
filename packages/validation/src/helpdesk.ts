import { z } from "zod";
import { idSchema, paginationSchema, requiredText } from "./common";

export const TICKET_CATEGORIES = ["HR_QUERY", "PAYROLL", "LEAVE_ATTENDANCE", "IT_SUPPORT", "ASSET", "FACILITIES", "OTHER"] as const;
export const TICKET_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export const TICKET_STATUSES = ["OPEN", "IN_PROGRESS", "WAITING", "RESOLVED", "CLOSED"] as const;

export const ticketInputSchema = z.object({
  subject: requiredText(120),
  description: requiredText(4000),
  category: z.enum(TICKET_CATEGORIES),
  priority: z.enum(TICKET_PRIORITIES).default("MEDIUM"),
});
export type TicketInput = z.infer<typeof ticketInputSchema>;

export const ticketCommentSchema = z.object({ body: requiredText(4000), internal: z.boolean().default(false) });
export const ticketAssignSchema = z.object({ assigneeUserId: idSchema.nullable() });
export const ticketStatusSchema = z.object({ status: z.enum(["IN_PROGRESS", "WAITING", "RESOLVED", "CLOSED"]) });

export const ticketListQuerySchema = paginationSchema.extend({
  status: z.enum(TICKET_STATUSES).optional(),
  /** "open" is everything not resolved or closed. */
  group: z.enum(["open", "done"]).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  category: z.enum(TICKET_CATEGORIES).optional(),
  assignee: z.union([z.literal("me"), z.literal("none"), idSchema]).optional(),
  overdue: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  search: z.string().trim().max(60).optional(),
});