"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { ApprovalKindDto, ApprovalPolicyDto } from "@peopleos/shared-types";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const KIND: Record<ApprovalKindDto, { title: string; blurb: string; unit: string }> = {
  LEAVE: { title: "Leave requests", blurb: "Casual, sick, earned, work from home and every other leave type.", unit: "days of leave" },
  COMP_OFF: { title: "Comp-off claims", blurb: "A claim for a day off in return for working on a weekly off or a holiday.", unit: "days claimed" },
  ENCASHMENT: { title: "Leave encashment", blurb: "A request to turn leave days into pay.", unit: "days to encash" },
  REGULARIZATION: { title: "Attendance corrections", blurb: "Asking for a day to be counted as present or half day.", unit: "days" },
  EXPENSE: { title: "Expense claims", blurb: "Reimbursement claims with a receipt. After approval, finance marks the claim as paid.", unit: "rupees" },
  SEPARATION: { title: "Resignations", blurb: "An employee giving notice. People who decide leave decide resignations; HR can also end employment directly without this flow.", unit: "days of notice" },
};
type Step = ApprovalPolicyDto["steps"][number];
type Roles = { key: string; name: string; canApprove: { LEAVE: boolean; REGULARIZATION: boolean; EXPENSE: boolean } }[];

function Flow({ policy, roles }: { policy: ApprovalPolicyDto; roles: Roles }) {
  const qc = useQueryClient();
  const [steps, setSteps] = useState<Step[]>(policy.steps);
  useEffect(() => setSteps(policy.steps), [policy]);
  const meta = KIND[policy.kind];
  const eligible = roles.filter((r) => (policy.kind === "REGULARIZATION" ? r.canApprove.REGULARIZATION : policy.kind === "EXPENSE" ? r.canApprove.EXPENSE : r.canApprove.LEAVE));
  const dirty = JSON.stringify(steps) !== JSON.stringify(policy.steps);

  const save = useMutation({
    mutationFn: (next: Step[]) => api.approvalFlows.set(policy.kind, { steps: next }),
    onSuccess: () => {
      toast.success(`${meta.title}: approval flow saved`);
      void qc.invalidateQueries({ queryKey: ["approval-flows"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const change = (i: number, patch: Partial<Step>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const add = () => setSteps((s) => [...s, { approver: "ROLE", roleKey: eligible[0]?.key ?? null, minDays: 0 }]);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{meta.title}</CardTitle>
          {policy.isDefault && <Badge tone="neutral">Default: reporting manager only</Badge>}
        </div>
        <CardDescription>{meta.blurb}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ol className="space-y-2" aria-label={`Approval steps for ${meta.title}`}>
          {steps.map((s, i) => (
            <li key={i} className="rounded-lg border border-border bg-surface-muted/40 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-subtle">Step {i + 1}</span>
                <button type="button" onClick={() => setSteps((x) => x.filter((_, j) => j !== i))} aria-label={`Remove step ${i + 1}`} className="rounded p-1 text-subtle hover:bg-surface-muted hover:text-danger">
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-xs text-muted">
                  Approved by
                  <Select aria-label={`Step ${i + 1} approver`} value={s.approver} onChange={(e) => change(i, { approver: e.target.value as Step["approver"], roleKey: e.target.value === "ROLE" ? (s.roleKey ?? eligible[0]?.key ?? null) : null })} className="mt-1">
                    <option value="MANAGER">Reporting manager</option>
                    <option value="SKIP_LEVEL">Manager&apos;s manager</option>
                    <option value="ROLE">Anyone with a role</option>
                  </Select>
                </label>
                {s.approver === "ROLE" ? (
                  <label className="text-xs text-muted">
                    Role
                    <Select aria-label={`Step ${i + 1} role`} value={s.roleKey ?? ""} onChange={(e) => change(i, { roleKey: e.target.value || null })} className="mt-1">
                      <option value="">Choose a role…</option>
                      {eligible.map((r) => (
                        <option key={r.key} value={r.key}>
                          {r.name}
                        </option>
                      ))}
                    </Select>
                  </label>
                ) : (
                  <span />
                )}
                <label className="text-xs text-muted">
                  Only when at least ({meta.unit})
                  <Input aria-label={`Step ${i + 1} minimum`} type="number" min={0} step={0.5} value={s.minDays} disabled={i === 0} onChange={(e) => change(i, { minDays: Number(e.target.value) || 0 })} className="mt-1" />
                </label>
              </div>
              {i < steps.length - 1 && <ArrowDown className="mx-auto mt-2 size-4 text-subtle" aria-hidden />}
            </li>
          ))}
        </ol>
        {steps.length === 0 && <p className="text-[13px] text-muted">No steps: the reporting manager (or anyone whose access covers the person) decides alone.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={add} disabled={steps.length >= 5}>
            <Plus /> Add a step
          </Button>
          <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(steps.map((s, i) => (i === 0 ? { ...s, minDays: 0 } : s)))}>
            Save flow
          </Button>
          {!policy.isDefault && (
            <Button variant="ghost" size="sm" onClick={() => save.mutate([])}>
              Back to default
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default function ApprovalFlowsPage() {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ["approval-flows"], queryFn: () => api.approvalFlows.list() });
  if (!can("organization:manage")) return <PageHeader title="Approval flows" description="You do not have permission to change approval flows." />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader
        title="Approval flows"
        description="Who has to approve each kind of request, in order. A request goes to step 1, and only after it is approved there does it move to step 2. Requests already in progress keep the steps they started with."
      />
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        q.data.items.map((p) => <Flow key={p.kind} policy={p} roles={q.data.roles} />)
      )}
    </div>
  );
}