"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Star } from "lucide-react";
import { toast } from "sonner";
import type { CandidateCardDto } from "@peopleos/shared-types";
import { candidateInputSchema } from "@peopleos/validation";
import { ErrorState, PageHeader } from "@/components/common/page";
import { BOARD_STAGES, EMPLOYMENT_LABELS, JOB_STATUS, SOURCES, STAGE } from "@/components/recruitment/recruitment-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const MAX_BYTES = 5 * 1024 * 1024;

function CandidateDialog({ jobId, onClose }: { jobId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [v, setV] = useState({ firstName: "", lastName: "", email: "", mobile: "", source: "OTHER", currentCompany: "", experienceYears: "", currentCtc: "", expectedCtc: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  const save = useMutation({
    mutationFn: () => {
      const parsed = candidateInputSchema.safeParse(v);
      const found: Record<string, string> = {};
      if (!parsed.success) for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
      const f = file.current?.files?.[0];
      if (f && f.size > MAX_BYTES) found.resume = "The file is larger than 5 MB.";
      setErrors(found);
      if (Object.keys(found).length > 0) throw new Error("");
      const form = new FormData();
      for (const [k, val] of Object.entries(v)) if (val !== "") form.append(k, val);
      if (f) form.append("resume", f);
      return api.recruitment.addCandidate(jobId, form);
    },
    onSuccess: (c) => {
      toast.success(`${c.name} added`);
      void qc.invalidateQueries({ queryKey: ["recruitment"] });
      onClose();
      router.push(`/recruitment/candidates/${c.id}`);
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
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>Add a candidate</DialogTitle>
            <DialogDescription>They start at the Applied stage.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="First name" htmlFor="c-first" required error={errors.firstName}>
                <Input id="c-first" value={v.firstName} onChange={(e) => set("firstName", e.target.value)} />
              </Field>
              <Field label="Last name" htmlFor="c-last" required error={errors.lastName}>
                <Input id="c-last" value={v.lastName} onChange={(e) => set("lastName", e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Email" htmlFor="c-email" required error={errors.email}>
                <Input id="c-email" type="email" value={v.email} onChange={(e) => set("email", e.target.value)} />
              </Field>
              <Field label="Mobile" htmlFor="c-mobile" error={errors.mobile}>
                <Input id="c-mobile" inputMode="tel" value={v.mobile} onChange={(e) => set("mobile", e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Where they came from" htmlFor="c-source">
                <Select id="c-source" value={v.source} onChange={(e) => set("source", e.target.value)}>
                  {Object.entries(SOURCES).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Current employer" htmlFor="c-company" error={errors.currentCompany}>
                <Input id="c-company" value={v.currentCompany} onChange={(e) => set("currentCompany", e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Experience (years)" htmlFor="c-exp" error={errors.experienceYears}>
                <Input id="c-exp" inputMode="decimal" value={v.experienceYears} onChange={(e) => set("experienceYears", e.target.value)} />
              </Field>
              <Field label="Current pay (₹ a year)" htmlFor="c-cur" error={errors.currentCtc}>
                <Input id="c-cur" inputMode="decimal" value={v.currentCtc} onChange={(e) => set("currentCtc", e.target.value)} />
              </Field>
              <Field label="Expected pay (₹ a year)" htmlFor="c-exp-ctc" error={errors.expectedCtc}>
                <Input id="c-exp-ctc" inputMode="decimal" value={v.expectedCtc} onChange={(e) => set("expectedCtc", e.target.value)} />
              </Field>
            </div>
            <Field label="Resume" htmlFor="c-resume" error={errors.resume} help="PDF or Word (.docx), up to 5 MB.">
              <Input id="c-resume" ref={file} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Add candidate
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Card1({ c }: { c: CandidateCardDto }) {
  return (
    <li>
      <Link href={`/recruitment/candidates/${c.id}`} className="block rounded-lg border border-border bg-surface p-3 shadow-card transition-colors hover:border-primary/40" aria-label={`Open ${c.name}`}>
        <p className="font-medium">{c.name}</p>
        <p className="text-xs text-subtle">{[c.currentCompany, c.experienceYears !== null ? `${c.experienceYears} yrs` : null].filter(Boolean).join(" · ") || SOURCES[c.source]}</p>
        <div className="mt-2 flex items-center gap-2 text-xs text-muted">
          {c.interviews > 0 && <span>{c.interviews} interview{c.interviews === 1 ? "" : "s"}</span>}
          {c.averageRating !== null && (
            <span className="inline-flex items-center gap-0.5">
              <Star className="size-3 text-warning" aria-hidden /> {c.averageRating}
            </span>
          )}
        </div>
      </Link>
    </li>
  );
}

export default function JobPipelinePage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ["recruitment", "pipeline", id], queryFn: () => api.recruitment.pipeline(id), enabled: can("recruitment:read") });
  const d = q.data;
  const closed = d?.candidates.filter((c) => c.stage === "REJECTED" || c.stage === "WITHDRAWN") ?? [];
  return (
    <div className="space-y-4">
      <Link href="/recruitment" className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> All openings
      </Link>
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !d ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <PageHeader
            title={d.job.title}
            description={[d.job.designation?.name, d.job.department?.name, d.job.centre?.name, EMPLOYMENT_LABELS[d.job.employmentType], `${d.job.counts.hired} of ${d.job.openings} filled`, d.job.hiringManager ? `Hiring manager: ${d.job.hiringManager.name}` : null].filter(Boolean).join(" · ")}
            actions={
              <>
                <Badge tone={JOB_STATUS[d.job.status].tone}>{JOB_STATUS[d.job.status].label}</Badge>
                {can("recruitment:manage") && d.job.status !== "CLOSED" && (
                  <Button onClick={() => setAdding(true)}>
                    <Plus /> Add candidate
                  </Button>
                )}
              </>
            }
          />
          {(d.job.description || d.job.requirements) && (
            <Card className="space-y-2 p-5 text-[13px]">
              {d.job.description && <p className="whitespace-pre-line">{d.job.description}</p>}
              {d.job.requirements && (
                <p className="whitespace-pre-line text-muted">
                  <span className="font-medium text-foreground">What we look for: </span>
                  {d.job.requirements}
                </p>
              )}
            </Card>
          )}
          <div className="grid gap-3 overflow-x-auto pb-2 md:grid-cols-5" role="list" aria-label="Hiring pipeline">
            {BOARD_STAGES.map((stage) => {
              const here = d.candidates.filter((c) => c.stage === stage);
              return (
                <section key={stage} aria-label={STAGE[stage].label} className="min-w-44 rounded-xl bg-surface-muted/60 p-2.5" role="listitem">
                  <h2 className="mb-2 flex items-center justify-between px-1 text-[13px] font-semibold">
                    {STAGE[stage].label}
                    <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-medium text-muted">{here.length}</span>
                  </h2>
                  <ul className="space-y-2">
                    {here.map((c) => (
                      <Card1 key={c.id} c={c} />
                    ))}
                    {here.length === 0 && <li className="px-1 py-3 text-center text-xs text-subtle">Nobody here</li>}
                  </ul>
                </section>
              );
            })}
          </div>
          {closed.length > 0 && (
            <Card className="p-4">
              <h2 className="mb-2 text-[13px] font-semibold">Rejected or withdrawn ({closed.length})</h2>
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {closed.map((c) => (
                  <li key={c.id}>
                    <Link href={`/recruitment/candidates/${c.id}`} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-[13px] hover:border-primary/40">
                      <span>{c.name}</span>
                      <Badge tone={STAGE[c.stage].tone}>{STAGE[c.stage].label}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {adding && <CandidateDialog jobId={id} onClose={() => setAdding(false)} />}
        </>
      )}
    </div>
  );
}
