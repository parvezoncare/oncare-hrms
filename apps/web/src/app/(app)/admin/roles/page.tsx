"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { RoleDto } from "@peopleos/shared-types";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form-controls";
import { ApiError, api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const MODULE_LABELS: Record<string, string> = {
  organization: "Organization",
  legal_entity: "Legal entities",
  centre: "Centres",
  department: "Departments",
  designation: "Designations",
  employee: "Employees",
  user: "Users",
  role: "Roles",
  audit: "Audit",
  security: "Security",
};

function usePermissionCatalog() {
  return useQuery({ queryKey: ["permissions"], queryFn: () => api.roles.catalog(), staleTime: 5 * 60_000 });
}

export default function RolesPage() {
  const { can } = useAuth();
  const canManage = can("role:manage");
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api.roles.list() });
  const [open, setOpen] = useState<RoleDto | "new" | null>(null);
  const [deleting, setDeleting] = useState<RoleDto | null>(null);

  const remove = useMutation({
    mutationFn: (r: RoleDto) => api.roles.remove(r.id),
    onSuccess: () => {
      toast.success("Role deleted");
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: ["roles"] });
    },
    onError: (e) => {
      setDeleting(null);
      toast.error(errorMessage(e));
    },
  });

  return (
    <>
      <PageHeader
        title="Roles & permissions"
        description="A role is a named set of permissions. Assign roles to users on the Users page, scoped to the organization, a legal entity or one centre."
        actions={
          canManage && (
            <Button onClick={() => setOpen("new")}>
              <Plus /> New role
            </Button>
          )
        }
      />
      {roles.isError ? (
        <ErrorState message={errorMessage(roles.error)} onRetry={() => roles.refetch()} />
      ) : roles.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-36" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {roles.data!.items.map((r) => (
            <Card key={r.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <button onClick={() => setOpen(r)} className="text-left text-sm font-semibold hover:text-primary">
                  {r.name}
                </button>
                {r.isSystem ? (
                  <Badge tone="info">
                    <Lock className="size-3" aria-hidden /> Built-in
                  </Badge>
                ) : (
                  <Badge>Custom</Badge>
                )}
              </div>
              <p className="mt-1.5 line-clamp-2 flex-1 text-[13px] text-muted">{r.description ?? "No description."}</p>
              <div className="mt-4 flex items-center justify-between text-xs text-subtle">
                <span>
                  {r.permissions.length} permission{r.permissions.length === 1 ? "" : "s"} · {r.assignmentCount} assignment{r.assignmentCount === 1 ? "" : "s"}
                </span>
                <span className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setOpen(r)}>
                    {canManage && r.key !== "SUPER_ADMIN" ? "Edit" : "View"}
                  </Button>
                  {canManage && !r.isSystem && (
                    <Button variant="ghost" size="icon" className="size-8" onClick={() => setDeleting(r)} aria-label={`Delete ${r.name}`}>
                      <Trash2 />
                    </Button>
                  )}
                </span>
              </div>
            </Card>
          ))}
        </div>
      )}

      {open && <RoleDialog role={open === "new" ? null : open} canManage={canManage} onClose={() => setOpen(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this role?"
        description={`“${deleting?.name}” will be removed. Roles that are still assigned to users cannot be deleted.`}
        confirmLabel="Delete"
        danger
        loading={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
      />
    </>
  );
}

function RoleDialog({ role, canManage, onClose }: { role: RoleDto | null; canManage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const catalog = usePermissionCatalog();
  const isNew = role === null;
  const locked = !canManage || role?.key === "SUPER_ADMIN";
  const [name, setName] = useState(role?.name ?? "");
  const [key, setKey] = useState("");
  const [description, setDescription] = useState(role?.description ?? "");
  const [selected, setSelected] = useState<Set<string>>(new Set(role?.permissions ?? []));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: async () => {
      if (isNew) return api.roles.create({ key, name, description, permissions: [...selected] });
      return api.roles.setPermissions(role.id, [...selected]);
    },
    onSuccess: () => {
      toast.success(isNew ? "Role created" : "Permissions updated. They apply on each user’s next request.");
      void qc.invalidateQueries({ queryKey: ["roles"] });
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else toast.error(errorMessage(e));
    },
  });

  const groups = new Map<string, { code: string; description: string }[]>();
  for (const p of catalog.data?.items ?? []) groups.set(p.module, [...(groups.get(p.module) ?? []), p]);

  const toggle = (code: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(code)) n.delete(code);
      else n.add(code);
      return n;
    });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>{isNew ? "New role" : role.name}</DialogTitle>
          <DialogDescription>
            {role?.key === "SUPER_ADMIN" ? "Super Admin always holds every permission and cannot be edited." : isNew ? "Choose what this role may do. You can only grant permissions you hold yourself." : role.description}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          {isNew && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" htmlFor="r-name" required error={errors.name}>
                <Input id="r-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Payroll reviewer" />
              </Field>
              <Field label="Key" htmlFor="r-key" required error={errors.key} help="Short unique identifier. Cannot be changed later.">
                <Input id="r-key" value={key} onChange={(e) => setKey(e.target.value)} placeholder="PAYROLL_REVIEWER" />
              </Field>
              <Field label="Description" htmlFor="r-desc" className="sm:col-span-2">
                <Input id="r-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
              </Field>
            </div>
          )}
          {catalog.isLoading ? (
            <Skeleton className="h-48" />
          ) : catalog.isError ? (
            <ErrorState message={errorMessage(catalog.error)} onRetry={() => catalog.refetch()} />
          ) : (
            <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">
              {[...groups.entries()].map(([module, perms]) => (
                <fieldset key={module}>
                  <legend className="mb-2 text-xs font-medium uppercase tracking-wide text-subtle">{MODULE_LABELS[module] ?? module}</legend>
                  <div className="space-y-1.5">
                    {perms.map((p) => (
                      <label key={p.code} className="flex cursor-pointer items-start gap-2.5 rounded-md px-1 py-1 hover:bg-surface-muted/60 has-[:disabled]:cursor-default has-[:disabled]:hover:bg-transparent">
                        <input
                          type="checkbox"
                          className="mt-0.5 size-4 rounded border-border-strong accent-[#7126D9]"
                          checked={role?.key === "SUPER_ADMIN" || selected.has(p.code)}
                          disabled={locked}
                          onChange={() => toggle(p.code)}
                        />
                        <span className="text-[13px]">
                          {p.description}
                          <span className="block font-mono text-[11px] text-subtle">{p.code}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            {locked ? "Close" : "Cancel"}
          </Button>
          {!locked && (
            <Button loading={save.isPending} disabled={isNew && (!name || !key)} onClick={() => save.mutate()}>
              {isNew ? "Create role" : "Save permissions"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
