"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarPlus, Check, Download, X } from "lucide-react";
import { toast } from "sonner";
import type { CandidateDto, InterviewDto } from "@peopleos/shared-types";
import { hireInputSchema, interviewInputSchema, offerInputSchema } from "@peopleos/validation";
import { longDate } from "@/components/attendance/format";
import { ErrorState, PageHeader } from "@/components/common/page";
import { FeedbackDialog, InterviewCard } from "@/components/recruitment/interview-parts";
import { EMPLOYMENT_LABELS, MODES, SOURCES, StageBadge, ctc } from "@/components/recruitment/recruitment-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

const API = process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1";

function useSave<T>(id: string, fn: () => Promise<T>, done: string, onClose: () => void, accept?: () => boolean) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (accept && !accept()) throw new Error("");
      return fn();
    },
    onSuccess: (r) => {
      if (r && typeof r === "object" && "stage" in r) qc.setQueryData(["recruitment", "candidate", id], r);
      else void qc.invalidateQueries({ queryKey: ["recruitment", "candidate", id] });
      void qc.invalidateQueries({ queryKey: ["recruitment", "pipeline"] });
      void qc.invalidateQueries({ queryKey: ["recruitment", "jobs"] });
      void qc.invalidateQueries({ queryKey: ["recruitment", "interviews"] });
      toast.success(done);
      onClose();
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });
}

