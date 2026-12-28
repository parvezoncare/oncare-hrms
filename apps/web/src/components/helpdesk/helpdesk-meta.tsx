import type { TicketCategory, TicketListItemDto, TicketPriority, TicketStatus } from "@peopleos/shared-types";
import { Badge } from "@/components/ui/card";

export const CATEGORY: Record<TicketCategory, string> = { HR_QUERY: "HR question", PAYROLL: "Payroll", LEAVE_ATTENDANCE: "Leave or attendance", IT_SUPPORT: "IT support", ASSET: "Asset", FACILITIES: "Facilities", OTHER: "Other" };
export const PRIORITY: Record<TicketPriority, { label: string; tone: "neutral" | "info" | "warning" | "danger" }> = {
  LOW: { label: "Low", tone: "neutral" },
  MEDIUM: { label: "Medium", tone: "info" },
  HIGH: { label: "High", tone: "warning" },
  URGENT: { label: "Urgent", tone: "danger" },
};
export const STATUS: Record<TicketStatus, { label: string; tone: "info" | "warning" | "success" | "neutral" }> = {
  OPEN: { label: "Open", tone: "info" },
  IN_PROGRESS: { label: "In progress", tone: "warning" },
  WAITING: { label: "Waiting for the requester", tone: "neutral" },
  RESOLVED: { label: "Resolved", tone: "success" },
  CLOSED: { label: "Closed", tone: "neutral" },
};

export function TicketBadges({ t }: { t: Pick<TicketListItemDto, "status" | "priority" | "overdue"> }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      <Badge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Badge>
      <Badge tone={PRIORITY[t.priority].tone}>{PRIORITY[t.priority].label}</Badge>
      {t.overdue && <Badge tone="danger">Overdue</Badge>}
    </span>
  );
}