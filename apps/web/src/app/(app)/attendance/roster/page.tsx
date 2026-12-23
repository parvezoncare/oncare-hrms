"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ClipboardList } from "lucide-react";
import { toast } from "sonner";
import { todayIst } from "@/components/attendance/format";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Card, Skeleton } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** The Monday on or before a date. */
const mondayOf = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Plan a week: for each person and day choose a shift, a day off, or "default" (their usual hours). */
export default function RosterPage() {
  const qc = useQueryClient();
  const [centreId, setCentreId] = useState("");
  const [weekStart, setWeekStart] = useState(mondayOf(todayIst()));
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search);

  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }) });
  const chosen = centreId || centres.data?.items[0]?.id || "";
  const roster = useQuery({
    queryKey: ["roster", chosen, weekStart, debounced],
    queryFn: () => api.shifts.roster({ centreId: chosen, weekStart, search: debounced || undefined }),
    enabled: !!chosen,
    placeholderData: (p) => p,
  });

  const save = useMutation({
    mutationFn: (entries: { employeeId: string; date: string; value: string }[]) => api.shifts.updateRoster(entries),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["roster"] });
      void qc.invalidateQueries({ queryKey: ["attendance"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const setDefault = useMutation({
    mutationFn: (v: { employeeId: string; shiftId: string | null }) => api.shifts.setDefault(v.employeeId, v.shiftId),
    onSuccess: () => {
      toast.success("Default shift updated");
      void qc.invalidateQueries({ queryKey: ["roster"] });
      void qc.invalidateQueries({ queryKey: ["attendance"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <>
      <PageHeader title="Roster" description="Plan each person's week. Leave a day on “Default” to use their usual shift, or the centre's hours and weekly off." />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <Select value={chosen} onChange={(e) => setCentreId(e.target.value)} aria-label="Centre" className="max-w-56">
            {(centres.data?.items ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label="Previous week" onClick={() => setWeekStart(addDays(weekStart, -7))}>
              <ChevronLeft />
            </Button>
            <span className="min-w-44 text-center text-sm font-semibold" aria-live="polite">
              {dayLabel(weekStart)} to {dayLabel(addDays(weekStart, 6))}
            </span>
            <Button variant="ghost" size="icon" aria-label="Next week" onClick={() => setWeekStart(addDays(weekStart, 7))}>
              <ChevronRight />
            </Button>
          </div>
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or code…" aria-label="Search people" className="max-w-56" />
        </div>
        {roster.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(roster.error)} onRetry={() => void roster.refetch()} />
          </div>
        ) : !roster.data ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : roster.data.items.length === 0 ? (
          <EmptyState icon={ClipboardList} title="No one to plan here" description="Nobody is working at this centre, or your access does not cover them." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-[13px]">
              <thead className="border-b border-border bg-surface-muted/60 text-left text-xs text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Employee
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium">
                    Default shift
                  </th>
                  {roster.data.dates.map((d) => (
                    <th key={d} scope="col" className="px-2 py-2 font-medium">
                      {dayLabel(d)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {roster.data.items.map((row) => (
                  <tr key={row.employee.id}>
                    <th scope="row" className="px-3 py-2 text-left font-normal">
                      <div className="font-medium">{row.employee.name}</div>
                      <div className="text-xs text-subtle">{row.employee.employeeCode}</div>
                    </th>
                    <td className="px-2 py-1.5">
                      <Select
                        aria-label={`Default shift for ${row.employee.name}`}
                        value={row.employee.shiftId ?? ""}
                        onChange={(e) => setDefault.mutate({ employeeId: row.employee.id, shiftId: e.target.value || null })}
                      >
                        <option value="">Centre hours</option>
                        {roster.data.shifts.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    </td>
                    {row.days.map((d) => (
                      <td key={d.date} className="px-2 py-1.5">
                        <Select
                          aria-label={`${row.employee.name} on ${dayLabel(d.date)}`}
                          value={d.value}
                          disabled={save.isPending}
                          onChange={(e) => save.mutate([{ employeeId: row.employee.id, date: d.date, value: e.target.value }])}
                        >
                          <option value="DEFAULT">Default</option>
                          <option value="OFF">Day off</option>
                          {roster.data.shifts.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </Select>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
