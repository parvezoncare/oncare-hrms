"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote } from "lucide-react";
import { toast } from "sonner";
import type { ExpenseClaimDto, ExpenseStatus } from "@peopleos/shared-types";
import { longDate } from "@/components/attendance/format";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { EXPENSE_STATUS, ReceiptLink, inr } from "@/components/expenses/expense-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/utils";

const FILTERS: ExpenseStatus[] = ["APPROVED", "PAID", "PENDING", "REJECTED", "CANCELLED"];

function PayDialog({ claim, onClose }: { claim: ExpenseClaimDto; onClose: () => void }) {
  const qc = useQueryClient();
  const [reference, setReference] = useState("");
  const save = useMutation({
    mutationFn: () => api.expenses.pay(claim.id, { reference }),
    onSuccess: () => {
      toast.success(`Marked ${inr(claim.amount)} as paid to ${claim.employee.name}`);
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
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>Mark as paid</DialogTitle>
            <DialogDescription>
              {claim.employee.name} · {claim.category.name} · {inr(claim.amount)}. Do this after the money has been sent.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field label="Payment reference" htmlFor="p-ref" help="Optional. A bank transfer number or voucher number.">
              <Input id="p-ref" value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              <Banknote /> Mark as paid
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function ManageExpensesPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState<ExpenseStatus>("APPROVED");
  const [pageNo, setPageNo] = useState(1);
  const [paying, setPaying] = useState<ExpenseClaimDto | null>(null);
  const list = useQuery({ queryKey: ["expenses", "all", status, pageNo], queryFn: () => api.expenses.list({ status, page: pageNo, pageSize: 15 }), placeholderData: (p) => p, enabled: can("expense:manage") });

  if (!can("expense:manage")) return <PageHeader title="Expense claims" description="You do not have permission to see all expense claims." />;

  const columns: Column<ExpenseClaimDto>[] = [
    {
      key: "who",
      header: "Employee",
      cell: (r) => (
        <div>
          <div className="font-medium">{r.employee.name}</div>
          <div className="text-xs text-subtle">{[r.employee.employeeCode, r.employee.centre].filter(Boolean).join(" · ")}</div>
        </div>
      ),
    },
    {
      key: "what",
      header: "Claim",
      cell: (r) => (
        <div className="max-w-xs">
          <div className="font-medium">
            {r.category.name} · {inr(r.amount)}
          </div>
          <div className="text-xs text-subtle">{longDate(r.expenseDate)}</div>
          <div className="mt-1 line-clamp-2 text-xs text-muted" title={r.description}>
            {r.description}
          </div>
        </div>
      ),
    },
    { key: "receipt", header: "Receipt", hideOnMobile: true, cell: (r) => <ReceiptLink claim={r} /> },
    {
      key: "status",
      header: "Status",
      hideOnMobile: true,
      cell: (r) => (
        <div>
          <Badge tone={EXPENSE_STATUS[r.status].tone}>{EXPENSE_STATUS[r.status].label}</Badge>
          {r.decidedBy && (
            <div className="mt-1 text-xs text-subtle">
              {r.decidedBy} · {formatDateTime(r.decidedAt)}
            </div>
          )}
          {r.status === "PAID" && (
            <div className="mt-1 text-xs text-subtle">
              {formatDateTime(r.paidAt)}
              {r.paymentReference ? ` · ${r.paymentReference}` : ""}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "act",
      header: "",
      className: "w-36",
      cell: (r) =>
        r.can.pay ? (
          <Button size="sm" aria-label={`Mark ${r.employee.name}'s claim as paid`} onClick={() => setPaying(r)}>
            <Banknote /> Mark paid
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader title="Expense claims" description="Approved claims wait here until they are paid." />
      <Card>
        <div className="flex flex-wrap gap-1 border-b border-border p-4" role="group" aria-label="Status">
          {FILTERS.map((s) => (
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
              {EXPENSE_STATUS[s].label}
            </button>
          ))}
        </div>
        {list.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={list.data?.items}
            loading={list.isLoading}
            page={pageNo}
            pageSize={15}
            total={list.data?.total}
            onPageChange={setPageNo}
            empty={<DefaultEmpty title={status === "APPROVED" ? "Nothing to pay" : "Nothing here"} description={status === "APPROVED" ? "Claims that are approved show up here." : "No claims with this status."} />}
          />
        )}
      </Card>
      {paying && <PayDialog claim={paying} onClose={() => setPaying(null)} />}
    </>
  );
}
