"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { SeparationDto } from "@peopleos/shared-types";
import { longDate, todayIst } from "@/components/attendance/format";
import { ErrorState, PageHeader } from "@/components/common/page";
import { ApprovalChain } from "@/components/leave/approval-chain";
import { SEPARATION_STATUS, SEPARATION_TYPE_LABEL } from "@/components/lifecycle/exit-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

function Current({ s }: { s: SeparationDto }) {
  const qc = useQueryClient();
  const meta = SEPARATION_STATUS[s.status];
  const cancel = useMutation({
    mutationFn: () => api.separations.cancel(s.id),
    onSuccess: () => {
      toast.success("Your resignation was withdrawn");
      void qc.invalidateQueries({ queryKey: ["separations"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const done = s.checklist.filter((c) => c.done).length;
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{SEPARATION_TYPE_LABEL[s.type]}</CardTitle>
          <Badge tone={meta.tone}>{meta.label}</Badge>
        </div>
        <CardDescription>
          Last working day {longDate(s.lastWorkingDate)}
          {s.status === "APPROVED" && s.daysLeft >= 0 ? ` · ${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"} to go` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="rounded-lg bg-surface-muted p-3 text-[13px]">
          <span className="font-medium">Reason: </span>
          {s.reason}
        </p>
        <ApprovalChain approval={s.approval} status={s.status === "COMPLETED" ? "APPROVED" : s.status} />
        {s.decisionNote && <p className="text-[13px] text-muted">{s.decidedBy ? `${s.decidedBy}: ` : ""}{s.decisionNote}</p>}
        {s.status === "APPROVED" && (
          <div>
            <p className="mb-2 text-[13px] font-medium">Exit formalities ({done} of {s.checklist.length} done)</p>
            <ul className="space-y-1.5">
              {s.checklist.map((c) => (
                <li key={c.key} className={cn("flex items-center gap-2 text-[13px]", c.done ? "text-muted line-through" : "text-foreground")}>
                  <span className={cn("size-2 rounded-full", c.done ? "bg-success" : "bg-border-strong")} aria-hidden />
                  {c.label}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-subtle">HR ticks these off. Your account is switched off after your last working day, once HR closes the exit.</p>
          </div>
        )}
        {s.can.cancel && s.status === "PENDING" && (
          <Button variant="secondary" loading={cancel.isPending} onClick={() => cancel.mutate()}>
            Withdraw resignation
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export default function MyExitPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["separations", "mine"], queryFn: () => api.separations.mine() });
  const [lastDay, setLastDay] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const resign = useMutation({
    mutationFn: () => api.separations.resign({ lastWorkingDate: lastDay, reason }),
    onSuccess: () => {
      toast.success("Your resignation was sent for approval");
      setReason("");
      void qc.invalidateQueries({ queryKey: ["separations"] });
      void qc.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const items = q.data?.items ?? [];
  const active = items.find((s) => s.status === "PENDING" || s.status === "APPROVED");
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="My resignation" description="Give notice and follow what happens next. Your manager (and anyone else in the approval flow) decides, and HR takes you through the exit formalities." />
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-40 w-full" />
      ) : active ? (
        <Current s={active} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Give notice</CardTitle>
            <CardDescription>Choose your last working day and tell us why. You can withdraw it until it is approved.</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              noValidate
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                setError("");
                if (!lastDay) return setError("Choose your last working day.");
                if (reason.trim().length < 3) return setError("Say why you are leaving.");
                resign.mutate();
              }}
            >
              <Field label="Last working day" htmlFor="r-last" required>
                <Input id="r-last" type="date" min={todayIst()} value={lastDay} onChange={(e) => setLastDay(e.target.value)} />
              </Field>
              <Field label="Reason" htmlFor="r-reason" required>
                <Textarea id="r-reason" rows={4} value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              {error && (
                <p role="alert" className="text-[13px] text-danger">
                  {error}
                </p>
              )}
              <Button type="submit" variant="danger" loading={resign.isPending}>
                Submit resignation
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
      {items.filter((s) => s !== active).length > 0 && (
        <section aria-label="Earlier requests" className="space-y-2">
          <h2 className="text-[13px] font-medium text-muted">Earlier</h2>
          {items.filter((s) => s !== active).map((s) => (
            <Card key={s.id} className="p-4 text-[13px]">
              {SEPARATION_TYPE_LABEL[s.type]} · last day {longDate(s.lastWorkingDate)} · <Badge tone={SEPARATION_STATUS[s.status].tone}>{SEPARATION_STATUS[s.status].label}</Badge>
            </Card>
          ))}
        </section>
      )}
    </div>
  );
}