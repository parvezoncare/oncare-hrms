"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { AttendanceDayDto } from "@peopleos/shared-types";
import { PunchCard } from "@/components/attendance/punch-card";
import { STATUS_META, hours, longDate, monthLabel, shiftMonth, timeIst, todayIst } from "@/components/attendance/format";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, Skeleton } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Monday-first position (0-6) of a date. */
const mondayIndex = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

function describe(d: AttendanceDayDto): string {
  if (!d.status) return longDate(d.date);
  const meta = STATUS_META[d.status];
  const parts = [longDate(d.date), meta.label];
  if (d.firstIn) parts.push(`In ${timeIst(d.firstIn)}${d.lastOut ? `, out ${timeIst(d.lastOut)}` : ""}`, hours(d.workedMinutes));
  if (d.late) parts.push(`late ${d.lateMinutes} min`);
  if (d.source === "MANUAL") parts.push(`set by HR: ${d.manualReason}`);
  return parts.join(" · ");
}

export default function MyAttendancePage() {
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const data = useQuery({ queryKey: ["attendance", "me", month], queryFn: () => api.attendance.me({ month }), placeholderData: (p) => p });
  const thisMonth = todayIst().slice(0, 7);

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="My attendance" description="Punch in and out, and see how each day was counted." />
      <PunchCard />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
              <ChevronLeft />
            </Button>
            <h2 className="min-w-36 text-center text-sm font-semibold" aria-live="polite">
              {monthLabel(month)}
            </h2>
            <Button variant="ghost" size="icon" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(shiftMonth(month, 1))}>
              <ChevronRight />
            </Button>
          </div>
          {month !== thisMonth && (
            <Button variant="secondary" size="sm" onClick={() => setMonth(thisMonth)}>
              This month
            </Button>
          )}
        </div>

        {data.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(data.error)} onRetry={() => void data.refetch()} />
          </div>
        ) : !data.data ? (
          <div className="p-4">
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          <div className="space-y-4 p-4">
            <div className="flex flex-wrap gap-2" aria-label="Month summary">
              <Badge tone="success">{data.data.summary.present} present</Badge>
              <Badge tone="warning">{data.data.summary.halfDay} half day</Badge>
              <Badge tone="danger">{data.data.summary.absent} absent</Badge>
              <Badge tone="neutral">{data.data.summary.weeklyOff} weekly off</Badge>
              {data.data.summary.holiday > 0 && <Badge tone="info">{data.data.summary.holiday} holiday</Badge>}
              {data.data.summary.leave > 0 && <Badge tone="primary">{data.data.summary.leave} leave</Badge>}
              {data.data.summary.late > 0 && <Badge tone="warning">{data.data.summary.late} late</Badge>}
              <Badge tone="neutral">{hours(data.data.summary.workedMinutes)} worked</Badge>
            </div>

            <div role="grid" aria-label={`Attendance for ${monthLabel(month)}`} className="grid grid-cols-7 gap-1.5">
              {WEEKDAYS.map((w) => (
                <div key={w} role="columnheader" className="pb-1 text-center text-xs font-medium text-subtle">
                  {w}
                </div>
              ))}
              {Array.from({ length: mondayIndex(data.data.days[0]!.date) }, (_, i) => (
                <div key={`gap-${i}`} role="gridcell" aria-hidden />
              ))}
              {data.data.days.map((d) => {
                const meta = d.status ? STATUS_META[d.status] : null;
                const isToday = d.date === todayIst();
                return (
                  <div
                    key={d.date}
                    role="gridcell"
                    tabIndex={0}
                    title={describe(d)}
                    aria-label={describe(d)}
                    className={cn(
                      "flex min-h-14 flex-col items-center justify-between rounded-lg border border-transparent px-1 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary",
                      meta ? meta.cell : "bg-surface text-subtle",
                      isToday && "border-primary",
                      d.source === "MANUAL" && "ring-1 ring-inset ring-primary/40",
                    )}
                  >
                    <span className="font-medium tabular-nums">{Number(d.date.slice(8))}</span>
                    <span className="text-[11px] font-semibold">{meta?.short ?? ""}</span>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-subtle">P present · ½ half day · A absent · WO weekly off · H holiday · L leave. Days with a purple outline were set by HR. Hover or focus a day for details.</p>
          </div>
        )}
      </Card>
    </div>
  );
}
