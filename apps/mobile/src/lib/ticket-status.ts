import type { TicketStatus } from "@peopleos/shared-types";

export const TICKET_STATUS: Record<TicketStatus, { label: string; tone: "info" | "warning" | "success" | "neutral" }> = {
  OPEN: { label: "Open", tone: "info" },
  IN_PROGRESS: { label: "In progress", tone: "warning" },
  WAITING: { label: "Waiting for you", tone: "warning" },
  RESOLVED: { label: "Resolved", tone: "success" },
  CLOSED: { label: "Closed", tone: "neutral" },
};