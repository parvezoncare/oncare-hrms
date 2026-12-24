import type { PerformanceCycleStatus, PerformanceReviewStatus } from "@peopleos/shared-types";
import { Badge } from "@/components/ui/card";

export const RATING_LABELS: Record<number, string> = {
  1: "Needs improvement",
  2: "Below expectations",
  3: "Meets expectations",
  4: "Exceeds expectations",
  5: "Outstanding",
};

export const REVIEW_STATUS: Record<PerformanceReviewStatus, { label: string; tone: "warning" | "info" | "success" }> = {
  SELF_PENDING: { label: "Waiting for self review", tone: "warning" },
  MANAGER_PENDING: { label: "Waiting for manager", tone: "info" },
  COMPLETED: { label: "Completed", tone: "success" },
};

export const CYCLE_STATUS: Record<PerformanceCycleStatus, { label: string; tone: "neutral" | "success" | "info" }> = {
  DRAFT: { label: "Not started", tone: "neutral" },
  ACTIVE: { label: "Running", tone: "success" },
  CLOSED: { label: "Closed", tone: "info" },
};

export function ratingLabel(r: number | null): string | null {
  if (r === null) return null;
  return RATING_LABELS[Math.min(5, Math.max(1, Math.round(r)))] ?? null;
}

/** A rating as "4.3 / 5 · Exceeds expectations". */
export function Rating({ value }: { value: number | null }) {
  if (value === null) return <span className="text-subtle">Not rated</span>;
  return (
    <span>
      <span className="font-semibold tabular-nums">{Number.isInteger(value) ? value : value.toFixed(2)}</span> / 5 <span className="text-muted">· {ratingLabel(value)}</span>
    </span>
  );
}

export function StatusBadge({ status }: { status: PerformanceReviewStatus }) {
  return <Badge tone={REVIEW_STATUS[status].tone}>{REVIEW_STATUS[status].label}</Badge>;
}

export function RatingSelect({ id, label, value, onChange, error }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <div>
      <select
        id={id}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-[13px] shadow-card focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring/30 aria-[invalid=true]:border-danger"
      >
        <option value="">Choose a rating…</option>
        {[1, 2, 3, 4, 5].map((n) => (
          <option key={n} value={n}>
            {n} · {RATING_LABELS[n]}
          </option>
        ))}
      </select>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}
