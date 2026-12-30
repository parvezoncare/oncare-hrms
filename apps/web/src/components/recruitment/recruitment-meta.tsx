import type { ApplicationStage, CandidateSource, JobStatus } from "@peopleos/shared-types";
import { Badge } from "@/components/ui/card";

export const STAGE: Record<ApplicationStage, { label: string; tone: "neutral" | "info" | "warning" | "success" | "danger" }> = {
  APPLIED: { label: "Applied", tone: "neutral" },
  SCREENING: { label: "Screening", tone: "info" },
  INTERVIEW: { label: "Interview", tone: "warning" },
  OFFER: { label: "Offer", tone: "info" },
  HIRED: { label: "Hired", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  WITHDRAWN: { label: "Withdrawn", tone: "neutral" },
};

export const BOARD_STAGES: ApplicationStage[] = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "HIRED"];

export const JOB_STATUS: Record<JobStatus, { label: string; tone: "success" | "warning" | "neutral" | "danger" }> = {
  PENDING_APPROVAL: { label: "Waiting for approval", tone: "warning" },
  REJECTED: { label: "Turned down", tone: "danger" },
  OPEN: { label: "Open", tone: "success" },
  ON_HOLD: { label: "On hold", tone: "warning" },
  CLOSED: { label: "Closed", tone: "neutral" },
};

export const SOURCES: Record<CandidateSource, string> = {
  REFERRAL: "Employee referral",
  JOB_PORTAL: "Job portal",
  WEBSITE: "Website",
  WALK_IN: "Walk-in",
  CAMPUS: "Campus",
  AGENCY: "Agency",
  OTHER: "Other",
};

export const MODES = { IN_PERSON: "In person", VIDEO: "Video call", PHONE: "Phone" } as const;
export const RECOMMENDATIONS = { HIRE: "Hire", MAYBE: "Maybe", NO_HIRE: "Do not hire" } as const;
export const EMPLOYMENT_LABELS: Record<string, string> = { FULL_TIME: "Full time", CONTRACT: "Contract", INTERN: "Intern", CONSULTANT: "Consultant" };

export function StageBadge({ stage }: { stage: ApplicationStage }) {
  return <Badge tone={STAGE[stage].tone}>{STAGE[stage].label}</Badge>;
}

/** Rupees a year, in lakhs where large: 540000 reads "₹5.4 lakh". */
export function ctc(n: number | null): string {
  if (n === null) return "—";
  return n >= 100000 ? `₹${(n / 100000).toLocaleString("en-IN", { maximumFractionDigits: 2 })} lakh` : `₹${n.toLocaleString("en-IN")}`;
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
}
