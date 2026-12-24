"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Network, Search, X } from "lucide-react";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { EmployeeAvatar } from "@/components/employees/employee-avatar";
import { OrgChart } from "@/components/employees/org-chart/OrgChart";
import type { Person } from "@/components/employees/org-chart/layout";
import { buildTree, countBelow, openableIds, type TreeNode } from "@/components/employees/org-tree";
import { Button } from "@/components/ui/button";
import { Card, Skeleton } from "@/components/ui/card";
import { Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

type View = "chart" | "directory";

function DirectoryBranch({ node, depth, open, toggle }: { node: TreeNode; depth: number; open: Set<string>; toggle: (id: string) => void }) {
  const isOpen = open.has(node.id);
  const hasChildren = node.children.length > 0;
  return (
    <li role="treeitem" aria-expanded={hasChildren ? isOpen : undefined} aria-level={depth + 1}>
      <div className="flex items-center gap-2 rounded-lg py-1.5 pr-2 hover:bg-surface-muted/70" style={{ paddingLeft: depth * 24 + 4 }}>
        {hasChildren ? (
          <button type="button" onClick={() => toggle(node.id)} aria-label={`${isOpen ? "Collapse" : "Expand"} ${node.name}`} className="flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-surface-muted hover:text-foreground">
            <ChevronRight className={cn("size-4 transition-transform", isOpen && "rotate-90")} aria-hidden />
          </button>
        ) : (
          <span className="size-6 shrink-0" aria-hidden />
        )}
        <EmployeeAvatar id={node.id} name={node.name} hasPhoto={node.hasPhoto} className="size-8" />
        <div className="min-w-0 flex-1">
          <Link href={`/employees/${node.id}`} className="truncate text-[13px] font-medium hover:text-primary hover:underline">
            {node.name}
          </Link>
          <div className="truncate text-xs text-subtle">{[node.designation, node.department, node.centre].filter(Boolean).join(" · ")}</div>
        </div>
        <span className="hidden text-xs text-subtle sm:inline">{node.employeeCode}</span>
        {hasChildren && <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs text-muted">{countBelow(node)} below</span>}
      </div>
      {hasChildren && isOpen && (
        <ul role="group">
          {node.children.map((c) => (
            <DirectoryBranch key={c.id} node={c} depth={depth + 1} open={open} toggle={toggle} />
          ))}
        </ul>
      )}
    </li>
  );
}

const API = process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1";

export default function OrgChartPage() {
  const { can } = useAuth();
  const [centreId, setCentreId] = useState("");
  const [view, setView] = useState<View>("chart");
  const [open, setOpen] = useState<Set<string> | null>(null);
  const [search, setSearch] = useState("");
  const [findId, setFindId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }), enabled: can("centre:read") });
  const chart = useQuery({ queryKey: ["org-chart", centreId], queryFn: () => api.employees.orgChart({ centreId: centreId || undefined }) });
  const items = useMemo(() => chart.data?.items ?? [], [chart.data]);
  const tree = useMemo(() => buildTree(items), [items]);
  const people = useMemo<Person[]>(
    () => items.map((i) => ({ id: i.id, name: i.name, designation: i.designation ?? "", department: i.department ?? "", centre: i.centre ?? "", employeeCode: i.employeeCode, photoUrl: i.hasPhoto ? `${API}/employees/${i.id}/photo` : null, managerId: i.managerId })),
    [items],
  );
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const reports = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) if (i.managerId) m.set(i.managerId, (m.get(i.managerId) ?? 0) + 1);
    return m;
  }, [items]);
  const allIds = useMemo(() => openableIds(tree), [tree]);
  const directoryOpen = useMemo(() => open ?? new Set(tree.map((r) => r.id)), [open, tree]);
  const toggleDirectory = (id: string) => {
    const next = new Set(directoryOpen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return items.filter((i) => i.name.toLowerCase().includes(q) || i.employeeCode.toLowerCase().includes(q)).slice(0, 6);
  }, [items, search]);
  const chosen = selected ? byId.get(selected) : undefined;

  return (
    <>
      <PageHeader
        title="Org chart"
        description="Who reports to whom. You see the centres and teams your access covers; people whose manager is outside that start their own branch."
        actions={
          view === "directory" && (
            <>
              <Button variant="secondary" size="sm" onClick={() => setOpen(new Set(allIds))} disabled={!allIds.length}>
                Expand all
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setOpen(new Set())} disabled={!allIds.length}>
                Collapse all
              </Button>
            </>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <Select
            value={centreId}
            onChange={(e) => {
              setCentreId(e.target.value);
              setOpen(null);
              setFindId(null);
              setSelected(null);
            }}
            aria-label="Filter by centre"
            className="max-w-xs"
          >
            <option value="">All centres</option>
            {(centres.data?.items ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          {view === "chart" && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-subtle" aria-hidden />
              <input
                aria-label="Find a person"
                placeholder="Find a person"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 w-56 rounded-md border border-border-strong bg-surface pl-8 pr-8 text-[13px] shadow-card focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring/30"
              />
              {(search || findId) && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearch("");
                    setFindId(null);
                  }}
                  className="absolute right-2 top-2.5 text-subtle hover:text-foreground"
                >
                  <X className="size-4" aria-hidden />
                </button>
              )}
              {matches.length > 0 && search && findId === null && (
                <ul role="listbox" aria-label="People found" className="absolute z-20 mt-1 w-72 overflow-hidden rounded-lg border border-border bg-surface shadow-lg">
                  {matches.map((m) => (
                    <li key={m.id} role="option" aria-selected={false}>
                      <button
                        type="button"
                        onClick={() => {
                          setFindId(m.id);
                          setSearch(m.name);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-surface-muted"
                      >
                        <span className="font-medium">{m.name}</span>
                        <span className="truncate text-xs text-subtle">{[m.designation, m.centre].filter(Boolean).join(" · ")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div role="group" aria-label="View" className="ml-auto inline-flex rounded-lg border border-border p-0.5">
            {(["chart", "directory"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={cn("rounded-md px-3 py-1 text-[13px] font-medium capitalize transition-colors", view === v ? "bg-primary text-primary-foreground" : "text-muted hover:text-foreground")}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
        {chart.isLoading ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : chart.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(chart.error)} onRetry={() => void chart.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <div className="p-4">
            <EmptyState icon={Network} title="No one to show yet" description="Add employees and set who they report to, and the chart appears here." />
          </div>
        ) : view === "chart" ? (
          <div className="relative h-[calc(100dvh-19rem)] min-h-[480px] p-3">
            <OrgChart key={centreId} people={people} findId={findId} onSelect={setSelected} />
            {chosen && (
              <aside aria-label={`${chosen.name}, details`} className="absolute left-6 top-6 z-10 w-72 rounded-xl border border-border bg-surface p-4 shadow-lg">
                <button type="button" aria-label="Close details" onClick={() => setSelected(null)} className="absolute right-2 top-2 rounded p-1 text-subtle hover:bg-surface-muted hover:text-foreground">
                  <X className="size-4" aria-hidden />
                </button>
                <div className="flex items-center gap-3">
                  <EmployeeAvatar id={chosen.id} name={chosen.name} hasPhoto={chosen.hasPhoto} className="size-12" />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{chosen.name}</p>
                    <p className="truncate text-xs text-subtle">{chosen.employeeCode}</p>
                  </div>
                </div>
                <dl className="mt-3 space-y-1 text-[13px]">
                  {([["Post", chosen.designation], ["Department", chosen.department], ["Centre", chosen.centre], ["Reports to", chosen.managerId ? byId.get(chosen.managerId)?.name : null], ["Direct reports", String(reports.get(chosen.id) ?? 0)]] as [string, string | null | undefined][])
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-3">
                        <dt className="text-subtle">{k}</dt>
                        <dd className="text-right font-medium">{v}</dd>
                      </div>
                    ))}
                </dl>
                <Link href={`/employees/${chosen.id}`} className="mt-3 inline-flex h-8 items-center rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:bg-primary-hover">
                  View profile
                </Link>
              </aside>
            )}
          </div>
        ) : (
          <div className="p-3">
            <ul role="tree" aria-label="Reporting structure">
              {tree.map((n) => (
                <DirectoryBranch key={n.id} node={n} depth={0} open={directoryOpen} toggle={toggleDirectory} />
              ))}
            </ul>
          </div>
        )}
        {chart.data?.truncated && <p className="px-4 pb-3 text-xs text-muted">Showing the first 5,000 people. Filter by centre to see the rest.</p>}
      </Card>
    </>
  );
}