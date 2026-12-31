"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Plus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import type { JoiningFormListItemDto, JoiningFormStatus, JoiningInviteResultDto } from "@peopleos/shared-types";
import { joiningInviteSchema } from "@peopleos/validation";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { EMPLOYMENT_TYPE_OPTIONS } from "@/components/employees/options";
import { JOINING_STATUS } from "@/components/joining/joining-meta";
import { api, errorMessage } from "@/lib/api";
import { longDate } from "@/components/attendance/format";

const PAGE_SIZE = 15;

function LinkDialog({ result, onClose }: { result: JoiningInviteResultDto; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{result.emailed ? "Joining form sent" : "Copy the link and send it"}</DialogTitle>
          <DialogDescription>
            {result.emailed ? `The link was emailed to ${result.form.email}. You can also copy it below.` : "Email is not set up on the server, so nothing was emailed. Copy the private link and send it on WhatsApp or email."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <Input readOnly aria-label="Private link" value={result.link} onFocus={(e) => e.currentTarget.select()} />
          <p className="text-xs text-subtle">The link is private to {result.form.name} and works for 14 days. It is shown only now.</p>
        </DialogBody>
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              void navigator.clipboard.writeText(result.link);
              toast.success("Link copied");
            }}
          >
            <Copy /> Copy link
          </Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InviteDialog({ onClose, onSent }: { onClose: () => void; onSent: (r: JoiningInviteResultDto) => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ name: "", email: "", mobile: "", centreId: "", departmentId: "", designationId: "", employmentType: "FULL_TIME", dateOfJoining: "", reportingManagerId: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }) });
  const departments = useQuery({ queryKey: ["departments", "options", v.centreId], queryFn: () => api.departments.list({ centreId: v.centreId, pageSize: 100, isActive: "true" }), enabled: !!v.centreId });
  const designations = useQuery({ queryKey: ["designations", "options", v.departmentId], queryFn: () => api.designations.list({ departmentId: v.departmentId, pageSize: 100, isActive: "true" }), enabled: !!v.departmentId });
  // Only the people of the chosen department can be the reporting manager.
  const people = useQuery({
    queryKey: ["employees", "by-department", v.departmentId],
    queryFn: () => api.employees.list({ departmentId: v.departmentId, status: "ACTIVE", pageSize: 100 }),
    enabled: !!v.departmentId,
  });
  const send = useMutation({
    mutationFn: () => {
      const body = { ...v, mobile: v.mobile || undefined, reportingManagerId: v.reportingManagerId || undefined };
      const parsed = joiningInviteSchema.safeParse(body);
      if (!parsed.success) {
        const found: Record<string, string> = {};
        for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
        setErrors(found);
        throw new Error("");
      }
      setErrors({});
      return api.joining.invite(body);
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["joining"] });
      onSent(r);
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
            <DialogTitle>Send a joining form</DialogTitle>
            <DialogDescription>The new joiner fills in their details and uploads their documents (and the signed offer letter) through a private link. You then check everything and create their employee record.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Full name" htmlFor="i-name" required error={errors.name}>
                <Input id="i-name" value={v.name} maxLength={120} onChange={(e) => set("name", e.target.value)} />
              </Field>
              <Field label="Personal email" htmlFor="i-email" required error={errors.email} help="The form link is sent here.">
                <Input id="i-email" type="email" value={v.email} onChange={(e) => set("email", e.target.value)} />
              </Field>
              <Field label="Mobile" htmlFor="i-mobile" error={errors.mobile}>
                <Input id="i-mobile" inputMode="tel" value={v.mobile} onChange={(e) => set("mobile", e.target.value)} />
              </Field>
              <Field label="Joining date" htmlFor="i-doj" required error={errors.dateOfJoining}>
                <Input id="i-doj" type="date" value={v.dateOfJoining} onChange={(e) => set("dateOfJoining", e.target.value)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Centre" htmlFor="i-centre" required error={errors.centreId}>
                <Select id="i-centre" value={v.centreId} onChange={(e) => setV((x) => ({ ...x, centreId: e.target.value, departmentId: "", designationId: "", reportingManagerId: "" }))}>
                  <option value="">Select…</option>
                  {(centres.data?.items ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Department" htmlFor="i-dept" required error={errors.departmentId}>
                <Select id="i-dept" value={v.departmentId} disabled={!v.centreId} onChange={(e) => setV((x) => ({ ...x, departmentId: e.target.value, designationId: "", reportingManagerId: "" }))}>
                  <option value="">Select…</option>
                  {(departments.data?.items ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Designation" htmlFor="i-post" required error={errors.designationId}>
                <Select id="i-post" value={v.designationId} disabled={!v.departmentId} onChange={(e) => set("designationId", e.target.value)}>
                  <option value="">Select…</option>
                  {(designations.data?.items ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Employment type" htmlFor="i-type">
                <Select id="i-type" value={v.employmentType} onChange={(e) => set("employmentType", e.target.value)}>
                  {EMPLOYMENT_TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reports to" htmlFor="i-boss">
                <Select id="i-boss" value={v.reportingManagerId} disabled={!v.departmentId} onChange={(e) => set("reportingManagerId", e.target.value)}>
                  <option value="">{!v.departmentId ? "Choose a department first" : people.isLoading ? "Loading…" : people.data?.items.length ? "Not decided" : "No employees in this department yet"}</option>
                  {(people.data?.items ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.firstName} {p.lastName} ({p.employeeCode})
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={send.isPending}>
              Send form
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function JoiningListPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [status, setStatus] = useState<JoiningFormStatus | "">("");
  const [search, setSearch] = useState("");
  const [pageNo, setPageNo] = useState(1);
  const [inviting, setInviting] = useState(false);
  const [sent, setSent] = useState<JoiningInviteResultDto | null>(null);
  const params = { status: status || undefined, search: search || undefined, page: pageNo, pageSize: PAGE_SIZE };
  const q = useQuery({ queryKey: ["joining", "list", params], queryFn: () => api.joining.list(params), placeholderData: (p) => p });
  const activate = useMutation({
    mutationFn: () => api.joining.activateDue(),
    onSuccess: (r) => {
      toast.success(r.activated ? `${r.activated} joiner${r.activated === 1 ? "" : "s"} activated, ${r.emailed} sign-in${r.emailed === 1 ? "" : "s"} emailed.` : "Nobody is due to join today.");
      void qc.invalidateQueries({ queryKey: ["joining"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const columns: Column<JoiningFormListItemDto>[] = [
    {
      key: "name",
      header: "New joiner",
      cell: (f) => (
        <div>
          <div className="font-medium">{f.name}</div>
          <div className="text-xs text-subtle">{f.email}</div>
        </div>
      ),
    },
    { key: "role", header: "Joining as", hideOnMobile: true, cell: (f) => [f.designation, f.centre].filter(Boolean).join(" · ") || "—" },
    { key: "doj", header: "Joining on", cell: (f) => longDate(f.dateOfJoining) },
    {
      key: "status",
      header: "Status",
      cell: (f) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={JOINING_STATUS[f.status].tone}>{JOINING_STATUS[f.status].label}</Badge>
          {f.employee && <span className="font-mono text-xs text-subtle">{f.employee.employeeCode}</span>}
        </div>
      ),
    },
    {
      key: "docs",
      header: "Documents",
      hideOnMobile: true,
      cell: (f) => (f.docs.total === 0 ? "None yet" : `${f.docs.approved} approved of ${f.docs.total}${f.docs.rejected ? `, ${f.docs.rejected} rejected` : ""}`),
    },
  ];

  return (
    <>
      <PageHeader
        title="New joiners"
        description="Send a joining form, check the documents when it comes back, then create the employee. Their sign-in is emailed on the joining day."
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" loading={activate.isPending} onClick={() => activate.mutate()}>
              <UserPlus /> Activate today&apos;s joiners
            </Button>
            <Button onClick={() => setInviting(true)}>
              <Plus /> Send joining form
            </Button>
          </div>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <Input
            aria-label="Search new joiners"
            placeholder="Search by name or email"
            className="max-w-64"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPageNo(1);
            }}
          />
          <Select
            aria-label="Status"
            className="max-w-52"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as JoiningFormStatus | "");
              setPageNo(1);
            }}
          >
            <option value="">Every status</option>
            {Object.entries(JOINING_STATUS).map(([k, m]) => (
              <option key={k} value={k}>
                {m.label}
              </option>
            ))}
          </Select>
        </div>
        {q.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={q.data?.items} loading={q.isLoading} page={pageNo} pageSize={PAGE_SIZE} total={q.data?.total} onPageChange={setPageNo} onRowClick={(f) => router.push(`/joining/${f.id}`)} empty={<DefaultEmpty title="No joining forms yet" description="Send a joining form to a new joiner to get started." />} />
        )}
      </Card>
      {inviting && (
        <InviteDialog
          onClose={() => setInviting(false)}
          onSent={(r) => {
            setInviting(false);
            setSent(r);
          }}
        />
      )}
      {sent && <LinkDialog result={sent} onClose={() => setSent(null)} />}
    </>
  );
}
