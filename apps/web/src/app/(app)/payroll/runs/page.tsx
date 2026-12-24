"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { PayrollRunDto } from "@peopleos/shared-types";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { monthLabel, money, previousMonth, thisMonth } from "@/components/payroll/payroll-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/utils";

function StartDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [month, setMonth] = useState(previousMonth());
  const start = useMutation({
    mutationFn: () => api.payroll.createRun(month),
    onSuccess: (r) => {
      toast.success(`Payroll for ${monthLabel(r.run.month)} calculated`);
      router.push(`/payroll/runs/${r.run.id}`);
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
            if (!/^\d{4}-\d{2}$/.test(month)) return toast.error("Choose a month.");
            start.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>Start payroll</DialogTitle>
            <DialogDescription>Works out everyone&apos;s pay from attendance, leave, approved encashments and approved expense claims. You can check and change it before it is made final.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field label="Month" htmlFor="r-month" required>
              <Input id="r-month" type="month" max={thisMonth()} value={month} onChange={(e) => setMonth(e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={start.isPending}>
              Calculate
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function PayrollRunsPage() {
  const { can } = useAuth();
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const q = useQuery({ queryKey: ["payroll", "runs"], queryFn: () => api.payroll.runs(), enabled: can("payroll:manage") });
  if (!can("payroll:manage")) return <PageHeader title="Payroll runs" description="You do not have permission to run payroll." />;

  const columns: Column<PayrollRunDto>[] = [
    { key: "month", header: "Month", cell: (r) => <span className="font-medium">{monthLabel(r.month)}</span> },
    {
      key: "status",
      header: "Status",
      cell: (r) => (
        <div>
          <Badge tone={r.status === "FINALIZED" ? "success" : "warning"}>{r.status === "FINALIZED" ? "Final" : "Draft"}</Badge>
          <div className="mt-1 text-xs text-subtle">{r.status === "FINALIZED" ? `Final ${formatDateTime(r.finalizedAt)}` : r.calculatedAt ? `Calculated ${formatDateTime(r.calculatedAt)}` : ""}</div>
        </div>
      ),
    },
    { key: "people", header: "People", hideOnMobile: true, cell: (r) => r.employees },
    { key: "gross", header: "Gross", hideOnMobile: true, cell: (r) => <span className="tabular-nums">{money(r.gross)}</span> },
    { key: "net", header: "Net pay", cell: (r) => <span className="font-medium tabular-nums">{money(r.net)}</span> },
  ];

  return (
    <>
      <PageHeader
        title="Payroll runs"
        description="One run a month. Calculate it, check it, then make it final."
        actions={
          <Button onClick={() => setStarting(true)}>
            <Plus /> Start payroll
          </Button>
        }
      />
      <Card>
        {q.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={q.data?.items} loading={q.isLoading} onRowClick={(r) => router.push(`/payroll/runs/${r.id}`)} empty={<DefaultEmpty title="No payroll run yet" description="Start payroll for a month to see everyone's pay." />} />
        )}
      </Card>
      {starting && <StartDialog onClose={() => setStarting(false)} />}
    </>
  );
}
