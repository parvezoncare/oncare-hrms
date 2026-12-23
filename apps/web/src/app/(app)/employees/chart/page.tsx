"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Network } from "lucide-react";
import type { OrgChartItemDto } from "@peopleos/shared-types";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Card, Skeleton } from "@/components/ui/card";
import { Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn, initials } from "@/lib/utils";

interface TreeNode extends OrgChartItemDto {
  children: TreeNode[];
}

/** Builds the reporting tree. Anyone whose manager is not in the list (or would form a loop) starts their own branch. */
function buildTree(items: OrgChartItemDto[]): TreeNode[] {
  const nodes = new Map<string, TreeNode>(items.map((i) => [i.id, { ...i, children: [] }]));
  const roots: TreeNode[] = [];
  for (const n of nodes.values()) {
    let parent = n.managerId ? nodes.get(n.managerId) : undefined;
    // Walk up: if we meet ourselves the data has a loop, so treat this person as a root.
    for (let p = parent, i = 0; p && i < 100; p = p.managerId ? nodes.get(p.managerId) : undefined, i++) {
      if (p.id === n.id) {
        parent = undefined;
        break;
      }
    }
    (parent ? parent.children : roots).push(n);
  }
  const byName = (a: TreeNode, b: TreeNode) => a.name.localeCompare(b.name);
  const sort = (list: TreeNode[]) => {
    list.sort(byName);
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

function countAll(n: TreeNode): number {
  return n.children.reduce((sum, c) => sum + 1 + countAll(c), 0);
}

function Branch({ node, depth, open, toggle }: { node: TreeNode; depth: number; open: Set<string>; toggle: (id: string) => void }) {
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
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">{initials(node.name)}</span>
        <div className="min-w-0 flex-1">
          <Link href={`/employees/${node.id}`} className="truncate text-[13px] font-medium hover:text-primary hover:underline">
            {node.name}
          </Link>
          <div className="truncate text-xs text-subtle">{[node.designation, node.department, node.centre].filter(Boolean).join(" · ")}</div>
        </div>
        <span className="hidden text-xs text-subtle sm:inline">{node.employeeCode}</span>
        {hasChildren && <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs text-muted">{countAll(node)} below</span>}
      </div>
      {hasChildren && isOpen && (
        <ul role="group">
          {node.children.map((c) => (
            <Branch key={c.id} node={c} depth={depth + 1} open={open} toggle={toggle} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function OrgChartPage() {
  const { can } = useAuth();
  const [centreId, setCentreId] = useState("");
  const [open, setOpen] = useState<Set<string> | null>(null);

  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }), enabled: can("centre:read") });
  const chart = useQuery({ queryKey: ["org-chart", centreId], queryFn: () => api.employees.orgChart({ centreId: centreId || undefined }) });

  const tree = useMemo(() => buildTree(chart.data?.items ?? []), [chart.data]);
  // Until the user expands or collapses something, show the top two levels.
  const expanded = useMemo(() => {
    if (open) return open;
    const s = new Set<string>();
    for (const r of tree) {
      s.add(r.id);
    }
    return s;
  }, [open, tree]);

  const allIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (n: TreeNode) => {
      if (n.children.length) ids.push(n.id);
      n.children.forEach(walk);
    };
    tree.forEach(walk);
    return ids;
  }, [tree]);

  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };

  return (
    <>
      <PageHeader
        title="Org chart"
        description="Who reports to whom. You see the centres and teams your access covers; people whose manager is outside that start their own branch."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setOpen(new Set(allIds))} disabled={!allIds.length}>
              Expand all
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setOpen(new Set())} disabled={!allIds.length}>
              Collapse all
            </Button>
          </>
        }
      />
      <Card>
        <div className="border-b border-border p-4">
          <Select value={centreId} onChange={(e) => { setCentreId(e.target.value); setOpen(null); }} aria-label="Filter by centre" className="max-w-xs">
            <option value="">All centres</option>
            {(centres.data?.items ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="p-3">
          {chart.isLoading ? (
            <div className="space-y-2 p-2">
              {Array.from({ length: 5 }, (_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : chart.isError ? (
            <ErrorState message={errorMessage(chart.error)} onRetry={() => void chart.refetch()} />
          ) : tree.length === 0 ? (
            <EmptyState icon={Network} title="No one to show yet" description="Add employees and set who they report to, and the chart appears here." />
          ) : (
            <>
              <ul role="tree" aria-label="Reporting structure">
                {tree.map((n) => (
                  <Branch key={n.id} node={n} depth={0} open={expanded} toggle={toggle} />
                ))}
              </ul>
              {chart.data?.truncated && <p className="mt-3 px-2 text-xs text-muted">Showing the first 5,000 people. Filter by centre to see the rest.</p>}
            </>
          )}
        </div>
      </Card>
    </>
  );
}
