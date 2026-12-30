"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Pencil, Plus, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import type { MyPolicyDto } from "@peopleos/shared-types";
import { policyInputSchema } from "@peopleos/validation";
import { longDate } from "@/components/attendance/format";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const YES_NO = [
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
];

function meta(p: MyPolicyDto): string {
  return [p.category, p.version ? `Version ${p.version}` : null, p.effectiveDate ? `Effective ${longDate(p.effectiveDate)}` : null].filter(Boolean).join(" · ");
}

function EditDialog({ policy, onClose }: { policy: MyPolicyDto | "new"; onClose: () => void }) {
  const qc = useQueryClient();
  const existing = policy === "new" ? null : policy;
  const [form, setForm] = useState({
    title: existing?.title ?? "",
    category: existing?.category ?? "",
    version: existing?.version ?? "",
    effectiveDate: existing?.effectiveDate ?? "",
    mandatory: String(existing?.mandatory ?? true),
    published: String(existing?.published ?? false),
    summary: existing?.summary ?? "",
    content: existing?.content ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = useMutation({
    mutationFn: () => {
      const parsed = policyInputSchema.safeParse(form);
      if (!parsed.success) {
        const found: Record<string, string> = {};
        for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
        setErrors(found);
        throw new Error("");
      }
      setErrors({});
      return existing ? api.policies.update(existing.id, form) : api.policies.create(form);
    },
    onSuccess: () => {
      toast.success(existing ? "Policy updated" : "Policy created");
      void qc.invalidateQueries({ queryKey: ["policies"] });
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
            <DialogTitle>{existing ? "Edit policy" : "New policy"}</DialogTitle>
            <DialogDescription>A new version resets everyone's acceptance, so they must read and accept it again.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Title" htmlFor="p-title" required error={errors.title}>
              <Input id="p-title" value={form.title} onChange={(e) => set("title", e.target.value)} />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Category" htmlFor="p-category" help="Optional, for example “HR & Code of Conduct”.">
                <Input id="p-category" value={form.category} onChange={(e) => set("category", e.target.value)} />
              </Field>
              <Field label="Version" htmlFor="p-version" help="Optional. Changing it asks for a fresh acceptance.">
                <Input id="p-version" value={form.version} onChange={(e) => set("version", e.target.value)} />
              </Field>
              <Field label="Effective from" htmlFor="p-date">
                <Input id="p-date" type="date" value={form.effectiveDate} onChange={(e) => set("effectiveDate", e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mandatory" htmlFor="p-mandatory" help="Employees must read and accept it.">
                <Select id="p-mandatory" value={form.mandatory} onChange={(e) => set("mandatory", e.target.value)}>
                  {YES_NO.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Published" htmlFor="p-published" help="Unpublished policies are visible only to HR.">
                <Select id="p-published" value={form.published} onChange={(e) => set("published", e.target.value)}>
                  {YES_NO.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Summary" htmlFor="p-summary" help="One line, shown on the policy card.">
              <Input id="p-summary" value={form.summary} maxLength={300} onChange={(e) => set("summary", e.target.value)} />
            </Field>
            <Field label="Content" htmlFor="p-content" required error={errors.content} help="Employees read this in the policy reader. Plain text; blank lines separate paragraphs.">
              <Textarea id="p-content" rows={6} value={form.content} onChange={(e) => set("content", e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {existing ? "Save changes" : "Create policy"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReaderDialog({ policy, canManage, onClose }: { policy: MyPolicyDto; canManage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const accept = useMutation({
    mutationFn: () => api.policies.accept(policy.id),
    onSuccess: () => {
      toast.success("Policy accepted");
      void qc.invalidateQueries({ queryKey: ["policies"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{policy.title}</DialogTitle>
          <DialogDescription>{meta(policy) || "Company policy"}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-foreground">{policy.content}</p>
        </DialogBody>
        <DialogFooter>
          {policy.published && !canManage ? (
            policy.accepted ? (
              <Badge tone="success">{`Accepted on ${longDate(policy.acceptedOn!.slice(0, 10))}`}</Badge>
            ) : policy.mandatory ? (
              <Button loading={accept.isPending} onClick={() => accept.mutate()}>
                I have read and understood this. Accept.
              </Button>
            ) : (
              <Badge tone="info">For your information</Badge>
            )
          ) : (
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StatusDialog({ policy, onClose }: { policy: MyPolicyDto; onClose: () => void }) {
  const status = useQuery({ queryKey: ["policies", "status", policy.id], queryFn: () => api.policies.status(policy.id) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{`Who has accepted “${policy.title}”`}</DialogTitle>
          <DialogDescription>{policy.version ? `Version ${policy.version}` : "Current version"}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {status.isError ? (
            <ErrorState message={errorMessage(status.error)} onRetry={() => void status.refetch()} />
          ) : !status.data ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <div className="space-y-3">
              <p className="text-[13px] font-medium">{`${status.data.accepted} of ${status.data.total} active employees have accepted.`}</p>
              {status.data.pending.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-subtle">Still pending</p>
                  <ul className="max-h-64 space-y-1 overflow-y-auto text-[13px]">
                    {status.data.pending.map((e) => (
                      <li key={e.id} className="text-muted">
                        {e.employeeCode} {e.name}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function PoliciesPage() {
  const { can } = useAuth();
  const canManage = can("policy:manage");
  const qc = useQueryClient();
  const [reading, setReading] = useState<MyPolicyDto | null>(null);
  const [editing, setEditing] = useState<MyPolicyDto | "new" | null>(null);
  const [status, setStatus] = useState<MyPolicyDto | null>(null);
  const [deleting, setDeleting] = useState<MyPolicyDto | null>(null);

  const list = useQuery({ queryKey: ["policies"], queryFn: () => api.policies.list() });
  const remove = useMutation({
    mutationFn: (p: MyPolicyDto) => api.policies.remove(p.id),
    onSuccess: () => {
      toast.success("Policy deleted");
      void qc.invalidateQueries({ queryKey: ["policies"] });
      setDeleting(null);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const items = list.data?.items ?? [];
  const pendingMandatory = items.filter((p) => p.published && p.mandatory && !p.accepted).length;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Policies"
        description="Read each policy carefully. Mandatory policies must be accepted by every employee."
        actions={
          canManage && (
            <Button onClick={() => setEditing("new")}>
              <Plus /> New policy
            </Button>
          )
        }
      />
      {!canManage && pendingMandatory > 0 && (
        <div role="status" className="mb-4 rounded-lg border border-warning/30 bg-warning-soft p-3 text-[13px] font-medium text-warning">
          {`You have ${pendingMandatory} mandatory polic${pendingMandatory > 1 ? "ies" : "y"} to read and accept.`}
        </div>
      )}
      {list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={BookOpen} title="No policies yet" description={canManage ? "Add your first company policy." : "HR has not published any policies yet."} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((p) => (
            <Card key={p.id} className="flex flex-col gap-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <button type="button" className="text-left text-[14px] font-semibold hover:text-primary" onClick={() => setReading(p)}>
                  {p.title}
                </button>
                {!p.published ? <Badge tone="warning">Draft</Badge> : p.accepted ? <Badge tone="success">Accepted</Badge> : p.mandatory ? <Badge tone="danger">Pending</Badge> : <Badge tone="info">Info</Badge>}
              </div>
              {meta(p) && <p className="text-xs text-subtle">{meta(p)}</p>}
              {p.summary && <p className="text-[13px] text-muted">{p.summary}</p>}
              <div className="mt-auto flex items-center gap-2 pt-1">
                <Button size="sm" variant="secondary" onClick={() => setReading(p)}>
                  Read
                </Button>
                {canManage && (
                  <>
                    <Button size="sm" variant="ghost" aria-label={`Edit ${p.title}`} onClick={() => setEditing(p)}>
                      <Pencil />
                    </Button>
                    {p.mandatory && (
                      <Button size="sm" variant="ghost" aria-label={`Acceptance status for ${p.title}`} onClick={() => setStatus(p)}>
                        <Users />
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" aria-label={`Delete ${p.title}`} onClick={() => setDeleting(p)}>
                      <Trash2 />
                    </Button>
                  </>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      {reading && <ReaderDialog policy={reading} canManage={canManage} onClose={() => setReading(null)} />}
      {editing && <EditDialog policy={editing} onClose={() => setEditing(null)} />}
      {status && <StatusDialog policy={status} onClose={() => setStatus(null)} />}
      {deleting && (
        <ConfirmDialog
          open
          title={`Delete “${deleting.title}”?`}
          description="Everyone's acceptance of it is removed too."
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
