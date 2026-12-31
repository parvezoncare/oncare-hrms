"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { attendanceDayStatuses, manualDaySchema } from "@peopleos/validation";
import type { TeamAttendanceRowDto } from "@peopleos/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { STATUS_META, longDate } from "./format";

interface FormValues {
  status: (typeof attendanceDayStatuses)[number];
  inTime: string;
  outTime: string;
  reason: string;
}

/** Time of an ISO instant as HH:MM in India, for a time input. */
function hhmm(iso: string | null): string {
  return iso ? new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(11, 16) : "";
}

/** HR sets or corrects one person's day. The reason is required and goes to the audit log. */
export function ManualDialog({ row, date, onClose }: { row: TeamAttendanceRowDto; date: string; onClose: () => void }) {
  const qc = useQueryClient();
  const form = useForm<FormValues>({
    resolver: zodResolver(manualDaySchema as never),
    defaultValues: { status: row.status === "NOT_MARKED" ? "PRESENT" : row.status, inTime: hhmm(row.firstIn), outTime: hhmm(row.lastOut), reason: "" },
  });
  const { register, handleSubmit, watch, formState } = form;
  const status = watch("status");
  const timesApply = status === "PRESENT" || status === "HALF_DAY";

  const done = () => {
    void qc.invalidateQueries({ queryKey: ["attendance"] });
    onClose();
  };
  const save = useMutation({
    mutationFn: (v: FormValues) => api.attendance.setManual(row.employee.id, date, { ...v, inTime: timesApply ? v.inTime : "", outTime: timesApply ? v.outTime : "" }),
    onSuccess: () => {
      toast.success("Attendance updated");
      done();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const revert = useMutation({
    mutationFn: () => api.attendance.clearManual(row.employee.id, date),
    onSuccess: () => {
      toast.success("Back to the recorded punches");
      done();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={handleSubmit((v) => save.mutate(v))}>
          <DialogHeader>
            <DialogTitle>Set attendance</DialogTitle>
            <DialogDescription>
              {row.employee.name} ({row.employee.employeeCode}) · {longDate(date)}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field required label="Status" htmlFor="m-status" error={formState.errors.status?.message}>
              <Select id="m-status" {...register("status")}>
                {attendanceDayStatuses.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_META[s].label}
                  </option>
                ))}
              </Select>
            </Field>
            {timesApply && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="In time" htmlFor="m-in" error={formState.errors.inTime?.message} help="Optional, 24-hour">
                  <Input id="m-in" type="time" {...register("inTime")} />
                </Field>
                <Field label="Out time" htmlFor="m-out" error={formState.errors.outTime?.message}>
                  <Input id="m-out" type="time" {...register("outTime")} />
                </Field>
              </div>
            )}
            <Field label="Reason" htmlFor="m-reason" required error={formState.errors.reason?.message} help="Saved in the audit log with your name.">
              <Textarea id="m-reason" rows={3} {...register("reason")} />
            </Field>
          </DialogBody>
          <DialogFooter>
            {row.source === "MANUAL" && (
              <Button type="button" variant="ghost" className="mr-auto" loading={revert.isPending} onClick={() => revert.mutate()}>
                Use recorded punches
              </Button>
            )}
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
