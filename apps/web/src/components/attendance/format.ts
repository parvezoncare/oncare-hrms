import type { RosterStatus } from "@peopleos/shared-types";

export const STATUS_META: Record<RosterStatus, { label: string; short: string; tone: "success" | "warning" | "danger" | "neutral" | "info" | "primary"; cell: string }> = {
  PRESENT: { label: "Present", short: "P", tone: "success", cell: "bg-success-soft text-success" },
  HALF_DAY: { label: "Half day", short: "½", tone: "warning", cell: "bg-warning-soft text-warning" },
  ABSENT: { label: "Absent", short: "A", tone: "danger", cell: "bg-danger-soft text-danger" },
  WEEKLY_OFF: { label: "Weekly off", short: "WO", tone: "neutral", cell: "bg-surface-muted text-muted" },
  HOLIDAY: { label: "Holiday", short: "H", tone: "info", cell: "bg-info-soft text-info" },
  LEAVE: { label: "On leave", short: "L", tone: "primary", cell: "bg-primary-soft text-primary" },
  NOT_MARKED: { label: "Not marked yet", short: "–", tone: "neutral", cell: "bg-surface text-subtle" },
};

/** "09:05 am" in Indian time, whatever the viewer's own time zone is. */
export function timeIst(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
}

/** 445 -> "7h 25m". */
export function hours(minutes: number): string {
  if (!minutes) return "0h";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${String(m).padStart(2, "0")}m` : `${h}h`;
}

/** Today's date in India as YYYY-MM-DD. */
export function todayIst(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

export function longDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function monthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}
