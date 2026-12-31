"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { LeaveBalanceDto, LeaveRequestDto } from "@peopleos/shared-types";
import { compOffClaimSchema, encashmentSchema, leaveApplySchema } from "@peopleos/validation";
import { longDate, todayIst } from "@/components/attendance/format";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ApprovalChain } from "@/components/leave/approval-chain";
import { REQUEST_STATUS } from "@/components/leave/status";
import { api, errorMessage } from "@/lib/api";

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ""));

function BalanceCard({ b }: { b: LeaveBalanceDto }) {
  return (
    <Card className="p-4">
      <p className="text-[13px] font-medium text-muted">{b.leaveType.name}</p>
      {b.leaveType.unlimited ? (
        <p className="mt-2 text-lg font-semibold">No limit</p>
      ) : (
        <p className="mt-2 text-3xl font-semibold tabular-nums">
          {num(b.available ?? 0)}
          <span className="ml-1 text-[13px] font-normal text-muted">available</span>
        </p>
      )}
      <p className="mt-1 text-xs text-subtle">
        {b.leaveType.unlimited ? `${num(b.used)} taken` : `${num(b.credited)} credited · ${num(b.used)} used${b.pending ? ` · ${num(b.pending)} waiting` : ""}`}
      </p>
      {!b.leaveType.paid && <Badge tone="neutral" className="mt-2">Unpaid</Badge>}
    </Card>
  );
}

interface FormValues {
  leaveTypeId: string;
  fromDate: string;
  toDate: string;
  halfDay: string;
  reason: string;
}