function RejectDialog({ c, onClose }: { c: CandidateDto; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const save = useSave(c.id, () => api.recruitment.move(c.id, { stage: "REJECTED", note }), `${c.name} rejected`, onClose, () => {
    if (!note.trim()) {
      setErr("Write why the candidate is being rejected.");
      return false;
    }
    setErr(null);
    return true;
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <DialogHeader>
            <DialogTitle>Reject {c.name}?</DialogTitle>
            <DialogDescription>They leave the pipeline. You can reopen them later.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field label="Reason" htmlFor="rj-note" required error={err ?? undefined}>
              <Textarea id="rj-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="danger" loading={save.isPending}>Reject</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function OfferDialog({ c, onClose }: { c: CandidateDto; onClose: () => void }) {
  const [v, setV] = useState({ ctc: c.offer ? String(c.offer.ctc) : c.expectedCtc ? String(c.expectedCtc) : "", joiningDate: c.offer?.joiningDate ?? "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useSave(c.id, () => api.recruitment.offer(c.id, v), "Offer recorded", onClose, () => {
    const p = offerInputSchema.safeParse(v);
    const found: Record<string, string> = {};
    if (!p.success) for (const i of p.error.issues) found[String(i.path[0])] ??= i.message;
    setErrors(found);
    return p.success;
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <DialogHeader>
            <DialogTitle>Make an offer to {c.name}</DialogTitle>
            <DialogDescription>{c.expectedCtc ? `They expect ${ctc(c.expectedCtc)} a year. ` : ""}Record what was offered. When they accept, mark it so you can hire them.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Pay offered (₹ a year)" htmlFor="of-ctc" required error={errors.ctc}>
              <Input id="of-ctc" inputMode="decimal" value={v.ctc} onChange={(e) => setV({ ...v, ctc: e.target.value })} />
            </Field>
            <Field label="Joining date" htmlFor="of-join" required error={errors.joiningDate}>
              <Input id="of-join" type="date" value={v.joiningDate} onChange={(e) => setV({ ...v, joiningDate: e.target.value })} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={save.isPending}>Record offer</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function HireDialog({ c, onClose }: { c: CandidateDto; onClose: () => void }) {
  const job = useQuery({ queryKey: ["recruitment", "pipeline", c.job.id], queryFn: () => api.recruitment.pipeline(c.job.id) });
  const j = job.data?.job;
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const v = form ?? { dateOfJoining: c.offer?.joiningDate ?? "", centreId: j?.centre?.id ?? "", departmentId: j?.department?.id ?? "", designationId: j?.designation?.id ?? "", employmentType: j?.employmentType ?? "FULL_TIME", reportingManagerId: j?.hiringManager?.id ?? "" };
  const set = (k: string, val: string) => setForm({ ...v, [k]: val });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }) });
  const departments = useQuery({ queryKey: ["departments", "options", v.centreId], queryFn: () => api.departments.list({ centreId: v.centreId, pageSize: 100, isActive: "true" }), enabled: !!v.centreId });
  const designations = useQuery({ queryKey: ["designations", "options", v.departmentId], queryFn: () => api.designations.list({ departmentId: v.departmentId, pageSize: 100, isActive: "true" }), enabled: !!v.departmentId });
  const people = useQuery({ queryKey: ["recruitment", "people"], queryFn: () => api.recruitment.people() });
  const save = useSave(c.id, () => api.recruitment.hire(c.id, v), `${c.name} is now an employee`, onClose, () => {
    const p = hireInputSchema.safeParse(v);
    const found: Record<string, string> = {};
    if (!p.success) for (const i of p.error.issues) found[String(i.path[0])] ??= i.message;
    setErrors(found);
    return p.success;
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <form noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <DialogHeader>
            <DialogTitle>Hire {c.name}</DialogTitle>
            <DialogDescription>This creates their employee record. Gender, date of birth and the other details are completed afterwards, as for anyone brought in without them.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Joining date" htmlFor="h-join" required error={errors.dateOfJoining}>
                <Input id="h-join" type="date" value={v.dateOfJoining} onChange={(e) => set("dateOfJoining", e.target.value)} />
              </Field>
              <Field label="Employment type" htmlFor="h-type" required>
                <Select id="h-type" value={v.employmentType} onChange={(e) => set("employmentType", e.target.value)}>
                  {Object.entries(EMPLOYMENT_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Centre" htmlFor="h-centre" required error={errors.centreId}>
                <Select id="h-centre" value={v.centreId} onChange={(e) => setForm({ ...v, centreId: e.target.value, departmentId: "", designationId: "" })}>
                  <option value="">Choose…</option>
                  {(centres.data?.items ?? []).map((x) => (
                    <option key={x.id} value={x.id}>{x.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Department" htmlFor="h-dept" required error={errors.departmentId}>
                <Select id="h-dept" value={v.departmentId} disabled={!v.centreId} onChange={(e) => setForm({ ...v, departmentId: e.target.value, designationId: "" })}>
                  <option value="">Choose…</option>
                  {(departments.data?.items ?? []).map((x) => (
                    <option key={x.id} value={x.id}>{x.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Post" htmlFor="h-post" required error={errors.designationId}>
                <Select id="h-post" value={v.designationId} disabled={!v.departmentId} onChange={(e) => set("designationId", e.target.value)}>
                  <option value="">Choose…</option>
                  {(designations.data?.items ?? []).map((x) => (
                    <option key={x.id} value={x.id}>{x.name}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Reports to" htmlFor="h-boss">
              <Select id="h-boss" value={v.reportingManagerId} onChange={(e) => set("reportingManagerId", e.target.value)}>
                <option value="">Nobody yet</option>
                {(people.data?.items ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.employeeCode})</option>
                ))}
              </Select>
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={save.isPending}>Hire</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ScheduleDialog({ c, onClose }: { c: CandidateDto; onClose: () => void }) {
  const [v, setV] = useState({ round: "", mode: "IN_PERSON", scheduledAt: "", durationMinutes: "45", location: "" });
  const [chosen, setChosen] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const people = useQuery({ queryKey: ["recruitment", "people", search], queryFn: () => api.recruitment.people({ search }), placeholderData: (p) => p });
  const names = useQuery({ queryKey: ["recruitment", "people"], queryFn: () => api.recruitment.people() });
  const nameOf = (id: string) => [...(people.data?.items ?? []), ...(names.data?.items ?? [])].find((p) => p.id === id)?.name ?? "Chosen";
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  const save = useSave(c.id, () => api.recruitment.schedule(c.id, { ...v, interviewerIds: chosen }), "Interview scheduled. The interviewers have been told.", onClose, () => {
    const p = interviewInputSchema.safeParse({ ...v, interviewerIds: chosen });
    const found: Record<string, string> = {};
    if (!p.success) for (const i of p.error.issues) found[String(i.path[0])] ??= i.message;
    setErrors(found);
    return p.success;
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <form noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <DialogHeader>
            <DialogTitle>Schedule an interview with {c.name}</DialogTitle>
            <DialogDescription>The interviewers are notified and can then see the candidate and their resume.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Round" htmlFor="i-round" required error={errors.round}>
                <Input id="i-round" placeholder="Technical round" value={v.round} maxLength={60} onChange={(e) => set("round", e.target.value)} />
              </Field>
              <Field label="How" htmlFor="i-mode">
                <Select id="i-mode" value={v.mode} onChange={(e) => set("mode", e.target.value)}>
                  {Object.entries(MODES).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-[1fr_8rem] gap-3">
              <Field label="Date and time" htmlFor="i-when" required error={errors.scheduledAt}>
                <Input id="i-when" type="datetime-local" value={v.scheduledAt} onChange={(e) => set("scheduledAt", e.target.value)} />
              </Field>
              <Field label="Minutes" htmlFor="i-min" error={errors.durationMinutes}>
                <Input id="i-min" inputMode="numeric" value={v.durationMinutes} onChange={(e) => set("durationMinutes", e.target.value)} />
              </Field>
            </div>
            <Field label="Place or link" htmlFor="i-loc" error={errors.location}>
              <Input id="i-loc" value={v.location} maxLength={200} onChange={(e) => set("location", e.target.value)} />
            </Field>
            <fieldset>
              <legend className="mb-1 text-[13px] font-medium">Interviewers *</legend>
              {chosen.length > 0 && (
                <p className="mb-2 flex flex-wrap gap-1.5">
                  {chosen.map((id) => (
                    <Badge key={id} tone="info">
                      {nameOf(id)}
                      <button type="button" aria-label={`Remove ${nameOf(id)}`} onClick={() => setChosen((x) => x.filter((y) => y !== id))} className="ml-1">
                        <X className="size-3" aria-hidden />
                      </button>
                    </Badge>
                  ))}
                </p>
              )}
              <Input aria-label="Search interviewers" placeholder="Search by name or code" value={search} onChange={(e) => setSearch(e.target.value)} />
              <ul className="mt-2 max-h-40 divide-y divide-border overflow-y-auto rounded-md border border-border" aria-label="People">
                {(people.data?.items ?? []).map((p) => (
                  <li key={p.id}>
                    <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[13px] hover:bg-surface-muted/60">
                      <input type="checkbox" checked={chosen.includes(p.id)} onChange={(e) => setChosen((x) => (e.target.checked ? [...x, p.id] : x.filter((y) => y !== p.id)))} />
                      <span>{p.name}</span>
                      <span className="text-xs text-subtle">{[p.employeeCode, p.designation].filter(Boolean).join(" · ")}</span>
                    </label>
                  </li>
                ))}
              </ul>
              {errors.interviewerIds && <p className="mt-1 text-xs text-danger">{errors.interviewerIds}</p>}
            </fieldset>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={save.isPending}>Schedule</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Dialogs = "reject" | "offer" | "hire" | "schedule" | null;

export default function CandidatePage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [feedback, setFeedback] = useState<InterviewDto | null>(null);
  const q = useQuery({ queryKey: ["recruitment", "candidate", id], queryFn: () => api.recruitment.candidate(id) });
  const c = q.data;
  const after = (r: CandidateDto) => {
    qc.setQueryData(["recruitment", "candidate", id], r);
    void qc.invalidateQueries({ queryKey: ["recruitment", "pipeline"] });
    void qc.invalidateQueries({ queryKey: ["recruitment", "jobs"] });
  };
  const move = useMutation({ mutationFn: (stage: string) => api.recruitment.move(id, { stage }), onSuccess: after, onError: (e) => toast.error(errorMessage(e)) });
  const respond = useMutation({ mutationFn: (accepted: boolean) => api.recruitment.offerResponse(id, { accepted }), onSuccess: (r) => { after(r); toast.success(r.stage === "WITHDRAWN" ? "Recorded as declined" : "Offer accepted"); }, onError: (e) => toast.error(errorMessage(e)) });
  const cancel = useMutation({ mutationFn: (i: InterviewDto) => api.recruitment.cancelInterview(i.id), onSuccess: (r) => { after(r); toast.success("Interview cancelled"); }, onError: (e) => toast.error(errorMessage(e)) });

  const manage = !!c?.can.manage;
  const open = c && ["APPLIED", "SCREENING", "INTERVIEW", "OFFER"].includes(c.stage);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href={c ? `/recruitment/jobs/${c.job.id}` : "/recruitment"} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> Back
      </Link>
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !c ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <PageHeader
            title={c.name}
            description={`${c.job.title} · applied ${longDate(c.appliedAt.slice(0, 10))}`}
            actions={
              <>
                <StageBadge stage={c.stage} />
                {manage && open && c.stage !== "OFFER" && (
                  <Button variant="secondary" onClick={() => setDialog("schedule")}>
                    <CalendarPlus /> Schedule interview
                  </Button>
                )}
              </>
            }
          />

          {manage && (
            <Card className="flex flex-wrap items-center gap-2 p-4" role="group" aria-label="Move the candidate">
              {c.stage === "APPLIED" && (
                <Button variant="secondary" loading={move.isPending} onClick={() => move.mutate("SCREENING")}>
                  Move to screening
                </Button>
              )}
              {(c.stage === "SCREENING" || c.stage === "INTERVIEW") && c.stage === "SCREENING" && (
                <Button variant="secondary" loading={move.isPending} onClick={() => move.mutate("APPLIED")}>
                  Back to applied
                </Button>
              )}
              {c.stage === "INTERVIEW" && <Button onClick={() => setDialog("offer")}>Make an offer</Button>}
              {c.stage === "OFFER" && c.offer?.response === "PENDING" && (
                <>
                  <Button loading={respond.isPending} onClick={() => respond.mutate(true)}>
                    <Check /> Offer accepted
                  </Button>
                  <Button variant="secondary" loading={respond.isPending} onClick={() => respond.mutate(false)}>
                    Offer declined
                  </Button>
                  <Button variant="secondary" onClick={() => setDialog("offer")}>
                    Change the offer
                  </Button>
                </>
              )}
              {c.stage === "OFFER" && c.offer?.response === "ACCEPTED" && <Button onClick={() => setDialog("hire")}>Hire {c.firstName}</Button>}
              {open && (
                <Button variant="danger" onClick={() => setDialog("reject")}>
                  Reject
                </Button>
              )}
              {(c.stage === "REJECTED" || c.stage === "WITHDRAWN") && (
                <Button variant="secondary" loading={move.isPending} onClick={() => move.mutate("SCREENING")}>
                  Reopen
                </Button>
              )}
              {c.stage === "HIRED" && c.hiredEmployee && (
                <p className="text-[13px]">
                  Hired as{" "}
                  <Link href={`/employees/${c.hiredEmployee.id}`} className="font-medium text-primary hover:underline">
                    {c.hiredEmployee.name} ({c.hiredEmployee.employeeCode})
                  </Link>
                </p>
              )}
            </Card>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Candidate</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="space-y-1.5 text-[13px]">
                  {(
                    [
                      ["Email", c.email],
                      ["Mobile", c.mobile ?? "—"],
                      ["Source", SOURCES[c.source]],
                      ["Employer", c.currentCompany ?? "—"],
                      ["Experience", c.experienceYears !== null ? `${c.experienceYears} years` : "—"],
                      ...(c.can.seeMoney ? [["Current pay", ctc(c.currentCtc)], ["Expected pay", ctc(c.expectedCtc)]] : []),
                    ] as [string, string][]
                  ).map(([k, val]) => (
                    <div key={k} className="flex justify-between gap-3">
                      <dt className="text-subtle">{k}</dt>
                      <dd className="text-right font-medium">{val}</dd>
                    </div>
                  ))}
                </dl>
                {c.hasResume && (
                  <a href={`${API}/recruitment/candidates/${c.id}/resume`} download className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-primary hover:underline" aria-label={`Download resume ${c.resumeName ?? ""}`}>
                    <Download className="size-4" aria-hidden /> {c.resumeName ?? "Resume"}
                  </a>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Offer and progress</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-[13px]">
                {c.offer ? (
                  <p>
                    <span className="font-medium">Offer: </span>
                    {ctc(c.offer.ctc)} a year, joining {longDate(c.offer.joiningDate)}.{" "}
                    <Badge tone={c.offer.response === "ACCEPTED" ? "success" : "warning"}>{c.offer.response === "ACCEPTED" ? "Accepted" : "Waiting for an answer"}</Badge>
                  </p>
                ) : (
                  <p className="text-muted">No offer yet.</p>
                )}
                {c.rejectionReason && (
                  <p>
                    <span className="font-medium">Reason for rejection: </span>
                    {c.rejectionReason}
                  </p>
                )}
                {c.stageHistory.length > 0 && (
                  <ol className="space-y-1.5 border-l border-border pl-3" aria-label="History">
                    {c.stageHistory.map((h, i) => (
                      <li key={i}>
                        <span className="font-medium">{h.stage.charAt(0) + h.stage.slice(1).toLowerCase()}</span> <span className="text-subtle">· {h.by} · {formatDateTime(h.at)}</span>
                        {h.note && <span className="block text-muted">{h.note}</span>}
                      </li>
                    ))}
                  </ol>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Interviews</CardTitle>
            </CardHeader>
            <CardContent>
              {c.interviews.length === 0 ? (
                <p className="text-[13px] text-muted">No interviews yet.</p>
              ) : (
                <ul className="space-y-3" aria-label="Interviews">
                  {c.interviews.map((i) => (
                    <li key={i.id}>
                      <InterviewCard i={i} onFeedback={setFeedback} onCancel={(x) => cancel.mutate(x)} cancelling={cancel.isPending && cancel.variables?.id === i.id} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {dialog === "reject" && <RejectDialog c={c} onClose={() => setDialog(null)} />}
          {dialog === "offer" && <OfferDialog c={c} onClose={() => setDialog(null)} />}
          {dialog === "hire" && <HireDialog c={c} onClose={() => setDialog(null)} />}
          {dialog === "schedule" && <ScheduleDialog c={c} onClose={() => setDialog(null)} />}
          {feedback && <FeedbackDialog interview={feedback} onClose={() => setFeedback(null)} />}
        </>
      )}
    </div>
  );
}
