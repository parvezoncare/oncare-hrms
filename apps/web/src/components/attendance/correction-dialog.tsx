"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { regularizationInputSchema } from "@peopleos/validation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { todayIst } from "./format";

interface FormValues {
  date: string;
  status: "PRESENT" | "HALF_DAY";
  inTime: string;
  outTime: string;
  reason: string;
}

/** Ask a manager or HR to count a day as present or half day (a forgotten punch, work off site). */
export function CorrectionDialog({ date, onClose }: { date: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { register, handleSubmit, formState } = useForm<FormValues>({
    resolver: zodResolver(regularizationInputSchema as never),
    defaultValues: { date, status: "PRESENT", inTime: "", outTime: "", reason: "" },
  });
  const save = useMutation({
    mutationFn: (v: FormValues) => api.regularizations.request(v),
    onSuccess: () => {
      toast.success("Sent for approval");
      void qc.invalidateQueries({ queryKey: ["attendance"] });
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
            <DialogTitle>Request an attendance correction</DialogTitle>
            <DialogDescription>Tell us what really happened. Your manager or HR approves it, and the day is updated.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date" htmlFor="c-date" required error={formState.errors.date?.message}>
                <Input id="c-date" type="date" max={todayIst()} {...register("date")} />
              </Field>
              <Field required label="Count it as" htmlFor="c-status">
                <Select id="c-status" {...register("status")}>
                  <option value="PRESENT">Present</option>
                  <option value="HALF_DAY">Half day</option>
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="In time" htmlFor="c-in" error={formState.errors.inTime?.message} help="Optional, 24-hour">
                <Input id="c-in" type="time" {...register("inTime")} />
              </Field>
              <Field label="Out time" htmlFor="c-out" error={formState.errors.outTime?.message}>
                <Input id="c-out" type="time" {...register("outTime")} />
              </Field>
            </div>
            <Field label="Reason" htmlFor="c-reason" required error={formState.errors.reason?.message}>
              <Textarea id="c-reason" rows={3} {...register("reason")} />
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
