"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, GitBranch } from "lucide-react";
import { toast } from "sonner";
import type { DepartmentDto } from "@peopleos/shared-types";
import { departmentInputSchema } from "@peopleos/validation";
import { ResourcePage, type ResourceConfig } from "@/components/common/resource-page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";

export default function DepartmentsPage() {
  const [centreId, setCentreId] = useState("");
  const [copying, setCopying] = useState(false);
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }) });
  const centreOptions = useMemo(() => (centres.data?.items ?? []).map((c) => ({ value: c.id, label: c.name })), [centres.data]);

  const config: ResourceConfig<DepartmentDto> = {
    queryKey: "departments",
    singular: "Department",
    plural: "Departments",
    title: "Departments",
    description: "Each centre has its own departments: the head office and every hospital. A department can sit under a parent in the same centre.",
    icon: GitBranch,
    managePermission: "department:manage",
    deactivateWarning: "Sub-departments must be inactive first and no employees may be assigned to it.",
    invalidates: ["designations"],
    extraQuery: { centreId: centreId || undefined },
    extraFilters: (
      <Select value={centreId} onChange={(e) => setCentreId(e.target.value)} className="sm:w-56" aria-label="Filter by centre">
        <option value="">All centres</option>
        {centreOptions.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    ),
    headerActions: (
      <Button variant="secondary" onClick={() => setCopying(true)}>
        <Copy /> Copy from a centre
      </Button>
    ),
    columns: [
      {
        key: "name",
        header: "Department",
        cell: (r) => (
          <div>
            <div className="font-medium">{r.name}</div>
            <div className="text-xs text-subtle">{r.code}</div>
          </div>
        ),
      },
      { key: "centre", header: "Centre", cell: (r) => r.centre?.name ?? "—" },
      { key: "parent", header: "Parent", hideOnMobile: true, cell: (r) => r.parent?.name ?? "—" },
    ],
    fields: [
      { name: "centreId", label: "Centre", type: "select", required: true, createOnly: true, options: centreOptions, wide: true, resetOnChange: ["parentId"], help: "Fixed after creation." },
      { name: "code", label: "Code", required: true, createOnly: true, placeholder: "HR", help: "Unique within the centre. Cannot be changed later." },
      { name: "name", label: "Name", required: true, placeholder: "Human Resources" },
      {
        name: "parentId",
        label: "Parent department",
        type: "select",
        wide: true,
        emptyOptionsText: "Choose a centre first",
        optionsQuery: (v) => ({
          key: ["departments", "parents", v.centreId],
          enabled: !!v.centreId,
          fetch: async () => (await api.departments.list({ centreId: v.centreId, pageSize: 100, isActive: "true" })).items.map((d) => ({ value: d.id, label: `${d.name} (${d.code})` })),
        }),
      },
    ],
    createSchema: departmentInputSchema,
    updateSchema: departmentInputSchema.omit({ code: true, centreId: true }),
    defaults: { centreId: centreId || "", code: "", name: "", parentId: null },
    toForm: (r) => ({ centreId: r.centreId, code: r.code, name: r.name, parentId: r.parentId ?? "" }),
    list: (q) => api.departments.list(q),
    create: (b) => api.departments.create(b),
    update: (id, b) => api.departments.update(id, b),
    setActive: (id, a) => api.departments.setActive(id, a),
  };

  return (
    <>
      <ResourcePage config={config} />
      {copying && <CopyDialog centres={centreOptions} defaultTarget={centreId} onClose={() => setCopying(false)} />}
    </>
  );
}

function CopyDialog({ centres, defaultTarget, onClose }: { centres: { value: string; label: string }[]; defaultTarget: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [target, setTarget] = useState(defaultTarget);
  const [source, setSource] = useState("");
  const [includePosts, setIncludePosts] = useState(true);

  const copy = useMutation({
    mutationFn: () => api.centres.copyDepartments(target, { sourceCentreId: source, includeDesignations: includePosts }),
    onSuccess: (r) => {
      toast.success(
        r.departmentsCreated === 0 && r.designationsCreated === 0
          ? "Nothing to copy: every department already exists in the target centre."
          : `Copied ${r.departmentsCreated} department${r.departmentsCreated === 1 ? "" : "s"}${includePosts ? ` and ${r.designationsCreated} post${r.designationsCreated === 1 ? "" : "s"}` : ""}${r.skipped ? `. ${r.skipped} already existed.` : "."}`,
      );
      void qc.invalidateQueries({ queryKey: ["departments"] });
      void qc.invalidateQueries({ queryKey: ["designations"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Copy departments from a centre</DialogTitle>
          <DialogDescription>Departments that already exist in the target centre (same code) are left as they are, so it is safe to run again.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <Field label="Copy from" htmlFor="copy-source" required>
            <Select id="copy-source" value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">Choose source centre…</option>
              {centres.filter((c) => c.value !== target).map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Copy into" htmlFor="copy-target" required>
            <Select id="copy-target" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Choose target centre…</option>
              {centres.filter((c) => c.value !== source).map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
            <input type="checkbox" className="size-4 rounded border-border-strong accent-[#7126D9]" checked={includePosts} onChange={(e) => setIncludePosts(e.target.checked)} />
            Also copy each department’s posts
          </label>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={copy.isPending}>
            Cancel
          </Button>
          <Button loading={copy.isPending} disabled={!source || !target} onClick={() => copy.mutate()}>
            Copy
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
