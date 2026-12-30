"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PencilLine, Search } from "lucide-react";
import type { RosterStatus, TeamAttendanceRowDto } from "@peopleos/shared-types";
import { ManualDialog } from "@/components/attendance/manual-dialog";
import { PunchesDialog } from "@/components/attendance/punches-dialog";
import { STATUS_META, hours, longDate, timeIst, todayIst } from "@/components/attendance/format";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useDebounced } from "@/lib/hooks";
import { cn, initials } from "@/lib/utils";

const PAGE_SIZE = 25;
type Row = TeamAttendanceRowDto & { id: string };

function PunchCell({ time, place }: { time: string; place?: { label: string | null; withinGeofence: boolean | null } | null }) {
  return (
    <div>
      <span className="tabular-nums">{time}</span>
      {place && <div className="max-w-48 truncate text-xs text-subtle" title={place.label ?? undefined}>{place.label ?? (place.withinGeofence ? "At the centre" : "Place not named")}</div>}
    </div>
  );
}

export default function TeamAttendancePage() {
  const { can } = useAuth();
  const [date, setDate] = useState(todayIst());
  const [centreId, setCentreId] = useState("");
  const [status, setStatus] = useState<"" | RosterStatus>("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Row | null>(null);
  const [viewing, setViewing] = useState<Row | null>(null);
  const debounced = useDebounced(search);
  const canManage = can("attendance:manage");

  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }), enabled: can("centre:read") });
  const params = { date, page, pageSize: PAGE_SIZE, centreId: centreId || undefined, status: status || undefined, search: debounced || undefined };
  const roster = useQuery({ queryKey: ["attendance", "team", params], queryFn: () => api.attendance.team(params), placeholderData: (p) => p });
  const s = roster.data?.summary;

  const columns: Column<Row>[] = [
    {
      key: "name",
      header: "Employee",
      cell: (r) => (
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">{initials(r.employee.name)}</span>
          <div className="min-w-0">
            <div className="truncate font-medium">{r.employee.name}</div>
            <div className="text-xs text-subtle">
              {r.employee.employeeCode} · {r.employee.designation ?? "—"}
            </div>
          </div>
        </div>
      ),
    },
    { key: "centre", header: "Centre", hideOnMobile: true, cell: (r) => r.employee.centre ?? "—" },
    {
      key: "status",
      header: "Status",
      cell: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={STATUS_META[r.status].tone}>{r.open && r.status === "PRESENT" ? "Punched in" : STATUS_META[r.status].label}</Badge>
          {r.late && <Badge tone="warning">Late {r.lateMinutes}m</Badge>}
          {r.source === "MANUAL" && (
            <span title={r.manualReason ?? undefined}>
              <Badge tone="primary">Set by HR</Badge>
            </span>
          )}
        </div>
      ),
    },
    { key: "in", header: "In", hideOnMobile: true, cell: (r) => <PunchCell time={timeIst(r.firstIn)} place={r.inPlace} /> },
    { key: "out", header: "Out", hideOnMobile: true, cell: (r) => <PunchCell time={r.open ? "—" : timeIst(r.lastOut)} place={r.open ? null : r.outPlace} /> },
    { key: "worked", header: "Worked", hideOnMobile: true, cell: (r) => <span className="tabular-nums">{hours(r.workedMinutes)}</span> },
    ...(canManage
      ? [
          {
            key: "edit",
            header: "",
            className: "w-12",
            cell: (r: Row) => (
              <Button variant="ghost" size="icon" aria-label={`Set attendance for ${r.employee.name}`} onClick={(e) => { e.stopPropagation(); setEditing(r); }}>
                <PencilLine />
              </Button>
            ),
          } satisfies Column<Row>,
        ]
      : []),
  ];

  const chips: { key: "" | RosterStatus; label: string; count: number | undefined; tone: string }[] = [
    { key: "", label: "Everyone", count: s?.total, tone: "" },
    { key: "PRESENT", label: "Present", count: s?.present, tone: STATUS_META.PRESENT.cell },
    { key: "HALF_DAY", label: "Half day", count: s?.halfDay, tone: STATUS_META.HALF_DAY.cell },
    { key: "ABSENT", label: "Absent", count: s?.absent, tone: STATUS_META.ABSENT.cell },
    { key: "WEEKLY_OFF", label: "Weekly off", count: s?.weeklyOff, tone: STATUS_META.WEEKLY_OFF.cell },
    ...(date >= todayIst() ? [{ key: "NOT_MARKED" as const, label: "Not marked yet", count: s?.notMarked, tone: STATUS_META.NOT_MARKED.cell }] : []),
  ];

  return (
    <>
      <PageHeader title="Team attendance" description={`${longDate(date)}. You see the centres and teams your access covers.`} />
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {chips.map((c) => (
          <button
            key={c.key || "all"}
            type="button"
            aria-pressed={status === c.key}
            onClick={() => {
              setStatus(c.key);
              setPage(1);
            }}
            className={cn("rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors", status === c.key ? "border-primary bg-primary text-primary-foreground" : cn("border-border hover:border-primary/40", c.tone || "bg-surface"))}
          >
            {c.label} <span className="tabular-nums">{c.count ?? "–"}</span>
          </button>
        ))}
      </div>
      <Card>
        <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search name or code…" className="pl-9" aria-label="Search people" />
          </div>
          <Select value={centreId} onChange={(e) => { setCentreId(e.target.value); setPage(1); }} aria-label="Filter by centre">
            <option value="">All centres</option>
            {(centres.data?.items ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Input type="date" value={date} onChange={(e) => { if (e.target.value) { setDate(e.target.value); setPage(1); } }} aria-label="Date" />
        </div>
        {roster.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(roster.error)} onRetry={() => void roster.refetch()} />
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={roster.data?.items.map((r) => ({ ...r, id: r.employee.id }))}
            loading={roster.isLoading}
            page={page}
            pageSize={PAGE_SIZE}
            total={roster.data?.total}
            onPageChange={setPage}
            onRowClick={setViewing}
            empty={<DefaultEmpty title="No one to show" description="Nobody matches these filters, or your access does not cover anyone here." />}
          />
        )}
      </Card>
      {editing && <ManualDialog row={editing} date={date} onClose={() => setEditing(null)} />}
      {viewing && <PunchesDialog employeeId={viewing.employee.id} name={viewing.employee.name} date={date} onClose={() => setViewing(null)} />}
    </>
  );
}
