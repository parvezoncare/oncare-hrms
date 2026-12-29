"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, Lock, Plus, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import type { PayrollRunDetailDto, PayslipDto } from "@peopleos/shared-types";
import { payslipAdjustmentsSchema } from "@peopleos/validation";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { monthLabel, money } from "@/components/payroll/payroll-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const API = process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <p className="text-[13px] font-medium text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </Card>
  );
}

interface Line {
  kind: "ADD" | "DEDUCT";
  label: string;
  amount: string;
}

function AdjustDialog({ slip, runId, onClose }: { slip: PayslipDto; runId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [lop, setLop] = useState(slip.lopOverride === null ? "" : String(slip.lopOverride));
  const [hold, setHold] = useState(slip.holdOverride === null ? "" : String(slip.holdOverride));
  const [lines, setLines] = useState<Line[]>(slip.adjustments.map((a) => ({ kind: a.kind, label: a.label, amount: String(a.amount) })));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const parsed = payslipAdjustmentsSchema.safeParse({ lopDays: lop, hold, adjustments: lines });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "Check the amounts.");
        throw new Error("");
      }
      setError(null);
      return api.payroll.adjust(slip.id, { lopDays: lop, hold, adjustments: lines });
    },
    onSuccess: (r) => {
      qc.setQueryData(["payroll", "run", runId], r);
      void qc.invalidateQueries({ queryKey: ["payroll", "runs"] });
      toast.success(`Updated ${slip.employee.name}'s payslip`);
      onClose();
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });
  const change = (i: number, patch: Partial<Line>) => setLines((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>Adjust {slip.employee.name}&apos;s payslip</DialogTitle>
            <DialogDescription>
              {monthLabel(slip.month)}. Changes stay when payroll is recalculated.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Days not paid" htmlFor="a-lop" help={`Attendance says ${slip.lopAuto}. Leave blank to use that.`}>
              <Input id="a-lop" inputMode="decimal" value={lop} onChange={(e) => setLop(e.target.value)} className="max-w-40" />
            </Field>
            <Field label="Hold this payout" htmlFor="a-hold" help={`Joining says ${slip.holdAuto ? "yes (after the 25th), paid with next month's payroll" : "no"}. Leave blank to use that.`}>
              <Select id="a-hold" value={hold} onChange={(e) => setHold(e.target.value)} className="max-w-40">
                <option value="">Use attendance</option>
                <option value="true">Yes, hold it</option>
                <option value="false">No, pay now</option>
              </Select>
            </Field>
            <div>
              <p className="mb-2 text-[13px] font-medium">Extra additions and deductions</p>
              <p className="mb-2 text-xs text-subtle">A bonus, an advance recovery, or tax deducted at source. They are outside PF, ESI and professional tax.</p>
              <div className="space-y-2">
                {lines.map((l, i) => (
                  <div key={i} className="grid grid-cols-[8rem_1fr_8rem_auto] items-center gap-2">
                    <Select aria-label={`Adjustment ${i + 1} kind`} value={l.kind} onChange={(e) => change(i, { kind: e.target.value as Line["kind"] })}>
                      <option value="ADD">Add</option>
                      <option value="DEDUCT">Deduct</option>
                    </Select>
                    <Input aria-label={`Adjustment ${i + 1} label`} placeholder="What for" value={l.label} maxLength={60} onChange={(e) => change(i, { label: e.target.value })} />
                    <Input aria-label={`Adjustment ${i + 1} amount`} inputMode="decimal" placeholder="₹" value={l.amount} onChange={(e) => change(i, { amount: e.target.value })} />
                    <button type="button" aria-label={`Remove adjustment ${i + 1}`} onClick={() => setLines((x) => x.filter((_, j) => j !== i))} className="rounded p-1.5 text-subtle hover:bg-surface-muted hover:text-danger">
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </div>
                ))}
              </div>
              <Button type="button" variant="secondary" size="sm" className="mt-2" disabled={lines.length >= 10} onClick={() => setLines((l) => [...l, { kind: "ADD", label: "", amount: "" }])}>
                <Plus /> Add a line
              </Button>
            </div>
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
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function PayrollRunPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const [adjusting, setAdjusting] = useState<PayslipDto | null>(null);
  const [finalizing, setFinalizing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const q = useQuery({ queryKey: ["payroll", "run", id], queryFn: () => api.payroll.run(id), enabled: can("payroll:manage") });

  const refreshed = (r: PayrollRunDetailDto) => {
    qc.setQueryData(["payroll", "run", id], r);
    void qc.invalidateQueries({ queryKey: ["payroll", "runs"] });
  };
  const recalc = useMutation({ mutationFn: () => api.payroll.calculate(id), onSuccess: (r) => { refreshed(r); toast.success("Payroll recalculated"); }, onError: (e) => toast.error(errorMessage(e)) });
  const finalize = useMutation({
    mutationFn: () => api.payroll.finalize(id),
    onSuccess: (r) => {
      refreshed(r);
      setFinalizing(false);
      toast.success(`Payroll for ${monthLabel(r.run.month)} is final. Payslips are out.`);
    },
    onError: (e) => {
      setFinalizing(false);
      toast.error(errorMessage(e));
    },
  });
  const release = useMutation({
    mutationFn: (payslipId: string) => api.payroll.release(payslipId),
    onSuccess: (slip, payslipId) => {
      qc.setQueryData<PayrollRunDetailDto | undefined>(["payroll", "run", id], (prev) => (prev ? { ...prev, payslips: prev.payslips.map((p) => (p.id === payslipId ? slip : p)) } : prev));
      void qc.invalidateQueries({ queryKey: ["payroll", "runs"] });
      toast.success(`Released ${slip.employee.name}'s held payout`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => api.payroll.deleteRun(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["payroll", "runs"] });
      toast.success("Draft deleted");
      router.push("/payroll/runs");
    },
    onError: (e) => {
      setDeleting(false);
      toast.error(errorMessage(e));
    },
  });

  if (!can("payroll:manage")) return <PageHeader title="Payroll" description="You do not have permission to run payroll." />;
  const d = q.data;
  const draft = d?.run.status === "DRAFT";

  const columns: Column<PayslipDto>[] = [
    {
      key: "who",
      header: "Employee",
      cell: (p) => (
        <div>
          <div className="flex items-center gap-2">
            <span className="font-medium">{p.employee.name}</span>
            {p.held && <Badge tone="warning">Held, paid next month</Badge>}
            {p.holdAuto && p.releasedAt && <Badge tone="success">Released</Badge>}
          </div>
          <div className="text-xs text-subtle">{[p.employee.employeeCode, p.employee.centre].filter(Boolean).join(" · ")}</div>
          {p.warnings.map((w) => (
            <div key={w} className="mt-1 flex items-start gap-1 text-xs text-warning">
              <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden /> {w}
            </div>
          ))}
        </div>
      ),
    },
    {
      key: "days",
      header: "Days paid",
      hideOnMobile: true,
      cell: (p) => (
        <div>
          <span className="tabular-nums">
            {p.paidDays} / {p.monthDays}
          </span>
          {p.lopOverride !== null && <div className="text-xs text-subtle">Set by hand (attendance: {p.lopAuto} not paid)</div>}
        </div>
      ),
    },
    { key: "gross", header: "Gross", hideOnMobile: true, cell: (p) => <span className="tabular-nums">{money(p.gross)}</span> },
    { key: "ded", header: "Deductions", hideOnMobile: true, cell: (p) => <span className="tabular-nums">{money(p.totalDeductions)}</span> },
    { key: "net", header: "Net pay", cell: (p) => <span className={`font-medium tabular-nums ${p.net < 0 ? "text-danger" : ""}`}>{money(p.net)}</span> },
    {
      key: "act",
      header: "",
      className: "w-44",
      cell: (p) => (
        <div className="flex justify-end gap-2">
          <Link href={`/payroll/payslips/${p.id}`} className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 text-[13px] font-medium hover:border-primary/40" aria-label={`View payslip of ${p.employee.name}`}>
            View
          </Link>
          {draft && (
            <Button size="sm" variant="secondary" aria-label={`Adjust payslip of ${p.employee.name}`} onClick={() => setAdjusting(p)}>
              Adjust
            </Button>
          )}
          {!draft && p.held && (
            <Button size="sm" variant="secondary" loading={release.isPending && release.variables === p.id} aria-label={`Release held payout for ${p.employee.name}`} onClick={() => release.mutate(p.id)}>
              Release
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Link href="/payroll/runs" className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> All payroll runs
      </Link>
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <PageHeader
            title={`Payroll for ${monthLabel(d.run.month)}`}
            description={draft ? "Draft. Check the figures, adjust where needed, then make it final." : "Final. The payslips are with the employees."}
            actions={
              <>
                <Badge tone={draft ? "warning" : "success"}>{draft ? "Draft" : "Final"}</Badge>
                <a href={`${API}/payroll/runs/${id}/export`} download className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13px] font-medium hover:border-primary/40">
                  <Download className="size-4" aria-hidden /> Export
                </a>
                {draft && (
                  <>
                    <Button variant="secondary" loading={recalc.isPending} onClick={() => recalc.mutate()}>
                      <RefreshCw /> Recalculate
                    </Button>
                    <Button variant="secondary" onClick={() => setDeleting(true)}>
                      <Trash2 /> Delete draft
                    </Button>
                    <Button onClick={() => setFinalizing(true)} disabled={d.payslips.length === 0}>
                      <Lock /> Make final
                    </Button>
                  </>
                )}
              </>
            }
          />
          <section aria-label="Totals" className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <Stat label="People paid" value={String(d.run.employees)} />
            <Stat label="Gross" value={money(d.run.gross)} />
            <Stat label="Deductions" value={money(d.run.deductions)} />
            <Stat label="Net pay" value={money(d.run.net)} />
            <Stat label="PF and ESI by the company" value={money(d.run.employerContributions)} />
            <Stat label="Held for next month" value={String(d.run.held)} />
          </section>
          {d.skipped.length > 0 && (
            <div role="status" className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-[13px]">
              <p className="font-medium text-warning">Not in this payroll ({d.skipped.length})</p>
              <p className="mt-1 text-muted">
                {d.skipped
                  .slice(0, 12)
                  .map((s) => `${s.name} (${s.employeeCode}): ${s.reason}`)
                  .join("; ")}
                {d.skipped.length > 12 ? `; and ${d.skipped.length - 12} more` : ""}. Set their salary under Payroll &gt; Salaries, then recalculate.
              </p>
            </div>
          )}
          <Card>
            <DataTable columns={columns} rows={d.payslips} empty={<DefaultEmpty title="No payslips" description="Nobody has a salary set for this month yet." />} />
          </Card>
          {adjusting && <AdjustDialog slip={adjusting} runId={id} onClose={() => setAdjusting(null)} />}
          {finalizing && (
            <Dialog open onOpenChange={(o) => !o && setFinalizing(false)}>
              <DialogContent size="md">
                <DialogHeader>
                  <DialogTitle>Make payroll final?</DialogTitle>
                  <DialogDescription>
                    {d.run.employees} payslips, net pay {money(d.run.net)}. Employees can then see their payslips and are told by email. Approved expense claims in this payroll are marked as paid
                    {d.run.held > 0 ? `, except for ${d.run.held} held for next month (joined after the 25th)` : ""}. A final payroll cannot be changed.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button variant="secondary" onClick={() => setFinalizing(false)}>
                    Not yet
                  </Button>
                  <Button loading={finalize.isPending} onClick={() => finalize.mutate()}>
                    <Lock /> Make final
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
          {deleting && (
            <Dialog open onOpenChange={(o) => !o && setDeleting(false)}>
              <DialogContent size="md">
                <DialogHeader>
                  <DialogTitle>Delete this draft?</DialogTitle>
                  <DialogDescription>The calculated payslips and any adjustments typed in are removed. You can start the month again.</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button variant="secondary" onClick={() => setDeleting(false)}>
                    Keep it
                  </Button>
                  <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
                    Delete draft
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </>
      )}
    </div>
  );
}
