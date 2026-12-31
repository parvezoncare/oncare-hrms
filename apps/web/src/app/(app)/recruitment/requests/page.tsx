"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ClipboardList, Plus, XCircle } from "lucide-react";
import { toast } from "sonner";
import type { JobOpeningDto } from "@peopleos/shared-types";
import { jobRequestSchema } from "@peopleos/validation";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { EMPLOYMENT_LABELS, JOB_STATUS } from "@/components/recruitment/recruitment-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const REQUEST_TYPE_LABEL: Record<string, string> = { NEW_POSITION: "New position", REPLACEMENT: "Replacement", EXPANSION: "Team expansion" };

function RequestDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ title: "", requestType: "NEW_POSITION", centreId: "", departmentId: "", designationId: "", employmentType: "FULL_TIME", openings: "1", neededBy: "", experience: "", justification: "", description: "", requirements: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }) });
  const departments = useQuery({ queryKey: ["departments", "options", v.centreId], queryFn: () => api.departments.list({ centreId: v.centreId, pageSize: 100, isActive: "true" }), enabled: !!v.centreId });
  const designations = useQuery({ queryKey: ["designations", "options", v.departmentId], queryFn: () => api.designations.list({ departmentId: v.departmentId, pageSize: 100, isActive: "true" }), enabled: !!v.departmentId });
  const send = useMutation({
    mutationFn: () => {
      const parsed = jobRequestSchema.safeParse(v);
      if (!parsed.success) {
        const found: Record<string, string> = {};
        for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
        setErrors(found);
        throw new Error("");
      }
      setErrors({});
      return api.recruitment.createRequest(v);
    },
    onSuccess: () => {
      toast.success("Request sent to HR. After HR, the Super Admin approves it.");
      void qc.invalidateQueries({ queryKey: ["recruitment"] });
      onClose();
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <form
          noValidate
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>Ask for a new hire</DialogTitle>
            <DialogDescription>You are named as the hiring manager. HR approves first, then the Super Admin; only then does it become an open position.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-[1fr_8rem] gap-3">
              <Field label="Job title" htmlFor="r-title" required error={errors.title}>
                <Input id="r-title" value={v.title} maxLength={100} onChange={(e) => set("title", e.target.value)} />
              </Field>
              <Field label="Positions" htmlFor="r-openings" required error={errors.openings}>
                <Input id="r-openings" inputMode="numeric" value={v.openings} onChange={(e) => set("openings", e.target.value)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Why is this hire needed?" htmlFor="r-kind" required>
                <Select id="r-kind" value={v.requestType} onChange={(e) => set("requestType", e.target.value)}>
                  <option value="NEW_POSITION">A new position</option>
                  <option value="REPLACEMENT">Replacing someone who left</option>
                  <option value="EXPANSION">Expanding the team</option>
                </Select>
              </Field>
              <Field label="Needed by" htmlFor="r-needed" error={errors.neededBy} help="Optional. The date you want them to join by.">
                <Input id="r-needed" type="date" value={v.neededBy} onChange={(e) => set("neededBy", e.target.value)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Centre" htmlFor="r-centre" required error={errors.centreId}>
                <Select id="r-centre" value={v.centreId} onChange={(e) => setV((x) => ({ ...x, centreId: e.target.value, departmentId: "", designationId: "" }))}>
                  <option value="">Any centre</option>
                  {(centres.data?.items ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Department" htmlFor="r-dept" required error={errors.departmentId}>
                <Select id="r-dept" value={v.departmentId} disabled={!v.centreId} onChange={(e) => setV((x) => ({ ...x, departmentId: e.target.value, designationId: "" }))}>
                  <option value="">Not decided</option>
                  {(departments.data?.items ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Designation (the post)" htmlFor="r-post" required error={errors.designationId}>
                <Select id="r-post" value={v.designationId} disabled={!v.departmentId} onChange={(e) => set("designationId", e.target.value)}>
                  <option value="">Not decided</option>
                  {(designations.data?.items ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Employment type" htmlFor="r-type">
                <Select id="r-type" value={v.employmentType} onChange={(e) => set("employmentType", e.target.value)}>
                  {Object.entries(EMPLOYMENT_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Experience wanted" htmlFor="r-exp" help="For example 2 to 4 years.">
                <Input id="r-exp" maxLength={60} value={v.experience} onChange={(e) => set("experience", e.target.value)} />
              </Field>
            </div>
            <Field label="What is the need?" htmlFor="r-just" required error={errors.justification} help="Why you need this person: workload, a vacancy, a new service.">
              <Textarea id="r-just" rows={3} maxLength={1000} value={v.justification} onChange={(e) => set("justification", e.target.value)} />
            </Field>
            <Field label="Job description (JD)" htmlFor="r-desc" required error={errors.description} help="What the person will do day to day.">
              <Textarea id="r-desc" rows={4} value={v.description} onChange={(e) => set("description", e.target.value)} />
            </Field>
            <Field label="Skills and qualifications" htmlFor="r-req" error={errors.requirements}>
              <Textarea id="r-req" rows={3} value={v.requirements} onChange={(e) => set("requirements", e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={send.isPending}>
              Send request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RejectDialog({ job, onClose }: { job: JobOpeningDto; onClose: () => void }) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reject = useMutation({
    mutationFn: () => api.recruitment.decideRequest(job.id, { decision: "REJECT", note }),
    onSuccess: () => {
      toast.success("Request turned down");
      void qc.invalidateQueries({ queryKey: ["recruitment"] });
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Turn down {job.title}</DialogTitle>
          <DialogDescription>The manager sees your reason.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="Why?" htmlFor="rj-note" required error={error ?? undefined}>
            <Textarea id="rj-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={reject.isPending} onClick={() => reject.mutate()}>
            Turn down
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function HiringRequestsPage() {
  const { can, user } = useAuth();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [rejecting, setRejecting] = useState<JobOpeningDto | null>(null);
  const q = useQuery({ queryKey: ["recruitment", "requests"], queryFn: () => api.recruitment.requests() });
  const approve = useMutation({
    mutationFn: (j: JobOpeningDto) => api.recruitment.decideRequest(j.id, { decision: "APPROVE" }),
    onSuccess: (j) => {
      toast.success(j.status === "OPEN" ? "Approved. It is now an open position." : "Approved. It now waits for the Super Admin.");
      void qc.invalidateQueries({ queryKey: ["recruitment"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const canAsk = can("recruitment:request");
  const items = q.data?.items ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader
        title="Hiring requests"
        description="A manager asks for a hire under them. HR approves first, then the Super Admin."
        actions={
          canAsk && (
            <Button onClick={() => setAsking(true)}>
              <Plus /> Ask for a hire
            </Button>
          )
        }
      />
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-28 w-full" />
      ) : items.length === 0 ? (
        <EmptyState icon={ClipboardList} title="No hiring requests" description={canAsk ? "Use “Ask for a hire” when your team needs another person." : "Nothing is waiting for a decision."} />
      ) : (
        <div className="space-y-3">
          {items.map((j) => {
            const mine = j.request?.requestedBy === user.displayName;
            const waiting = j.status === "PENDING_APPROVAL";
            const needsHr = waiting && !j.request?.hrApproved && can("recruitment:approve");
            const needsFinal = waiting && !!j.request?.hrApproved && can("recruitment:approve_final");
            return (
              <Card key={j.id} className="space-y-2 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[14px] font-semibold">{j.title}</p>
                    <p className="text-xs text-subtle">
                      {`${j.openings} position${j.openings === 1 ? "" : "s"} · ${EMPLOYMENT_LABELS[j.employmentType] ?? j.employmentType} · asked by ${j.request?.requestedBy ?? "someone"}`}
                    </p>
                    <p className="text-xs text-subtle">{[j.designation?.name, j.department?.name, j.centre?.name].filter(Boolean).join(" · ") || "Any centre"}</p>
                  </div>
                  <Badge tone={JOB_STATUS[j.status].tone}>{j.status === "OPEN" ? "Approved" : JOB_STATUS[j.status].label}</Badge>
                </div>
                <p className="text-xs text-subtle">
                  {[j.request?.type ? REQUEST_TYPE_LABEL[j.request.type] : null, j.request?.neededBy ? `needed by ${j.request.neededBy}` : null, j.request?.experience ? `experience ${j.request.experience}` : null].filter(Boolean).join(" · ")}
                </p>
                {j.request?.justification && (
                  <p className="text-[13px]">
                    <span className="font-medium">Need: </span>
                    <span className="whitespace-pre-wrap text-muted">{j.request.justification}</span>
                  </p>
                )}
                {j.description && (
                  <p className="text-[13px]">
                    <span className="font-medium">JD: </span>
                    <span className="whitespace-pre-wrap text-muted">{j.description}</span>
                  </p>
                )}
                {j.requirements && (
                  <p className="text-[13px]">
                    <span className="font-medium">Skills: </span>
                    <span className="whitespace-pre-wrap text-muted">{j.requirements}</span>
                  </p>
                )}
                <p className="text-xs text-subtle">{`HR: ${j.request?.hrApproved ? "approved" : "waiting"} · Super Admin: ${j.request?.finalApproved ? "approved" : "waiting"}`}</p>
                {j.status === "REJECTED" && j.request?.note && <p className="text-xs text-danger">{`Turned down: ${j.request.note}`}</p>}
                {(needsHr || needsFinal) && !mine && (
                  <div className="flex gap-2 pt-1">
                    <Button size="sm" loading={approve.isPending && approve.variables?.id === j.id} onClick={() => approve.mutate(j)} aria-label={`Approve ${j.title}`}>
                      <CheckCircle2 /> {needsFinal ? "Give final approval" : "Approve as HR"}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setRejecting(j)} aria-label={`Turn down ${j.title}`}>
                      <XCircle /> Turn down
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
      {asking && <RequestDialog onClose={() => setAsking(false)} />}
      {rejecting && <RejectDialog job={rejecting} onClose={() => setRejecting(null)} />}
    </div>
  );
}
