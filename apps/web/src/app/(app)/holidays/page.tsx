"use client";

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { HolidayDto } from "@peopleos/shared-types";
import { holidayInputSchema } from "@peopleos/validation";
import { longDate } from "@/components/attendance/format";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface FormValues {
  date: string;
  name: string;
  type: "PUBLIC" | "OPTIONAL";
  centreIds: string[];
}

function HolidayDialog({ holiday, year, onClose }: { holiday: HolidayDto | null; year: number; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }), enabled: can("centre:read") });
  const { register, handleSubmit, control, formState } = useForm<FormValues>({
    resolver: zodResolver(holidayInputSchema as never),
    defaultValues: holiday ? { date: holiday.date, name: holiday.name, type: holiday.type, centreIds: holiday.centreIds } : { date: `${year}-01-01`, name: "", type: "PUBLIC", centreIds: [] },
  });
  const save = useMutation({
    mutationFn: (v: FormValues) => (holiday ? api.holidays.update(holiday.id, v) : api.holidays.create(v)),
    onSuccess: () => {
      toast.success(holiday ? "Holiday updated" : "Holiday added");
      void qc.invalidateQueries({ queryKey: ["holidays"] });
      void qc.invalidateQueries({ queryKey: ["attendance"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={handleSubmit((v) => save.mutate(v))}>
          <DialogHeader>
            <DialogTitle>{holiday ? "Edit holiday" : "Add holiday"}</DialogTitle>
            <DialogDescription>Staff at the chosen centres get the day off, and it is not counted as absent.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Name" htmlFor="h-name" required error={formState.errors.name?.message}>
              <Input id="h-name" placeholder="Diwali" {...register("name")} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date" htmlFor="h-date" required error={formState.errors.date?.message}>
                <Input id="h-date" type="date" {...register("date")} />
              </Field>
              <Field label="Kind" htmlFor="h-type" help="Optional holidays are listed but are not a day off by themselves.">
                <Select id="h-type" {...register("type")}>
                  <option value="PUBLIC">Public holiday</option>
                  <option value="OPTIONAL">Optional holiday</option>
                </Select>
              </Field>
            </div>
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium">Applies to</legend>
              <Controller
                control={control}
                name="centreIds"
                render={({ field }) => (
                  <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border p-2">
                    <label className="flex items-center gap-2 rounded px-2 py-1.5 text-[13px] hover:bg-surface-muted">
                      <input type="checkbox" checked={field.value.length === 0} onChange={() => field.onChange([])} />
                      <span className="font-medium">Every centre</span>
                    </label>
                    {(centres.data?.items ?? []).map((c) => (
                      <label key={c.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-[13px] hover:bg-surface-muted">
                        <input
                          type="checkbox"
                          checked={field.value.includes(c.id)}
                          onChange={(e) => field.onChange(e.target.checked ? [...field.value, c.id] : field.value.filter((x) => x !== c.id))}
                        />
                        {c.name}
                      </label>
                    ))}
                  </div>
                )}
              />
              <p className="mt-1 text-xs text-subtle">Tick specific centres for a local festival, or leave “Every centre”.</p>
            </fieldset>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {holiday ? "Save changes" : "Add holiday"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function HolidaysPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const canManage = can("holiday:manage");
  const [year, setYear] = useState(new Date().getFullYear());
  const [editing, setEditing] = useState<HolidayDto | "new" | null>(null);
  const [deleting, setDeleting] = useState<HolidayDto | null>(null);

  const list = useQuery({ queryKey: ["holidays", year], queryFn: () => api.holidays.list({ year }), placeholderData: (p) => p });
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }), enabled: can("centre:read") });
  const centreName = new Map((centres.data?.items ?? []).map((c) => [c.id, c.name]));

  const remove = useMutation({
    mutationFn: (h: HolidayDto) => api.holidays.remove(h.id),
    onSuccess: () => {
      toast.success("Holiday deleted");
      void qc.invalidateQueries({ queryKey: ["holidays"] });
      void qc.invalidateQueries({ queryKey: ["attendance"] });
      setDeleting(null);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Holidays"
        description="Days off for the whole company or for chosen centres."
        actions={
          canManage && (
            <Button onClick={() => setEditing("new")}>
              <Plus /> Add holiday
            </Button>
          )
        }
      />
      <Card>
        <div className="flex items-center gap-1 border-b border-border p-3">
          <Button variant="ghost" size="icon" aria-label="Previous year" onClick={() => setYear(year - 1)}>
            <ChevronLeft />
          </Button>
          <h2 className="min-w-16 text-center text-sm font-semibold" aria-live="polite">
            {year}
          </h2>
          <Button variant="ghost" size="icon" aria-label="Next year" onClick={() => setYear(year + 1)}>
            <ChevronRight />
          </Button>
        </div>
        {list.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
          </div>
        ) : !list.data ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : list.data.items.length === 0 ? (
          <EmptyState icon={CalendarDays} title={`No holidays in ${year} yet`} description={canManage ? "Add the public holidays and local festivals so they are not counted as absent." : "HR has not published the holidays for this year."} />
        ) : (
          <ul className="divide-y divide-border">
            {list.data.items.map((h) => (
              <li key={h.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium">{h.name}</p>
                  <p className="text-xs text-subtle">
                    {longDate(h.date)} · {h.centreIds.length === 0 ? "Every centre" : h.centreIds.map((id) => centreName.get(id) ?? "Centre").join(", ")}
                  </p>
                </div>
                {h.type === "OPTIONAL" && <Badge tone="info">Optional</Badge>}
                {canManage && (
                  <>
                    <Button variant="ghost" size="icon" aria-label={`Edit ${h.name}`} onClick={() => setEditing(h)}>
                      <Pencil />
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={`Delete ${h.name}`} onClick={() => setDeleting(h)}>
                      <Trash2 />
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {editing && <HolidayDialog holiday={editing === "new" ? null : editing} year={year} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog
          open
          title={`Delete ${deleting.name}?`}
          description="That day goes back to counting as a normal working day in attendance."
          confirmLabel="Delete"
          danger
          loading={remove.isPending}
          onConfirm={() => remove.mutate(deleting)}
          onOpenChange={(o) => !o && setDeleting(null)}
        />
      )}
    </div>
  );
}
