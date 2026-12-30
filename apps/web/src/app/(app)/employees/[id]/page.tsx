"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, type FieldValues, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRightLeft, Archive, Camera, DoorOpen, FileText, KeyRound, Pencil, TriangleAlert, Undo2 } from "lucide-react";
import { toast } from "sonner";
import type { CreatedUserDto, EmployeeDto } from "@peopleos/shared-types";
import { employeeTransferSchema, employeeUpdateSchema } from "@peopleos/validation";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { ErrorState } from "@/components/common/page";
import { EmployeeAvatar } from "@/components/employees/employee-avatar";
import { StartExitDialog } from "@/components/lifecycle/start-exit-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmployeeFormSections, applyServerErrors, editDefaults, useEmployeeForm } from "@/components/employees/employee-form";
import { CustomFieldValues } from "@/components/employees/custom-fields";
import { EmployeeDocuments } from "@/components/employees/employee-documents";
import { EmployeeBgv } from "@/components/employees/employee-bgv";
import { EmploymentFields } from "@/components/employees/employment-fields";
import { EMPLOYMENT_TYPE_LABEL, GENDER_OPTIONS, MARITAL_OPTIONS, STATUS_LABEL, fullName } from "@/components/employees/options";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { TempPasswordDialog } from "../../admin/users/temp-password-dialog";

const LETTERS = [
  { key: "OFFER", name: "Offer letter" },
  { key: "APPOINTMENT", name: "Appointment letter" },
  { key: "CONFIRMATION", name: "Confirmation letter" },
  { key: "EXPERIENCE", name: "Experience letter" },
  { key: "RELIEVING", name: "Relieving letter" },
];
type Tab = "overview" | "employment" | "documents" | "bgv" | "statutory";
const labelOf = (opts: { value: string; label: string }[], v: string | null) => opts.find((o) => o.value === v)?.label ?? "—";
const date = (v: string | null) => (v ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(`${v}T00:00:00`)) : "—");

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[10rem_1fr] gap-3 py-2 text-[13px]">
      <dt className="text-subtle">{label}</dt>
      <dd className="min-w-0 break-words">{children || "—"}</dd>
    </div>
  );
}

