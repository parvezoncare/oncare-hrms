"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import type { LeaveBalanceDto, LeaveRequestDto } from "@peopleos/shared-types";
import { leaveApplySchema } from "@peopleos/validation";
import { longDate, todayIst } from "@/components/attendance/format";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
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
            <Field label="Leave type" htmlFor="l-type" error={formState.errors.leaveTypeId?.message} help={type && !type.leaveType.unlimited ? `${num(type.available ?? 0)} day(s) available` : undefined}>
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

export default function MyLeavePage() {
  const qc = useQueryClient();
  const [applying, setApplying] = useState(false);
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
          <div className="font-medium">{r.fromDate === r.toDate ? longDate(r.fromDate) : `${longDate(r.fromDate)} to ${longDate(r.toDate)}`}</div>
          <div className="text-xs text-subtle">{r.halfDay ? (r.halfDay === "FIRST" ? "First half" : "Second half") : `${num(r.days)} working day${r.days === 1 ? "" : "s"}`}</div>
        </div>
      ),
    },
    { key: "type", header: "Type", hideOnMobile: true, cell: (r) => r.leaveType.name },
    {
      key: "status",
      header: "Status",
      cell: (r) => (
        <div>
          <Badge tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</Badge>
          {r.decisionNote && <div className="mt-1 max-w-48 truncate text-xs text-subtle" title={r.decisionNote}>{r.decisionNote}</div>}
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
            <Button onClick={() => setApplying(true)}>
              <Plus /> Apply for leave
            </Button>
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
    </div>
  );
}