function ApplyDialog({ types, onClose }: { types: LeaveBalanceDto[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, watch, formState } = useForm<FormValues>({
    resolver: zodResolver(leaveApplySchema as never),
    defaultValues: { leaveTypeId: types[0]?.leaveType.id ?? "", fromDate: todayIst(), toDate: todayIst(), halfDay: "", reason: "" },
  });
  const [typeId, from, to] = watch(["leaveTypeId", "fromDate", "toDate"]);
  const type = types.find((t) => t.leaveType.id === typeId);
  const single = from !== "" && from === to;

  const save = useMutation({
    mutationFn: (v: FormValues) => api.leave.apply(v),
    onSuccess: (r) => {
      toast.success(`Requested ${num(r.days)} day${r.days === 1 ? "" : "s"} of ${r.leaveType.name}`);
      void qc.invalidateQueries({ queryKey: ["leave"] });
      void qc.invalidateQueries({ queryKey: ["approvals"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={handleSubmit((v) => save.mutate(v))}>
          <DialogHeader>
            <DialogTitle>Apply for leave</DialogTitle>
            <DialogDescription>Your manager or HR will approve it. Weekly offs and holidays are not counted.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field required label="Leave type" htmlFor="l-type" error={formState.errors.leaveTypeId?.message} help={type && !type.leaveType.unlimited ? `${num(type.available ?? 0)} day(s) available` : undefined}>
              <Select id="l-type" {...register("leaveTypeId")}>
                {types.map((t) => (
                  <option key={t.leaveType.id} value={t.leaveType.id}>
                    {t.leaveType.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From" htmlFor="l-from" required error={formState.errors.fromDate?.message}>
                <Input id="l-from" type="date" {...register("fromDate")} />
              </Field>
              <Field label="To" htmlFor="l-to" required error={formState.errors.toDate?.message}>
                <Input id="l-to" type="date" min={from} {...register("toDate")} />
              </Field>
            </div>
            {single && type?.leaveType.allowHalfDay && (
              <Field label="Part of the day" htmlFor="l-half" error={formState.errors.halfDay?.message}>
                <Select id="l-half" {...register("halfDay")}>
                  <option value="">Full day</option>
                  <option value="FIRST">First half</option>
                  <option value="SECOND">Second half</option>
                </Select>
              </Field>
            )}
            <Field label="Reason" htmlFor="l-reason" required error={formState.errors.reason?.message}>
              <Textarea id="l-reason" rows={3} {...register("reason")} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Send request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CompOffDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, formState } = useForm<{ workedDate: string; halfDay: string; reason: string }>({
    resolver: zodResolver(compOffClaimSchema as never),
    defaultValues: { workedDate: todayIst(), halfDay: "false", reason: "" },
  });
  const save = useMutation({
    mutationFn: (v: unknown) => api.leave.claimCompOff(v),
    onSuccess: (r) => {
      toast.success(`Claimed ${num(r.days)} day${r.days === 1 ? "" : "s"} of comp-off for ${longDate(r.fromDate)}`);
      void qc.invalidateQueries({ queryKey: ["leave"] });
      void qc.invalidateQueries({ queryKey: ["approvals"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={handleSubmit((v) => save.mutate(v))}>
          <DialogHeader>
            <DialogTitle>Claim comp-off</DialogTitle>
            <DialogDescription>For a weekly off or holiday you worked. You need attendance on that day. Once approved the day is added to your Compensatory off balance.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Day you worked" htmlFor="c-date" required error={formState.errors.workedDate?.message}>
              <Input id="c-date" type="date" max={todayIst()} {...register("workedDate")} />
            </Field>
            <Field label="How much" htmlFor="c-half" help="A half day of attendance earns half a day.">
              <Select id="c-half" {...register("halfDay")}>
                <option value="false">Full day</option>
                <option value="true">Half day</option>
              </Select>
            </Field>
            <Field label="Reason" htmlFor="c-reason" required error={formState.errors.reason?.message}>
              <Textarea id="c-reason" rows={3} placeholder="Why you worked that day" {...register("reason")} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Send claim
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EncashDialog({ types, onClose }: { types: LeaveBalanceDto[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, watch, formState } = useForm<{ leaveTypeId: string; days: string; reason: string }>({
    resolver: zodResolver(encashmentSchema as never),
    defaultValues: { leaveTypeId: types[0]?.leaveType.id ?? "", days: "1", reason: "" },
  });
  const type = types.find((t) => t.leaveType.id === watch("leaveTypeId"));
  const save = useMutation({
    mutationFn: (v: unknown) => api.leave.requestEncashment(v),
    onSuccess: (r) => {
      toast.success(`Requested to encash ${num(r.days)} day${r.days === 1 ? "" : "s"} of ${r.leaveType.name}`);
      void qc.invalidateQueries({ queryKey: ["leave"] });
      void qc.invalidateQueries({ queryKey: ["approvals"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={handleSubmit((v) => save.mutate(v))}>
          <DialogHeader>
            <DialogTitle>Encash leave</DialogTitle>
            <DialogDescription>Turn some of your leave balance into pay. Approved days leave your balance and go to payroll.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field required label="Leave type" htmlFor="e-type" error={formState.errors.leaveTypeId?.message} help={type ? `${num(type.available ?? 0)} day(s) available, up to ${num(type.leaveType.maxEncashDays)} a year can be encashed` : undefined}>
              <Select id="e-type" {...register("leaveTypeId")}>
                {types.map((t) => (
                  <option key={t.leaveType.id} value={t.leaveType.id}>
                    {t.leaveType.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Days to encash" htmlFor="e-days" required error={formState.errors.days?.message}>
              <Input id="e-days" type="number" step="0.5" min="0.5" {...register("days")} />
            </Field>
            <Field label="Reason" htmlFor="e-reason" required error={formState.errors.reason?.message}>
              <Textarea id="e-reason" rows={3} {...register("reason")} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Send request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function MyLeavePage() {
  const qc = useQueryClient();
  const [applying, setApplying] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [encashing, setEncashing] = useState(false);
  const [pageNo, setPageNo] = useState(1);
  const balances = useQuery({ queryKey: ["leave", "balances"], queryFn: () => api.leave.myBalances(), retry: false });
  const requests = useQuery({ queryKey: ["leave", "requests", pageNo], queryFn: () => api.leave.myRequests({ page: pageNo, pageSize: 10 }), placeholderData: (p) => p });

  const cancel = useMutation({
    mutationFn: (r: LeaveRequestDto) => api.leave.cancel(r.id),
    onSuccess: () => {
      toast.success("Request cancelled");
      void qc.invalidateQueries({ queryKey: ["leave"] });
      void qc.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const columns: Column<LeaveRequestDto>[] = [
    {
      key: "when",
      header: "Dates",
      cell: (r) => (
        <div>
          <div className="font-medium">{r.kind === "COMP_OFF" ? `Worked on ${longDate(r.fromDate)}` : r.kind === "ENCASHMENT" ? `Asked on ${longDate(r.fromDate)}` : r.fromDate === r.toDate ? longDate(r.fromDate) : `${longDate(r.fromDate)} to ${longDate(r.toDate)}`}</div>
          <div className="text-xs text-subtle">{r.kind === "COMP_OFF" ? `${num(r.days)} day${r.days === 1 ? "" : "s"} earned` : r.kind === "ENCASHMENT" ? `${num(r.days)} day${r.days === 1 ? "" : "s"} to encash` : r.halfDay ? (r.halfDay === "FIRST" ? "First half" : "Second half") : `${num(r.days)} working day${r.days === 1 ? "" : "s"}`}</div>
        </div>
      ),
    },
    { key: "type", header: "Type", hideOnMobile: true, cell: (r) => (r.kind === "COMP_OFF" ? "Comp-off claim" : r.kind === "ENCASHMENT" ? `Encashment: ${r.leaveType.name}` : r.leaveType.name) },
    {
      key: "status",
      header: "Status",
      cell: (r) => (
        <div>
          <Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge>
          {r.decisionNote && <div className="mt-1 max-w-48 truncate text-xs text-subtle" title={r.decisionNote}>{r.decisionNote}</div>}
          <ApprovalChain approval={r.approval} status={r.status} className="mt-1.5 max-w-56" />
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
            Cancel
          </Button>
        ) : null,
    },
  ];

  const noProfile = balances.isError;
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader
        title="My leave"
        description="Your balances and requests."
        actions={
          balances.data && (
            <>
              {balances.data.items.some((b) => b.leaveType.kind === "COMP_OFF") && (
                <Button variant="secondary" onClick={() => setClaiming(true)}>
                  Claim comp-off
                </Button>
              )}
              {balances.data.items.some((b) => b.leaveType.encashable) && (
                <Button variant="secondary" onClick={() => setEncashing(true)}>
                  Encash leave
                </Button>
              )}
              <Button onClick={() => setApplying(true)}>
                <Plus /> Apply for leave
              </Button>
            </>
          )
        }
      />
      {noProfile ? (
        <ErrorState message={errorMessage(balances.error)} />
      ) : !balances.data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : (
        <section aria-label="Leave balances" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {balances.data.items.map((b) => (
            <BalanceCard key={b.leaveType.id} b={b} />
          ))}
        </section>
      )}
      {balances.data && <p className="text-xs text-subtle">Leave year {longDate(balances.data.yearFrom)} to {longDate(balances.data.yearTo)}.</p>}
      <Card>
        <DataTable
          columns={columns}
          rows={requests.data?.items}
          loading={requests.isLoading}
          page={pageNo}
          pageSize={10}
          total={requests.data?.total}
          onPageChange={setPageNo}
          empty={<DefaultEmpty title="No leave requests yet" description="Apply for leave and it shows up here with its status." />}
        />
      </Card>
      {applying && balances.data && <ApplyDialog types={balances.data.items} onClose={() => setApplying(false)} />}
      {claiming && <CompOffDialog onClose={() => setClaiming(false)} />}
      {encashing && balances.data && <EncashDialog types={balances.data.items.filter((b) => b.leaveType.encashable)} onClose={() => setEncashing(false)} />}
    </div>
  );
}
