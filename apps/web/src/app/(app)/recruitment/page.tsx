"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { JobOpeningDto, JobStatus } from "@peopleos/shared-types";
import { jobOpeningInputSchema } from "@peopleos/validation";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { EMPLOYMENT_LABELS, JOB_STATUS } from "@/components/recruitment/recruitment-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const PAGE_SIZE = 15;

function JobDialog({ job, onClose }: { job: JobOpeningDto | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({
    title: job?.title ?? "",
    centreId: job?.centre?.id ?? "",
    departmentId: job?.department?.id ?? "",
    designationId: job?.designation?.id ?? "",
    employmentType: job?.employmentType ?? "FULL_TIME",
    openings: String(job?.openings ?? 1),
    hiringManagerId: job?.hiringManager?.id ?? "",
    ctcMin: job?.ctcMin != null ? String(job.ctcMin) : "",
    ctcMax: job?.ctcMax != null ? String(job.ctcMax) : "",
    description: job?.description ?? "",
    requirements: job?.requirements ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }) });
  const departments = useQuery({ queryKey: ["departments", "options", v.centreId], queryFn: () => api.departments.list({ centreId: v.centreId, pageSize: 100, isActive: "true" }), enabled: !!v.centreId });
  const designations = useQuery({ queryKey: ["designations", "options", v.departmentId], queryFn: () => api.designations.list({ departmentId: v.departmentId, pageSize: 100, isActive: "true" }), enabled: !!v.departmentId });
  // The hiring manager is picked from the chosen department; with no department chosen, from everyone.
  const people = useQuery({
    queryKey: ["employees", "hiring-manager", v.departmentId],
    queryFn: async () => (v.departmentId ? (await api.employees.list({ departmentId: v.departmentId, status: "ACTIVE", pageSize: 100 })).items.map((e) => ({ id: e.id, name: `${e.firstName} ${e.lastName}`, employeeCode: e.employeeCode })) : (await api.recruitment.people()).items),
  });

  const save = useMutation({
    mutationFn: () => {
      const parsed = jobOpeningInputSchema.safeParse(v);
      if (!parsed.success) {
        const found: Record<string, string> = {};
        for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
        setErrors(found);
        throw new Error("");
      }
      setErrors({});
      return job ? api.recruitment.updateJob(job.id, v) : api.recruitment.createJob(v);
    },
    onSuccess: () => {
      toast.success(job ? "Opening saved" : "Opening created");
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
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{job ? "Edit job opening" : "New job opening"}</DialogTitle>
            <DialogDescription>The centre, department and post are used to pre-fill the employee record when someone is hired.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-[1fr_8rem] gap-3">
              <Field label="Job title" htmlFor="j-title" required error={errors.title}>
                <Input id="j-title" value={v.title} maxLength={100} onChange={(e) => set("title", e.target.value)} />
              </Field>
              <Field label="Positions" htmlFor="j-openings" required error={errors.openings}>
                <Input id="j-openings" inputMode="numeric" value={v.openings} onChange={(e) => set("openings", e.target.value)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Centre" htmlFor="j-centre">
                <Select id="j-centre" value={v.centreId} onChange={(e) => setV((x) => ({ ...x, centreId: e.target.value, departmentId: "", designationId: "" }))}>
                  <option value="">Any centre</option>
                  {(centres.data?.items ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Department" htmlFor="j-dept">
                <Select id="j-dept" value={v.departmentId} disabled={!v.centreId} onChange={(e) => setV((x) => ({ ...x, departmentId: e.target.value, designationId: "", hiringManagerId: "" }))}>
                  <option value="">Not decided</option>
                  {(departments.data?.items ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Post" htmlFor="j-post">
                <Select id="j-post" value={v.designationId} disabled={!v.departmentId} onChange={(e) => set("designationId", e.target.value)}>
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
              <Field label="Employment type" htmlFor="j-type">
                <Select id="j-type" value={v.employmentType} onChange={(e) => set("employmentType", e.target.value)}>
                  {Object.entries(EMPLOYMENT_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Hiring manager" htmlFor="j-boss">
                <Select id="j-boss" value={v.hiringManagerId} onChange={(e) => set("hiringManagerId", e.target.value)}>
                  <option value="">Not decided</option>
                  {(people.data ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.employeeCode})
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="CTC from (₹ per year)" htmlFor="j-ctc-min" error={errors.ctcMin} help="Optional. Only HR sees the pay range.">
                <Input id="j-ctc-min" inputMode="numeric" value={v.ctcMin} onChange={(e) => set("ctcMin", e.target.value)} />
              </Field>
              <Field label="CTC up to (₹ per year)" htmlFor="j-ctc-max" error={errors.ctcMax}>
                <Input id="j-ctc-max" inputMode="numeric" value={v.ctcMax} onChange={(e) => set("ctcMax", e.target.value)} />
              </Field>
            </div>
            <Field label="About the role" htmlFor="j-desc" error={errors.description}>
              <Textarea id="j-desc" rows={3} value={v.description} onChange={(e) => set("description", e.target.value)} />
            </Field>
            <Field label="What we look for" htmlFor="j-req" error={errors.requirements}>
              <Textarea id="j-req" rows={3} value={v.requirements} onChange={(e) => set("requirements", e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {job ? "Save" : "Create opening"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function JobOpeningsPage() {
  const { can } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [status, setStatus] = useState<JobStatus | "">("OPEN");
  const [search, setSearch] = useState("");
  const [pageNo, setPageNo] = useState(1);
  const [editing, setEditing] = useState<JobOpeningDto | "new" | null>(null);
  const params = { status: status || undefined, search: search || undefined, page: pageNo, pageSize: PAGE_SIZE };
  const q = useQuery({ queryKey: ["recruitment", "jobs", params], queryFn: () => api.recruitment.jobs(params), placeholderData: (p) => p, enabled: can("recruitment:read") });
  const setJobStatus = useMutation({
    mutationFn: ({ id, next }: { id: string; next: JobStatus }) => api.recruitment.setJobStatus(id, next),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["recruitment"] }),
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (!can("recruitment:read")) return <PageHeader title="Job openings" description="You do not have permission to see job openings." />;
  const manage = can("recruitment:manage");

  const columns: Column<JobOpeningDto>[] = [
    {
      key: "title",
      header: "Opening",
      cell: (j) => (
        <div>
          <div className="font-medium">{j.title}</div>
          <div className="text-xs text-subtle">{[j.designation?.name, j.department?.name, j.centre?.name].filter(Boolean).join(" · ") || "Any centre"}</div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (j) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={JOB_STATUS[j.status].tone}>{JOB_STATUS[j.status].label}</Badge>
          {j.counts.hired >= j.openings && <Badge tone="success">Filled</Badge>}
        </div>
      ),
    },
    { key: "pos", header: "Positions", hideOnMobile: true, cell: (j) => `${j.counts.hired} of ${j.openings} filled` },
    { key: "cands", header: "Candidates", hideOnMobile: true, cell: (j) => `${j.counts.active} in progress, ${j.counts.total} in all` },
    { key: "boss", header: "Hiring manager", hideOnMobile: true, cell: (j) => j.hiringManager?.name ?? "—" },
    ...(manage ? [{ key: "ctc", header: "CTC (per year)", hideOnMobile: true, cell: (j: JobOpeningDto) => (j.ctcMin != null || j.ctcMax != null ? [j.ctcMin, j.ctcMax].map((n) => (n == null ? "—" : `₹${n.toLocaleString("en-IN")}`)).join(" to ") : "—") }] : []),
    {
      key: "act",
      header: "",
      className: "w-56",
      cell: (j) =>
        manage ? (
          <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
            <Button size="sm" variant="secondary" aria-label={`Edit ${j.title}`} onClick={() => setEditing(j)}>
              Edit
            </Button>
            {j.status === "OPEN" && (
              <Button size="sm" variant="secondary" aria-label={`Close ${j.title}`} onClick={() => setJobStatus.mutate({ id: j.id, next: "CLOSED" })}>
                Close
              </Button>
            )}
            {j.status !== "OPEN" && (
              <Button size="sm" variant="secondary" aria-label={`Reopen ${j.title}`} onClick={() => setJobStatus.mutate({ id: j.id, next: "OPEN" })}>
                Reopen
              </Button>
            )}
          </div>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title="Job openings"
        description="Positions you are hiring for. Open one to see its candidates."
        actions={
          manage && (
            <Button onClick={() => setEditing("new")}>
              <Plus /> New opening
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <Input
            aria-label="Search openings"
            placeholder="Search by title"
            className="max-w-64"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPageNo(1);
            }}
          />
          <Select
            aria-label="Status"
            className="max-w-44"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as JobStatus | "");
              setPageNo(1);
            }}
          >
            <option value="">Every status</option>
            <option value="OPEN">Open</option>
            <option value="ON_HOLD">On hold</option>
            <option value="CLOSED">Closed</option>
            <option value="PENDING_APPROVAL">Waiting for approval</option>
            <option value="REJECTED">Turned down</option>
          </Select>
        </div>
        {q.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={q.data?.items} loading={q.isLoading} page={pageNo} pageSize={PAGE_SIZE} total={q.data?.total} onPageChange={setPageNo} onRowClick={(j) => router.push(`/recruitment/jobs/${j.id}`)} empty={<DefaultEmpty title="No job openings" description={manage ? "Create an opening to start adding candidates." : "Nothing is open right now."} />} />
        )}
      </Card>
      {editing && <JobDialog job={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
