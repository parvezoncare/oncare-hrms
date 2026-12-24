import type { SeparationStatus, SeparationType } from "@peopleos/shared-types";

export const SEPARATION_STATUS: Record<SeparationStatus, { label: string; tone: "warning" | "success" | "danger" | "neutral" | "info" }> = {
  PENDING: { label: "Waiting for approval", tone: "warning" },
  APPROVED: { label: "Serving notice", tone: "info" },
  REJECTED: { label: "Not accepted", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
  COMPLETED: { label: "Left", tone: "success" },
};

export const SEPARATION_TYPE: { value: SeparationType; label: string }[] = [
  { value: "RESIGNATION", label: "Resignation" },
  { value: "TERMINATION", label: "Termination" },
  { value: "RETIREMENT", label: "Retirement" },
  { value: "END_OF_CONTRACT", label: "End of contract" },
  { value: "ABSCONDING", label: "Absconding" },
];
export const SEPARATION_TYPE_LABEL = Object.fromEntries(SEPARATION_TYPE.map((t) => [t.value, t.label])) as Record<SeparationType, string>;