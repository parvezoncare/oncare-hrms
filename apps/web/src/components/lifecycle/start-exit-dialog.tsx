"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { EmployeePicker, type PickedEmployee } from "@/components/employees/employee-picker";
import { api, errorMessage } from "@/lib/api";
import { todayIst } from "@/components/attendance/format";
import { SEPARATION_TYPE } from "./exit-meta";

/** HR ends someone's employment (or records a resignation). Starts their notice and the exit checklist. */
export function StartExitDialog({ employee, onClose }: { employee?: PickedEmployee; onClose: () => void }) {
  const qc = useQueryClient();
  const [who, setWho] = useState<PickedEmployee | null>(employee ?? null);
  const [type, setType] = useState("RESIGNATION");
  const [lastDay, setLastDay] = useState(todayIst());
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api.separations.initiate({ employeeId: who?.id, type, ...(type === "ABSCONDING" ? {} : { lastWorkingDate: lastDay }), reason }),
    onSuccess: () => {
      toast.success("Exit started. The person is now serving notice.");
      void qc.invalidateQueries({ queryKey: ["separations"] });
      void qc.invalidateQueries({ queryKey: ["employee"] });
      void qc.invalidateQueries({ queryKey: ["employees"] });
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
            if (!who) return setError("Choose who is leaving.");
            if (reason.trim().length < 3) return setError("Say why they are leaving.");
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>Start an exit</DialogTitle>
            <DialogDescription>They become &quot;serving notice&quot; until you close the exit after their last working day. This does not need an approval.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Employee" htmlFor="x-who" required>
              {employee ? <p className="rounded-md border border-border bg-surface-muted px-3 py-2 text-[13px]">{employee.label}</p> : <EmployeePicker id="x-who" value={who} onChange={setWho} />}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field required label="Kind" htmlFor="x-type">
                <Select id="x-type" value={type} onChange={(e) => setType(e.target.value)}>
                  {SEPARATION_TYPE.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </Select>
              </Field>
              {type === "ABSCONDING" ? (
                <Field label="Last working day" htmlFor="x-last" help="Absconding: it is the day you record it.">
                  <Input id="x-last" type="date" value={todayIst()} disabled readOnly />
                </Field>
              ) : (
                <Field label="Last working day" htmlFor="x-last" required>
                  <Input id="x-last" type="date" value={lastDay} onChange={(e) => setLastDay(e.target.value)} />
                </Field>
              )}
            </div>
            <Field label="Reason" htmlFor="x-reason" required>
              <Textarea id="x-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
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
            <Button type="submit" variant="danger" loading={save.isPending}>
              Start exit
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}