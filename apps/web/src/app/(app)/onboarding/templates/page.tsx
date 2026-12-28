"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { OnboardingAssignee, OnboardingTemplateDto } from "@peopleos/shared-types";
import { onboardingTemplateInputSchema } from "@peopleos/validation";
import { ErrorState, PageHeader } from "@/components/common/page";
import { ASSIGNEE } from "@/components/onboarding/checklist";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface Row {
  title: string;
  description: string;
  assignee: OnboardingAssignee;
  dueDays: string;
}

function TemplateDialog({ template, onClose }: { template: OnboardingTemplateDto | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [rows, setRows] = useState<Row[]>(template ? template.tasks.map((t) => ({ title: t.title, description: t.description ?? "", assignee: t.assignee, dueDays: String(t.dueDays) })) : [{ title: "", description: "", assignee: "HR", dueDays: "1" }]);
  const [error, setError] = useState<string | null>(null);
  const change = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) =>
    setRows((r) => {
      const next = [...r];
      const [x] = next.splice(i, 1);
      next.splice(i + by, 0, x!);
      return next;
    });
  const save = useMutation({
    mutationFn: () => {
      const body = { name, description, tasks: rows };
      const parsed = onboardingTemplateInputSchema.safeParse(body);
      if (!parsed.success) {
        const i = parsed.error.issues[0]!;
        setError(i.path.length > 1 ? `Task ${Number(i.path[1]) + 1}: ${i.message}` : i.message);
        throw new Error("");
      }
      setError(null);
      return template ? api.onboarding.updateTemplate(template.id, body) : api.onboarding.createTemplate(body);
    },
    onSuccess: () => {
      toast.success("Checklist saved");
      void qc.invalidateQueries({ queryKey: ["onboarding", "templates"] });
      onClose();
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="xl">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{template ? "Edit checklist" : "New checklist"}</DialogTitle>
            <DialogDescription>Each task goes to the person or team who does it. The due date counts from the joining date.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="t-name" required>
                <Input id="t-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="About" htmlFor="t-desc">
                <Input id="t-desc" value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} />
              </Field>
            </div>
            <ol className="space-y-2" aria-label="Tasks">
              {rows.map((r, i) => (
                <li key={i} className="rounded-lg border border-border p-3">
                  <div className="grid gap-2 md:grid-cols-[1fr_11rem_7rem_auto]">
                    <Input aria-label={`Task ${i + 1} title`} placeholder="Task" value={r.title} maxLength={120} onChange={(e) => change(i, { title: e.target.value })} />
                    <Select aria-label={`Task ${i + 1} is for`} value={r.assignee} onChange={(e) => change(i, { assignee: e.target.value as OnboardingAssignee })}>
                      {Object.entries(ASSIGNEE).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </Select>
                    <Input aria-label={`Task ${i + 1} due in days`} inputMode="numeric" placeholder="Due (days)" value={r.dueDays} onChange={(e) => change(i, { dueDays: e.target.value })} />
                    <div className="flex items-center gap-1">
                      <button type="button" aria-label={`Move task ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1.5 text-subtle hover:bg-surface-muted disabled:opacity-30">
                        <ArrowUp className="size-4" aria-hidden />
                      </button>
                      <button type="button" aria-label={`Move task ${i + 1} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)} className="rounded p-1.5 text-subtle hover:bg-surface-muted disabled:opacity-30">
                        <ArrowDown className="size-4" aria-hidden />
                      </button>
                      <button type="button" aria-label={`Remove task ${i + 1}`} onClick={() => setRows((x) => x.filter((_, j) => j !== i))} className="rounded p-1.5 text-subtle hover:bg-surface-muted hover:text-danger">
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    </div>
                  </div>
                  <Input aria-label={`Task ${i + 1} details`} placeholder="Details (optional)" className="mt-2" value={r.description} maxLength={500} onChange={(e) => change(i, { description: e.target.value })} />
                </li>
              ))}
            </ol>
            <Button type="button" variant="secondary" size="sm" disabled={rows.length >= 40} onClick={() => setRows((r) => [...r, { title: "", description: "", assignee: "HR", dueDays: "1" }])}>
              <Plus /> Add a task
            </Button>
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
            <Button type="submit" loading={save.isPending}>
              Save checklist
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function TemplatesPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<OnboardingTemplateDto | "new" | null>(null);
  const q = useQuery({ queryKey: ["onboarding", "templates"], queryFn: () => api.onboarding.templates(), enabled: can("onboarding:manage") });
  const toggle = useMutation({ mutationFn: (t: OnboardingTemplateDto) => api.onboarding.setTemplateActive(t.id, !t.isActive), onSuccess: () => void qc.invalidateQueries({ queryKey: ["onboarding", "templates"] }), onError: (e) => toast.error(errorMessage(e)) });
  if (!can("onboarding:manage")) return <PageHeader title="Checklists" description="You do not have permission to change onboarding checklists." />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader
        title="Onboarding checklists"
        description="Templates for what happens when someone joins. Changing one affects only onboarding started afterwards."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> New checklist
          </Button>
        }
      />
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        q.data.items.map((t) => (
          <Card key={t.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>
                    {t.name} {!t.isActive && <Badge tone="neutral">Off</Badge>}
                  </CardTitle>
                  {t.description && <CardDescription>{t.description}</CardDescription>}
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
                    Edit
                  </Button>
                  <Button variant="secondary" size="sm" aria-label={`${t.isActive ? "Turn off" : "Turn on"} ${t.name}`} onClick={() => toggle.mutate(t)}>
                    {t.isActive ? "Turn off" : "Turn on"}
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <ol className="space-y-1.5 text-[13px]">
                {t.tasks.map((x) => (
                  <li key={x.key} className="flex flex-wrap items-baseline justify-between gap-2">
                    <span>{x.title}</span>
                    <span className="text-xs text-subtle">
                      {ASSIGNEE[x.assignee]} · {x.dueDays === 0 ? "on the joining day" : x.dueDays > 0 ? `${x.dueDays} day${x.dueDays === 1 ? "" : "s"} after` : `${-x.dueDays} day${x.dueDays === -1 ? "" : "s"} before`}
                    </span>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        ))
      )}
      {editing && <TemplateDialog template={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
