"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { LeaveBalanceDto } from "@peopleos/shared-types";
import { leaveAdjustmentSchema } from "@peopleos/validation";
import { EmployeePicker, type PickedEmployee } from "@/components/employees/employee-picker";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";
import { Scale } from "lucide-react";

const num = (n: number | null) => (n === null ? "No limit" : Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ""));

function AdjustDialog({ employee, balance, onClose }: { employee: PickedEmployee; balance: LeaveBalanceDto; onClose: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, formState } = useForm<{ days: number; note: string }>({
    resolver: zodResolver(leaveAdjustmentSchema.omit({ employeeId: true, leaveTypeId: true }) as never),
    defaultValues: { days: undefined as unknown as number, note: "" },
  });
  const save = useMutation({
    mutationFn: (v: { days: number; note: string }) => api.leave.adjust({ ...v, employeeId: employee.id, leaveTypeId: balance.leaveType.id }),
    onSuccess: () => {
      toast.success("Balance updated");
      void qc.invalidateQueries({ queryKey: ["leave"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={handleSubmit((v) => save.mutate(v))}>
          <DialogHeader>
            <DialogTitle>Adjust {balance.leaveType.name}</DialogTitle>
            <DialogDescription>
              {employee.label}. Current balance: {num(balance.balance)} day(s). Use this for opening balances, bonus days or corrections.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Days to add (negative to remove)" htmlFor="a-days" required error={formState.errors.days?.message as string | undefined} help="Whole or half days, for example 2 or -0.5.">
              <Input id="a-days" type="number" step="0.5" {...register("days", { valueAsNumber: true })} />
            </Field>
            <Field label="Reason" htmlFor="a-note" required error={formState.errors.note?.message as string | undefined} help="Saved in the audit log.">
              <Textarea id="a-note" rows={2} {...register("note")} />
            </Field>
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

export default function LeaveBalancesPage() {
  const [employee, setEmployee] = useState<PickedEmployee | null>(null);
  const [adjusting, setAdjusting] = useState<LeaveBalanceDto | null>(null);
  const balances = useQuery({ queryKey: ["leave", "employee-balances", employee?.id], queryFn: () => api.leave.employeeBalances(employee!.id), enabled: !!employee });

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Leave balances" description="Look up anyone's leave balance and adjust it: opening balances when you move from another system, bonus days, or corrections." />
      <Card className="p-4">
        <label htmlFor="bal-emp" className="mb-1.5 block text-[13px] font-medium">
          Employee
        </label>
        <EmployeePicker id="bal-emp" value={employee} onChange={setEmployee} />
      </Card>
      {!employee ? (
        <Card>
          <EmptyState icon={Scale} title="Choose an employee" description="Type at least two letters of a name or employee code." />
        </Card>
      ) : balances.isError ? (
        <ErrorState message={errorMessage(balances.error)} />
      ) : (
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Leave type</TH>
                <TH className="text-right">Credited</TH>
                <TH className="text-right">Used</TH>
                <TH className="text-right">Waiting</TH>
                <TH className="text-right">Balance</TH>
                <TH className="w-24" />
              </TR>
            </THead>
            <TBody>
              {(balances.data?.items ?? []).map((b) => (
                <TR key={b.leaveType.id}>
                  <TD>
                    <span className="font-medium">{b.leaveType.name}</span> {!b.leaveType.paid && <Badge tone="neutral">Unpaid</Badge>}
                  </TD>
                  <TD className="text-right tabular-nums">{num(b.credited)}</TD>
                  <TD className="text-right tabular-nums">{num(b.used)}</TD>
                  <TD className="text-right tabular-nums">{num(b.pending)}</TD>
                  <TD className="text-right font-medium tabular-nums">{num(b.balance)}</TD>
                  <TD className="text-right">
                    {!b.leaveType.unlimited && (
                      <Button size="sm" variant="secondary" onClick={() => setAdjusting(b)} aria-label={`Adjust ${b.leaveType.name}`}>
                        Adjust
                      </Button>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {balances.data && <p className="border-t border-border px-4 py-3 text-xs text-subtle">Leave year {balances.data.yearFrom} to {balances.data.yearTo}.</p>}
        </Card>
      )}
      {adjusting && employee && <AdjustDialog employee={employee} balance={adjusting} onClose={() => setAdjusting(null)} />}
    </div>
  );
}
