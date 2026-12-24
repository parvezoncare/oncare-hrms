"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, XCircle } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { ApprovalItemDto, RequestStatus } from "@peopleos/shared-types";
import { decisionSchema } from "@peopleos/validation";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { REQUEST_STATUS } from "@/components/leave/status";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { ApprovalChain } from "@/components/leave/approval-chain";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, initials } from "@/lib/utils";

const PAGE_SIZE = 15;

function DecisionDialog({ item, decision, onClose }: { item: ApprovalItemDto; decision: "APPROVE" | "REJECT"; onClose: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, setError, formState } = useForm<{ note: string }>({ defaultValues: { note: "" } });
  const save = useMutation({
    mutationFn: async (v: { note: string }) => {
      const body = { decision, note: v.note };
      await (item.type === "REGULARIZATION" ? api.regularizations.decide(item.id, body) : item.type === "SEPARATION" ? api.separations.decide(item.id, body) : item.type === "EXPENSE" ? api.expenses.decide(item.id, body) : api.leave.decide(item.id, body));
    },
    onSuccess: () => {
      toast.success(decision === "APPROVE" ? "Approved" : "Rejected");
      void qc.invalidateQueries({ queryKey: ["approvals"] });
      void qc.invalidateQueries({ queryKey: ["leave"] });
      void qc.invalidateQueries({ queryKey: ["attendance"] });
      void qc.invalidateQueries({ queryKey: ["expenses"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form
          noValidate
          onSubmit={handleSubmit((v) => {
            const parsed = decisionSchema.safeParse({ decision, note: v.note });
            if (!parsed.success) return setError("note", { message: parsed.error.issues[0]?.message ?? "Check this field" });
            save.mutate(v);
          })}
        >
          <DialogHeader>
            <DialogTitle>{decision === "APPROVE" ? "Approve" : "Reject"} {item.title.toLowerCase()}</DialogTitle>
            <DialogDescription>
              {item.employee.name} · {item.detail}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <p className="rounded-lg bg-surface-muted p-3 text-[13px]">
              <span className="font-medium">Their reason: </span>
              {item.reason}
            </p>
            {item.approval.steps.length > 1 && (
              <div className="space-y-1.5">
                <ApprovalChain approval={item.approval} status={item.status} />
                {item.approval.trail.map((t, i) => (
                  <p key={i} className="text-xs text-muted">
                    {t.name} {t.decision === "APPROVE" ? "approved" : "rejected"} step {t.step + 1}.{t.note ? ` ${t.note}` : ""}
                  </p>
                ))}
              </div>
            )}
            <Field label={decision === "REJECT" ? "Why are you rejecting it?" : "Note (optional)"} htmlFor="d-note" required={decision === "REJECT"} error={formState.errors.note?.message as string | undefined}>
              <Textarea id="d-note" rows={3} {...register("note")} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant={decision === "APPROVE" ? "primary" : "danger"} loading={save.isPending}>
              {decision === "APPROVE" ? "Approve" : "Reject"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The table needs one unique `id` per row; a leave request and a correction can share a raw id, so combine with the kind. */
type Row = { id: string; item: ApprovalItemDto };

export default function ApprovalsPage() {
  const [status, setStatus] = useState<RequestStatus>("PENDING");
  const [type, setType] = useState("");
  const [pageNo, setPageNo] = useState(1);
  const [acting, setActing] = useState<{ item: ApprovalItemDto; decision: "APPROVE" | "REJECT" } | null>(null);
  const params = { status, type: type || undefined, page: pageNo, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: ["approvals", params], queryFn: () => api.approvals.list(params), placeholderData: (p) => p });

  const columns: Column<Row>[] = [
    {
      key: "who",
      header: "Employee",
      cell: ({ item: r }) => (
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">{initials(r.employee.name)}</span>
          <div className="min-w-0">
            <div className="truncate font-medium">{r.employee.name}</div>
            <div className="text-xs text-subtle">{[r.employee.employeeCode, r.employee.centre].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
      ),
    },
    {
      key: "what",
      header: "Request",
      cell: ({ item: r }) => (
        <div className="max-w-xs">
          <div className="font-medium">{r.title}</div>
          <div className="text-xs text-subtle">{r.detail}</div>
          <div className="mt-1 line-clamp-2 text-xs text-muted" title={r.reason}>
            {r.reason}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      hideOnMobile: true,
      cell: ({ item: r }) => (
        <div>
          <Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge>
          {r.decidedBy && (
            <div className="mt-1 text-xs text-subtle">
              {r.decidedBy} · {formatDateTime(r.decidedAt)}
            </div>
          )}
          {r.decisionNote && <div className="mt-0.5 max-w-48 truncate text-xs text-subtle" title={r.decisionNote}>{r.decisionNote}</div>}
          <ApprovalChain approval={r.approval} status={r.status} className="mt-1.5 max-w-56" />
        </div>
      ),
    },
    {
      key: "act",
      header: "",
      className: "w-48",
      cell: ({ item: r }) =>
        r.can.decide ? (
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" aria-label={`Reject ${r.title} for ${r.employee.name}`} onClick={() => setActing({ item: r, decision: "REJECT" })}>
              <XCircle /> Reject
            </Button>
            <Button size="sm" aria-label={`Approve ${r.title} for ${r.employee.name}`} onClick={() => setActing({ item: r, decision: "APPROVE" })}>
              <CheckCircle2 /> Approve
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader title="Approvals" description="Leave, attendance corrections, resignations and expense claims from the people you manage." />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <div className="flex gap-1" role="group" aria-label="Status">
            {(["PENDING", "APPROVED", "REJECTED", "CANCELLED"] as RequestStatus[]).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={status === s}
                onClick={() => {
                  setStatus(s);
                  setPageNo(1);
                }}
                className={`rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors ${status === s ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface hover:border-primary/40"}`}
              >
                {REQUEST_STATUS[s].label}
              </button>
            ))}
          </div>
          <Select value={type} onChange={(e) => { setType(e.target.value); setPageNo(1); }} aria-label="Kind of request" className="max-w-48">
            <option value="">Everything</option>
            <option value="LEAVE">Leave, comp-off and encashment</option>
            <option value="REGULARIZATION">Attendance corrections</option>
            <option value="SEPARATION">Resignations</option>
            <option value="EXPENSE">Expense claims</option>
          </Select>
        </div>
        {list.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={list.data?.items.map((item) => ({ id: `${item.type}-${item.id}`, item }))}
            loading={list.isLoading}
            page={pageNo}
            pageSize={PAGE_SIZE}
            total={list.data?.total}
            onPageChange={setPageNo}
            empty={<DefaultEmpty title={status === "PENDING" ? "Nothing is waiting for you" : "Nothing here"} description={status === "PENDING" ? "New requests from your team show up here." : "No requests with this status."} />}
          />
        )}
      </Card>
      {acting && <DecisionDialog item={acting.item} decision={acting.decision} onClose={() => setActing(null)} />}
    </>
  );
}
