"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import type { TicketListItemDto } from "@peopleos/shared-types";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { CATEGORY, PRIORITY, STATUS, TicketBadges } from "@/components/helpdesk/helpdesk-meta";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/utils";

const PAGE_SIZE = 20;

export default function QueuePage() {
  const { can } = useAuth();
  const router = useRouter();
  const [f, setF] = useState({ group: "open", status: "", priority: "", category: "", assignee: "", overdue: "", search: "" });
  const [pageNo, setPageNo] = useState(1);
  const set = (k: string, v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setPageNo(1);
  };
  const params = { group: f.status ? undefined : f.group || undefined, status: f.status || undefined, priority: f.priority || undefined, category: f.category || undefined, assignee: f.assignee || undefined, overdue: f.overdue || undefined, search: f.search || undefined, page: pageNo, pageSize: PAGE_SIZE };
  const enabled = can("helpdesk:manage");
  const q = useQuery({ queryKey: ["helpdesk", "queue", params], queryFn: () => api.helpdesk.list(params), placeholderData: (p) => p, enabled, refetchInterval: 60_000 });
  const sum = useQuery({ queryKey: ["helpdesk", "summary"], queryFn: () => api.helpdesk.summary(), enabled, refetchInterval: 60_000 });
  if (!enabled) return <PageHeader title="Ticket queue" description="You do not have permission to work on tickets." />;

  const columns: Column<TicketListItemDto>[] = [
    { key: "no", header: "#", className: "w-20", cell: (t) => <span className="tabular-nums text-subtle">#{t.number}</span> },
    {
      key: "subject",
      header: "Ticket",
      cell: (t) => (
        <div>
          <div className="font-medium">{t.subject}</div>
          <div className="text-xs text-subtle">
            {t.requester.name}
            {t.requester.employeeCode ? ` (${t.requester.employeeCode})` : ""} · {CATEGORY[t.category]}
          </div>
        </div>
      ),
    },
    { key: "status", header: "Status", cell: (t) => <TicketBadges t={t} /> },
    { key: "who", header: "Assigned to", hideOnMobile: true, cell: (t) => t.assignee?.name ?? <span className="font-medium text-warning">Nobody</span> },
    { key: "due", header: "Reply by", hideOnMobile: true, cell: (t) => formatDateTime(t.dueAt) },
  ];
  const cards: [string, number | string, string][] = sum.data
    ? [
        ["Open", sum.data.open, ""],
        ["In progress", sum.data.inProgress, ""],
        ["Nobody has taken", sum.data.unassigned, sum.data.unassigned > 0 ? "text-warning" : ""],
        ["Overdue", sum.data.overdue, sum.data.overdue > 0 ? "text-danger" : ""],
        ["Resolved this week", sum.data.resolvedLast7Days, ""],
        ["Average first reply", sum.data.averageFirstResponseHours === null ? "—" : `${sum.data.averageFirstResponseHours} h`, ""],
      ]
    : [];
  return (
    <>
      <PageHeader title="Ticket queue" description="Everything people have asked for help with. Those that need a reply soonest come first." />
      <section aria-label="Totals" className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
        {cards.map(([label, n, cls]) => (
          <Card key={label} className="p-4">
            <p className="text-[13px] font-medium text-muted">{label}</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${cls}`}>{n}</p>
          </Card>
        ))}
      </section>
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <Input aria-label="Search tickets" placeholder="Subject or #number" className="max-w-52" value={f.search} onChange={(e) => set("search", e.target.value)} />
          <Select aria-label="Show" className="max-w-40" value={f.status ? "" : f.group} onChange={(e) => { set("status", ""); set("group", e.target.value); }}>
            <option value="">Everything</option>
            <option value="open">Open ones</option>
            <option value="done">Resolved or closed</option>
          </Select>
          <Select aria-label="Status" className="max-w-44" value={f.status} onChange={(e) => set("status", e.target.value)}>
            <option value="">Any status</option>
            {Object.entries(STATUS).map(([k, s]) => (
              <option key={k} value={k}>{s.label}</option>
            ))}
          </Select>
          <Select aria-label="Priority" className="max-w-36" value={f.priority} onChange={(e) => set("priority", e.target.value)}>
            <option value="">Any priority</option>
            {Object.entries(PRIORITY).map(([k, p]) => (
              <option key={k} value={k}>{p.label}</option>
            ))}
          </Select>
          <Select aria-label="Category" className="max-w-44" value={f.category} onChange={(e) => set("category", e.target.value)}>
            <option value="">Any category</option>
            {Object.entries(CATEGORY).map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
          </Select>
          <Select aria-label="Assigned to" className="max-w-40" value={f.assignee} onChange={(e) => set("assignee", e.target.value)}>
            <option value="">Anyone</option>
            <option value="me">Me</option>
            <option value="none">Nobody</option>
          </Select>
          <label className="flex items-center gap-1.5 text-[13px]">
            <input type="checkbox" checked={f.overdue === "true"} onChange={(e) => set("overdue", e.target.checked ? "true" : "")} /> Overdue only
          </label>
        </div>
        {q.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={q.data?.items} loading={q.isLoading} page={pageNo} pageSize={PAGE_SIZE} total={q.data?.total} onPageChange={setPageNo} onRowClick={(t) => router.push(`/helpdesk/${t.id}`)} empty={<DefaultEmpty title="No tickets found" description="Nothing matches these filters." />} />
        )}
      </Card>
    </>
  );
}
