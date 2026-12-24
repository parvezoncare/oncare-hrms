"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { PerformanceCycleDto } from "@peopleos/shared-types";
import { performanceCycleInputSchema } from "@peopleos/validation";
import { longDate } from "@/components/attendance/format";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { CYCLE_STATUS } from "@/components/performance/performance-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

function CycleDialog({ cycle, onClose }: { cycle: PerformanceCycleDto | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ name: cycle?.name ?? "", startDate: cycle?.startDate ?? "", endDate: cycle?.endDate ?? "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => {
      const parsed = performanceCycleInputSchema.safeParse(v);
      if (!parsed.success) {
        const found: Record<string, string> = {};
        for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
        setErrors(found);
        throw new Error("");
      }
      setErrors({});
      return cycle ? api.performance.updateCycle(cycle.id, v) : api.performance.createCycle(v);
    },
    onSuccess: () => {
      toast.success(cycle ? "Cycle saved" : "Cycle created. Start it when you are ready.");
      void qc.invalidateQueries({ queryKey: ["performance", "cycles"] });
      onClose();
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{cycle ? "Edit review cycle" : "New review cycle"}</DialogTitle>
            <DialogDescription>Nothing happens until you start the cycle. Then every active person gets a review.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Name" htmlFor="c-name" required error={errors.name}>
              <Input id="c-name" placeholder="Annual review 2025-26" value={v.name} maxLength={80} onChange={(e) => set("name", e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Period starts" htmlFor="c-from" required error={errors.startDate}>
                <Input id="c-from" type="date" value={v.startDate} onChange={(e) => set("startDate", e.target.value)} />
              </Field>
              <Field label="Period ends" htmlFor="c-to" required error={errors.endDate} help="Reviews are due by this date.">
                <Input id="c-to" type="date" min={v.startDate} value={v.endDate} onChange={(e) => set("endDate", e.target.value)} />
              </Field>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {cycle ? "Save" : "Create cycle"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Confirm = { kind: "launch" | "release" | "close" | "delete"; cycle: PerformanceCycleDto };
const CONFIRM_TEXT: Record<Confirm["kind"], { title: (c: PerformanceCycleDto) => string; body: (c: PerformanceCycleDto) => string; action: string }> = {
  launch: { title: (c) => `Start ${c.name}?`, body: () => "Every active person gets a review and is asked to set goals. The cycle can no longer be edited.", action: "Start cycle" },
  release: { title: (c) => `Release results of ${c.name}?`, body: () => "Employees can then see their manager's ratings and comments, and their final rating. Reviews completed later are shown straight away.", action: "Release results" },
  close: { title: (c) => `Close ${c.name}?`, body: () => "Nobody can change goals or submit reviews after this.", action: "Close cycle" },
  delete: { title: (c) => `Delete ${c.name}?`, body: () => "This cycle has not started, so nothing else is lost.", action: "Delete" },
};

export default function CyclesPage() {
  const { can } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<PerformanceCycleDto | "new" | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const q = useQuery({ queryKey: ["performance", "cycles"], queryFn: () => api.performance.cycles(), enabled: can("performance:manage") });
  const run = useMutation({
    mutationFn: async ({ kind, cycle }: Confirm): Promise<unknown> => (kind === "launch" ? api.performance.launch(cycle.id) : kind === "release" ? api.performance.release(cycle.id) : kind === "close" ? api.performance.close(cycle.id) : api.performance.deleteCycle(cycle.id)),
    onSuccess: (_r, v) => {
      toast.success({ launch: "Cycle started. Everyone has been asked to set goals.", release: "Results released", close: "Cycle closed", delete: "Cycle deleted" }[v.kind]);
      void qc.invalidateQueries({ queryKey: ["performance"] });
      setConfirm(null);
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setConfirm(null);
    },
  });
  if (!can("performance:manage")) return <PageHeader title="Review cycles" description="You do not have permission to manage review cycles." />;

  const columns: Column<PerformanceCycleDto>[] = [
    {
      key: "name",
      header: "Cycle",
      cell: (c) => (
        <div>
          <div className="font-medium">{c.name}</div>
          <div className="text-xs text-subtle">
            {longDate(c.startDate)} to {longDate(c.endDate)}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (c) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={CYCLE_STATUS[c.status].tone}>{CYCLE_STATUS[c.status].label}</Badge>
          {c.resultsReleased && <Badge tone="success">Results released</Badge>}
        </div>
      ),
    },
    {
      key: "progress",
      header: "Reviews",
      hideOnMobile: true,
      cell: (c) => (c.counts.total === 0 ? "—" : `${c.counts.completed} of ${c.counts.total} done · ${c.counts.managerPending} with managers · ${c.counts.selfPending} not submitted`),
    },
    {
      key: "act",
      header: "",
      className: "w-72",
      cell: (c) => (
        <div className="flex flex-wrap justify-end gap-2" onClick={(e) => e.stopPropagation()}>
          {c.status === "DRAFT" && (
            <>
              <Button size="sm" variant="secondary" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}>
                Edit
              </Button>
              <Button size="sm" variant="secondary" aria-label={`Delete ${c.name}`} onClick={() => setConfirm({ kind: "delete", cycle: c })}>
                Delete
              </Button>
              <Button size="sm" aria-label={`Start ${c.name}`} onClick={() => setConfirm({ kind: "launch", cycle: c })}>
                Start
              </Button>
            </>
          )}
          {c.status !== "DRAFT" && !c.resultsReleased && (
            <Button size="sm" variant="secondary" aria-label={`Release results of ${c.name}`} onClick={() => setConfirm({ kind: "release", cycle: c })}>
              Release results
            </Button>
          )}
          {c.status === "ACTIVE" && (
            <Button size="sm" variant="secondary" aria-label={`Close ${c.name}`} onClick={() => setConfirm({ kind: "close", cycle: c })}>
              Close
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Review cycles"
        description="A cycle is one round of goals and reviews. Start it, follow progress, release results, then close it."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> New cycle
          </Button>
        }
      />
      <Card>
        {q.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={q.data?.items} loading={q.isLoading} onRowClick={(c) => c.status !== "DRAFT" && router.push(`/performance/cycles/${c.id}`)} empty={<DefaultEmpty title="No review cycle yet" description="Create one to give everybody a review." />} />
        )}
      </Card>
      {editing && <CycleDialog cycle={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {confirm && (
        <Dialog open onOpenChange={(o) => !o && setConfirm(null)}>
          <DialogContent size="md">
            <DialogHeader>
              <DialogTitle>{CONFIRM_TEXT[confirm.kind].title(confirm.cycle)}</DialogTitle>
              <DialogDescription>{CONFIRM_TEXT[confirm.kind].body(confirm.cycle)}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setConfirm(null)}>
                Not now
              </Button>
              <Button variant={confirm.kind === "delete" ? "danger" : "primary"} loading={run.isPending} onClick={() => run.mutate(confirm)}>
                {CONFIRM_TEXT[confirm.kind].action}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