export default function EmployeeProfilePage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("overview");
  const [editing, setEditing] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [login, setLogin] = useState<CreatedUserDto | null>(null);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [exiting, setExiting] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);

  const q = useQuery({ queryKey: ["employee", id], queryFn: () => api.employees.get(id) });
  const history = useQuery({ queryKey: ["employee", id, "history"], queryFn: () => api.employees.history(id), enabled: tab === "employment" });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["employee", id] });
    void qc.invalidateQueries({ queryKey: ["employees"] });
  };

  const status = useMutation({
    mutationFn: (next: "ACTIVE" | "ARCHIVED") => api.employees.setStatus(id, next),
    onSuccess: (e) => {
      toast.success(e.status === "ARCHIVED" ? "Employee archived" : "Employee restored");
      setConfirmStatus(false);
      refresh();
    },
    onError: (e) => {
      setConfirmStatus(false);
      toast.error(errorMessage(e));
    },
  });
  const uploadPhoto = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return api.employees.setPhoto(id, form);
    },
    onSuccess: () => {
      toast.success("Photo saved");
      setPhotoVersion((v) => v + 1);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const makeLogin = useMutation({
    mutationFn: () => api.employees.createLogin(id, true),
    onSuccess: (r) => {
      setLogin(r);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isError) {
    return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  }
  if (q.isLoading || !q.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  const e = q.data;
  const cur = e.employment;
  const archived = e.status === "ARCHIVED" || e.status === "EXITED";
  const tabs: { key: Tab; label: string }[] = [
    { key: "overview", label: "Overview" },
    { key: "employment", label: "Employment" },
    ...(can("document:read") ? [{ key: "documents" as const, label: "Documents" }] : []),
    ...(can("bgv:read") ? [{ key: "bgv" as const, label: "Background check" }] : []),
    { key: "statutory", label: "Statutory & bank" },
  ];

  return (
    <div className="space-y-6">
      <Link href="/employees" className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> All employees
      </Link>

      <Card>
        <CardContent className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center">
          <EmployeeAvatar key={String(e.hasPhoto) + photoVersion} id={id} name={fullName(e)} hasPhoto={e.hasPhoto} version={photoVersion} className="size-16 text-xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">{fullName(e)}</h1>
              <Badge tone={STATUS_LABEL[e.status]?.tone ?? "neutral"}>{STATUS_LABEL[e.status]?.label ?? e.status}</Badge>
              {e.hasLogin && <Badge tone="info">Has sign-in</Badge>}
            </div>
            <p className="mt-1 text-[13px] text-muted">
              <span className="font-mono">{e.employeeCode}</span>
              {cur && ` · ${cur.designation.name}, ${cur.department.name} · ${cur.centre.name}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {e.permissions.update && !archived && (
              <>
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  <Pencil /> Edit
                </Button>
                <Button variant="secondary" onClick={() => setTransferring(true)}>
                  <ArrowRightLeft /> Transfer
                </Button>
                <Button variant="secondary" loading={uploadPhoto.isPending} onClick={() => photoInput.current?.click()}>
                  <Camera /> Photo
                </Button>
                <input
                  ref={photoInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  aria-label="Upload a profile photo"
                  onChange={(ev) => {
                    const file = ev.target.files?.[0];
                    ev.target.value = "";
                    if (file) uploadPhoto.mutate(file);
                  }}
                />
              </>
            )}
            {!e.hasLogin && !archived && e.permissions.update && can("user:manage") && can("role:manage") && (
              <Button variant="secondary" loading={makeLogin.isPending} onClick={() => makeLogin.mutate()}>
                <KeyRound /> Create sign-in
              </Button>
            )}
            {e.permissions.update && !archived && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary">
                    <FileText /> Letters
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-52">
                  {LETTERS.map((l) => (
                    <DropdownMenuItem key={l.key} asChild>
                      <Link href={`/employees/${id}/letters/${l.key}`}>{l.name}</Link>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {e.permissions.archive && !archived && e.status !== "EXITED" && (
              <Button variant="ghost" onClick={() => setExiting(true)}>
                <DoorOpen /> End employment
              </Button>
            )}
            {e.permissions.archive && (
              <Button variant="ghost" onClick={() => setConfirmStatus(true)}>
                {archived ? <Undo2 /> : <Archive />} {archived ? "Restore" : "Archive"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {e.missingProfile.length > 0 && !archived && (
        <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-[13px] text-warning" role="status">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            This profile is incomplete: <strong>{e.missingProfile.join(", ")}</strong> {e.missingProfile.length === 1 ? "is" : "are"} missing. Edit the employee, or import the old system&apos;s export again (same employee code) to fill it in.
          </span>
        </p>
      )}

      {e.missingForPayroll.length > 0 && !archived && (
        <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-[13px] text-warning" role="status">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Before payroll can include this person, add: <strong>{e.missingForPayroll.join(", ")}</strong>.
          </span>
        </p>
      )}

      <div role="tablist" aria-label="Employee sections" className="flex gap-1 border-b border-border">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn("-mb-px border-b-2 px-4 py-2.5 text-[13px] font-medium transition-colors", tab === t.key ? "border-primary text-primary" : "border-transparent text-muted hover:text-foreground")}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Personal</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y divide-border">
                <Row label="Gender">{labelOf(GENDER_OPTIONS, e.gender)}</Row>
                <Row label="Date of birth">{date(e.dateOfBirth)}</Row>
                <Row label="Marital status">{labelOf(MARITAL_OPTIONS, e.maritalStatus)}</Row>
                <Row label="Blood group">{e.bloodGroup}</Row>
                <Row label="Nationality">{e.nationality}</Row>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Contact</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y divide-border">
                <Row label="Mobile">{e.mobile}</Row>
                <Row label="Alternate mobile">{e.alternateMobile}</Row>
                <Row label="Work email">{e.workEmail}</Row>
                <Row label="Personal email">{e.personalEmail}</Row>
                <Row label="Current address">{e.currentAddress}</Row>
                <Row label="Permanent address">{e.permanentAddress}</Row>
              </dl>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Emergency contact</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-x-8 sm:grid-cols-3">
                <Row label="Name">{e.emergencyContactName}</Row>
                <Row label="Relation">{e.emergencyContactRelation}</Row>
                <Row label="Phone">{e.emergencyContactPhone}</Row>
              </dl>
            </CardContent>
          </Card>
          <CustomFieldValues values={e.customFields} />
        </div>
      )}

      {tab === "documents" && <EmployeeDocuments employeeId={id} />}

      {tab === "bgv" && <EmployeeBgv employeeId={id} />}

      {tab === "employment" && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Current terms</CardTitle>
            </CardHeader>
            <CardContent>
              {cur ? (
                <dl className="grid gap-x-8 sm:grid-cols-2">
                  <Row label="Centre">{cur.centre.name}</Row>
                  <Row label="Department">{cur.department.name}</Row>
                  <Row label="Post">{cur.designation.name}</Row>
                  <Row label="Type">{EMPLOYMENT_TYPE_LABEL[cur.employmentType] ?? cur.employmentType}</Row>
                  <Row label="Reports to">{cur.reportingManager ? <Link className="text-primary hover:underline" href={`/employees/${cur.reportingManager.id}`}>{cur.reportingManager.name} ({cur.reportingManager.employeeCode})</Link> : null}</Row>
                  <Row label="Since">{date(cur.effectiveFrom)}</Row>
                  <Row label="Date of joining">{date(e.dateOfJoining)}</Row>
                  <Row label="Probation status">{e.probationStatus ? <Badge tone={e.probationStatus === "COMPLETED" ? "success" : e.probationStatus === "EXTENDED" ? "warning" : "info"}>{{ ONGOING: "Ongoing", EXTENDED: "Extended", COMPLETED: "Completed" }[e.probationStatus]}</Badge> : null}</Row>
                  <Row label="Probation ends">{date(e.probationEndDate)}</Row>
                  <Row label="Confirmed on">{date(e.confirmationDate)}</Row>
                </dl>
              ) : (
                <p className="text-[13px] text-muted">No current employment record.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              {history.isLoading ? (
                <Skeleton className="h-20 w-full" />
              ) : history.isError ? (
                <ErrorState message={errorMessage(history.error)} onRetry={() => history.refetch()} />
              ) : (
                <ol className="space-y-4">
                  {history.data!.items.map((h) => (
                    <li key={h.id} className="relative border-l-2 border-primary/30 pl-4">
                      <span className={cn("absolute -left-[5px] top-1.5 size-2 rounded-full", h.effectiveTo ? "bg-border-strong" : "bg-primary")} aria-hidden />
                      <p className="text-[13px] font-medium">
                        {h.designation.name}, {h.department.name} · {h.centre.name}
                      </p>
                      <p className="text-xs text-subtle">
                        {date(h.effectiveFrom)} – {h.effectiveTo ? date(h.effectiveTo) : "present"} · {EMPLOYMENT_TYPE_LABEL[h.employmentType] ?? h.employmentType}
                        {h.reportingManager ? ` · reports to ${h.reportingManager.name}` : ""}
                        {h.changeReason && h.changeReason !== "JOINING" && h.changeReason !== "CHANGE" ? ` · ${h.changeReason}` : h.changeReason === "JOINING" ? " · joined" : ""}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "statutory" && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Statutory and bank details</CardTitle>
              <p className="mt-0.5 text-[13px] text-muted">{e.sensitive.revealed ? "Shown in full because you have access to sensitive information." : "Masked. Only HR administrators can see full values."}</p>
            </div>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-8 sm:grid-cols-2">
              <Row label="PAN"><span className="font-mono">{e.sensitive.pan}</span></Row>
              <Row label="Aadhaar"><span className="font-mono">{e.sensitive.aadhaar}</span></Row>
              <Row label="UAN (PF)"><span className="font-mono">{e.sensitive.uan}</span></Row>
              <Row label="ESI number"><span className="font-mono">{e.sensitive.esiNumber}</span></Row>
              <Row label="Bank">{e.sensitive.bankName}</Row>
              <Row label="Account holder">{e.sensitive.bankAccountHolder}</Row>
              <Row label="Account number"><span className="font-mono">{e.sensitive.bankAccountNumber}</span></Row>
              <Row label="IFSC"><span className="font-mono">{e.sensitive.bankIfsc}</span></Row>
            </dl>
          </CardContent>
        </Card>
      )}

      {editing && (
        <EditDialog
          employee={e}
          canSensitive={e.permissions.revealSensitive}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            refresh();
          }}
        />
      )}
      {transferring && (
        <TransferDialog
          employee={e}
          onClose={() => setTransferring(false)}
          onSaved={() => {
            setTransferring(false);
            void qc.invalidateQueries({ queryKey: ["employee", id, "history"] });
            refresh();
          }}
        />
      )}
      <ConfirmDialog
        open={confirmStatus}
        onOpenChange={setConfirmStatus}
        title={archived ? "Restore this employee?" : "Archive this employee?"}
        description={
          archived
            ? "They become active again. Their sign-in stays disabled until you create or enable it."
            : `${fullName(e)} will be marked archived and any sign-in disabled immediately. Their history is kept.`
        }
        confirmLabel={archived ? "Restore" : "Archive"}
        danger={!archived}
        loading={status.isPending}
        onConfirm={() => status.mutate(archived ? "ACTIVE" : "ARCHIVED")}
      />
      {exiting && <StartExitDialog employee={{ id, label: `${fullName(e)} (${e.employeeCode})` }} onClose={() => setExiting(false)} />}
      {login && (
        <TempPasswordDialog
          email={login.user.email}
          password={login.temporaryPassword}
          invite={login.invite}
          onClose={() => setLogin(null)}
        />
      )}
    </div>
  );
}

function EditDialog({ employee, canSensitive, onClose, onSaved }: { employee: EmployeeDto; canSensitive: boolean; onClose: () => void; onSaved: () => void }) {
  const form = useEmployeeForm(employeeUpdateSchema, editDefaults(employee));
  const save = useMutation({
    mutationFn: (v: unknown) => api.employees.update(employee.id, v),
    onSuccess: () => {
      toast.success("Employee saved");
      onSaved();
    },
    onError: (e) => {
      if (!applyServerErrors(form, e)) toast.error(errorMessage(e));
      else toast.error("Please fix the highlighted fields.");
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="xl">
        <form noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>Edit {fullName(employee)}</DialogTitle>
            <DialogDescription>Centre, department, post and manager change through Transfer so the history is kept.</DialogDescription>
          </DialogHeader>
          <DialogBody className="bg-background">
            <EmployeeFormSections form={form} mode="edit" canSensitive={canSensitive} employee={employee} />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TransferDialog({ employee, onClose, onSaved }: { employee: EmployeeDto; onClose: () => void; onSaved: () => void }) {
  const cur = employee.employment!;
  const today = new Date().toISOString().slice(0, 10);
  const form = useForm<FieldValues>({
    resolver: zodResolver(employeeTransferSchema as never) as Resolver<FieldValues>,
    defaultValues: {
      effectiveFrom: today,
      centreId: cur.centre.id,
      departmentId: cur.department.id,
      designationId: cur.designation.id,
      employmentType: cur.employmentType,
      reportingManagerId: cur.reportingManager?.id ?? null,
      reason: "",
    },
  });
  const save = useMutation({
    mutationFn: (v: unknown) => api.employees.transfer(employee.id, v),
    onSuccess: () => {
      toast.success("New employment terms saved. The previous ones are in the history.");
      onSaved();
    },
    onError: (e) => {
      if (!applyServerErrors(form, e)) toast.error(errorMessage(e));
    },
  });
  const err = (k: string) => form.formState.errors[k]?.message as string | undefined;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <form noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>Transfer or change terms</DialogTitle>
            <DialogDescription>
              Currently {cur.designation.name}, {cur.department.name} at {cur.centre.name}. The new terms start on the date below; the current ones end the day before.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Effective from" htmlFor="effectiveFrom" error={err("effectiveFrom")} required>
              <Input id="effectiveFrom" type="date" aria-invalid={!!err("effectiveFrom")} {...form.register("effectiveFrom")} />
            </Field>
            <EmploymentFields form={form} employeeId={employee.id} managerLabel={cur.reportingManager ? `${cur.reportingManager.name} (${cur.reportingManager.employeeCode})` : null} />
            <Field label="Reason" htmlFor="reason" error={err("reason")} help="For example Promotion, Transfer to Pune, Contract renewal.">
              <Input id="reason" {...form.register("reason")} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Save new terms
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
