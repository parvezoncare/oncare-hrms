"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { ExpenseClaimDto } from "@peopleos/shared-types";
import { expenseClaimInputSchema } from "@peopleos/validation";
import { longDate, todayIst } from "@/components/attendance/format";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page";
import { EXPENSE_STATUS, ReceiptLink, inr } from "@/components/expenses/expense-meta";
import { ApprovalChain } from "@/components/leave/approval-chain";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";

const MAX_BYTES = 5 * 1024 * 1024;

function ClaimDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const categories = useQuery({ queryKey: ["expenses", "categories", "active"], queryFn: async () => (await api.expenses.categories({ pageSize: 100, isActive: "true" })).items });
  const [categoryId, setCategoryId] = useState("");
  const [expenseDate, setExpenseDate] = useState(todayIst());
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const category = categories.data?.find((c) => c.id === (categoryId || categories.data?.[0]?.id));

  const send = useMutation({
    mutationFn: () => {
      const f = file.current?.files?.[0];
      const parsed = expenseClaimInputSchema.safeParse({ categoryId: category?.id ?? "", expenseDate, amount, description });
      const found: Record<string, string> = {};
      if (!parsed.success) for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
      if (category?.requiresReceipt && !f) found.receipt = "Attach the bill or receipt.";
      if (f && f.size > MAX_BYTES) found.receipt = "The file is larger than 5 MB.";
      setErrors(found);
      if (Object.keys(found).length > 0) throw new Error("");
      const form = new FormData();
      form.append("categoryId", category!.id);
      form.append("expenseDate", expenseDate);
      form.append("amount", amount);
      form.append("description", description.trim());
      if (f) form.append("receipt", f);
      return api.expenses.claim(form);
    },
    onSuccess: (r) => {
      toast.success(`Claim of ${inr(r.amount)} sent`);
      void qc.invalidateQueries({ queryKey: ["expenses"] });
      void qc.invalidateQueries({ queryKey: ["approvals"] });
      onClose();
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>New expense claim</DialogTitle>
            <DialogDescription>Your manager or finance approves it, then it is paid back to you.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field required label="Category" htmlFor="x-cat" error={errors.categoryId} help={category ? [category.maxPerClaim !== null ? `Up to ${inr(category.maxPerClaim)} per claim` : "No limit per claim", category.requiresReceipt ? "receipt needed" : "receipt optional"].join(", ") : undefined}>
              <Select id="x-cat" value={category?.id ?? ""} onChange={(e) => setCategoryId(e.target.value)}>
                {(categories.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date of expense" htmlFor="x-date" required error={errors.expenseDate}>
                <Input id="x-date" type="date" max={todayIst()} value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} />
              </Field>
              <Field label="Amount (₹)" htmlFor="x-amount" required error={errors.amount}>
                <Input id="x-amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
            </div>
            <Field label="What was it for" htmlFor="x-desc" required error={errors.description}>
              <Textarea id="x-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <Field label={category?.requiresReceipt ? "Bill or receipt" : "Bill or receipt (optional)"} htmlFor="x-file" required={!!category?.requiresReceipt} error={errors.receipt} help="PDF, JPEG, PNG, WebP or Excel, up to 5 MB.">
              <Input id="x-file" ref={file} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls,application/pdf,image/jpeg,image/png,image/webp,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={send.isPending} disabled={!category}>
              Send claim
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function MyExpensesPage() {
  const qc = useQueryClient();
  const [claiming, setClaiming] = useState(false);
  const [pageNo, setPageNo] = useState(1);
  const list = useQuery({ queryKey: ["expenses", "mine", pageNo], queryFn: () => api.expenses.mine({ page: pageNo, pageSize: 10 }), placeholderData: (p) => p });
  const cancel = useMutation({
    mutationFn: (r: ExpenseClaimDto) => api.expenses.cancel(r.id),
    onSuccess: () => {
      toast.success("Claim withdrawn");
      void qc.invalidateQueries({ queryKey: ["expenses"] });
      void qc.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const columns: Column<ExpenseClaimDto>[] = [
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
      cell: (r) => (
        <div>
          <Badge tone={EXPENSE_STATUS[r.status].tone}>{EXPENSE_STATUS[r.status].label}</Badge>
          {r.status === "PAID" && r.paymentReference && <div className="mt-1 text-xs text-subtle">Ref {r.paymentReference}</div>}
          {r.decisionNote && (
            <div className="mt-1 max-w-48 truncate text-xs text-subtle" title={r.decisionNote}>
              {r.decisionNote}
            </div>
          )}
          <ApprovalChain approval={r.approval} status={r.status === "PAID" || r.status === "APPROVED" ? "APPROVED" : r.status} className="mt-1.5 max-w-56" />
        </div>
      ),
    },
    {
      key: "act",
      header: "",
      className: "w-24",
      cell: (r) =>
        r.can.cancel ? (
          <Button variant="ghost" size="sm" loading={cancel.isPending && cancel.variables?.id === r.id} onClick={() => cancel.mutate(r)}>
            Withdraw
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader
        title="My expenses"
        description="Claim back money you spent for work."
        actions={
          <Button onClick={() => setClaiming(true)}>
            <Plus /> New claim
          </Button>
        }
      />
      <Card>
        <DataTable
          columns={columns}
          rows={list.data?.items}
          loading={list.isLoading}
          page={pageNo}
          pageSize={10}
          total={list.data?.total}
          onPageChange={setPageNo}
          empty={<DefaultEmpty title="No expense claims yet" description="Add a claim with the bill and it shows up here with its status." />}
        />
      </Card>
      {claiming && <ClaimDialog onClose={() => setClaiming(false)} />}
    </div>
  );
}
