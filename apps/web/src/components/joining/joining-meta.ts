import type { JoiningFormStatus } from "@peopleos/shared-types";

export const JOINING_STATUS: Record<JoiningFormStatus, { label: string; tone: "success" | "warning" | "neutral" | "info" | "danger" }> = {
  SENT: { label: "Waiting for the new joiner", tone: "neutral" },
  SUBMITTED: { label: "Submitted, check it", tone: "warning" },
  CHANGES_REQUESTED: { label: "Sent back for changes", tone: "info" },
  CONVERTED: { label: "Employee created", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "danger" },
};
