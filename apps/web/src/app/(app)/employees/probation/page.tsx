"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ProbationItemDto } from "@peopleos/shared-types";
import { longDate, todayIst } from "@/components/attendance/format";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { EmployeeAvatar } from "@/components/employees/employee-avatar";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function ActDialog({ item, action, onClose }: { item: ProbationItemDto; action: "CONFIRM" | "EXTEND"; onClose: () => void }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(action === "CONFIRM" ? todayIst() : addDays(item.probationEndDate, 30));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.probation.act(item.employee.id, action === "CONFIRM" ? { action, date, note } : { action, extendTo: date, note }),
    onSuccess: () => {
      toast.success(action === "CONFIRM" ? `${item.employee.name} is confirmed` : `Probation extended to ${longDate(date)}`);
      void qc.invalidateQueries({ queryKey: ["probation"] });
      void qc.invalidateQueries({ queryKey: ["employee", item.employee.id] });
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{action === "CONFIRM" ? "Confirm" : "Extend probation for"} {item.employee.name}</DialogTitle>
            <DialogDescription>
              Probation {item.daysLeft < 0 ? "ended" : "ends"} on {longDate(item.probationEndDate)}. {action === "CONFIRM" ? "They are told they are confirmed." : "They are told their probation is longer."}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label={action === "CONFIRM" ? "Confirmed from" : "New end of probation"} htmlFor="p-date" required>
              <Input id="p-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Note (optional)" htmlFor="p-note" help="Shown to the employee.">
              <Textarea id="p-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            {error && (
              <p role="alert" className="text-[13px] text-danger">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {action === "CONFIRM" ? "Confirm" : "Extend"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function ProbationPage() {
  const { can } = useAuth();
  const [within, setWithin] = useState("60");
  const [acting, setActing] = useState<{ item: ProbationItemDto; action: "CONFIRM" | "EXTEND" } | null>(null);
  const q = useQuery({ queryKey: ["probation", within], queryFn: () => api.probation.list({ withinDays: within }) });
  const canAct = can("employee:update");

  const columns: Column<ProbationItemDto & { id: string }>[] = [
    {
      key: "who",
      header: "Employee",
      cell: (r) => (
        <div className="flex items-center gap-3">
          <EmployeeAvatar id={r.employee.id} name={r.employee.name} hasPhoto={r.employee.hasPhoto} />
          <div className="min-w-0">
            <Link href={`/employees/${r.employee.id}`} className="block truncate font-medium hover:text-primary hover:underline">
              {r.employee.name}
            </Link>
            <div className="text-xs text-subtle">{[r.employee.employeeCode, r.employee.designation, r.employee.centre].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
      ),
    },
    { key: "joined", header: "Joined", hideOnMobile: true, cell: (r) => (r.dateOfJoining ? longDate(r.dateOfJoining) : "—") },
    { key: "ends", header: "Probation ends", cell: (r) => longDate(r.probationEndDate) },
    { key: "pstatus", header: "Status", cell: (r) => <Badge tone={r.probationStatus === "EXTENDED" ? "warning" : "info"}>{r.probationStatus === "EXTENDED" ? "Extended" : "Ongoing"}</Badge> },
    {
      key: "left",
      header: "",
      cell: (r) => (r.daysLeft < 0 ? <Badge tone="danger">{-r.daysLeft} day{r.daysLeft === -1 ? "" : "s"} overdue</Badge> : r.daysLeft <= 7 ? <Badge tone="warning">{r.daysLeft === 0 ? "today" : `in ${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"}`}</Badge> : <Badge tone="neutral">in {r.daysLeft} days</Badge>),
    },
    {
      key: "act",
      header: "",
      className: "w-52",
      cell: (r) =>
        canAct ? (
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setActing({ item: r, action: "EXTEND" })}>
              Extend
            </Button>
            <Button size="sm" onClick={() => setActing({ item: r, action: "CONFIRM" })}>
              Confirm
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader title="Probation" description="People whose probation is ending or has ended without a confirmation. Confirm them, or give them more time." />
      <Card>
        <div className="border-b border-border p-4">
          <Select value={within} onChange={(e) => setWithin(e.target.value)} aria-label="Ending within" className="max-w-56">
            <option value="30">Ending in 30 days</option>
            <option value="60">Ending in 60 days</option>
            <option value="90">Ending in 90 days</option>
            <option value="365">Ending in a year</option>
          </Select>
        </div>
        {q.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={q.data?.items.map((i) => ({ ...i, id: i.employee.id }))} loading={q.isLoading} page={1} pageSize={500} total={q.data?.items.length} onPageChange={() => undefined} empty={<DefaultEmpty title="Nobody is due" description="No one's probation ends in this time." />} />
        )}
      </Card>
      {acting && <ActDialog item={acting.item} action={acting.action} onClose={() => setActing(null)} />}
    </>
  );
}