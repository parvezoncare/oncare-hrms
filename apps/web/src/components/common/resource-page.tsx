"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, type FieldValues, type Resolver, type UseFormRegisterReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { MoreHorizontal, Pencil, Plus, Power, PowerOff, Search, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import type { Paginated, PermissionCode } from "@peopleos/shared-types";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ApiError, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useDebounced } from "@/lib/hooks";
import { ConfirmDialog } from "./confirm-dialog";
import { DataTable, DefaultEmpty, type Column } from "./data-table";
import { ErrorState, PageHeader } from "./page";

export interface FieldDef {
  name: string;
  label: string;
  type?: "text" | "number" | "select";
  options?: { value: string; label: string }[];
  /** Options that depend on other fields in the form (for example departments of the chosen centre). */
  optionsQuery?: (values: FieldValues) => { key: unknown[]; fetch: () => Promise<{ value: string; label: string }[]>; enabled: boolean };
  /** Fields to clear when this one changes (a changed centre invalidates the chosen department). */
  resetOnChange?: string[];
  /** Shown in the disabled select while the fields it depends on are empty. */
  emptyOptionsText?: string;
  required?: boolean;
  help?: string;
  placeholder?: string;
  /** Immutable after creation (for example codes). */
  createOnly?: boolean;
  wide?: boolean;
}

export interface ResourceConfig<T extends { id: string; isActive: boolean }> {
  queryKey: string;
  singular: string;
  plural: string;
  title: string;
  description: string;
  icon: LucideIcon;
  columns: Column<T>[];
  fields: FieldDef[];
  createSchema: z.ZodType;
  updateSchema: z.ZodType;
  defaults: Record<string, unknown>;
  toForm: (row: T) => Record<string, unknown>;
  list: (q: Record<string, string | number | undefined>) => Promise<Paginated<T>>;
  create: (body: unknown) => Promise<T>;
  update: (id: string, body: unknown) => Promise<T>;
  setActive: (id: string, isActive: boolean) => Promise<T>;
  managePermission: PermissionCode;
  /** Extra filters rendered next to search (for example a legal-entity picker). */
  extraFilters?: ReactNode;
  /** Extra buttons next to "Add" in the page header. */
  headerActions?: ReactNode;
  extraQuery?: Record<string, string | undefined>;
  /** Changing which other cached lists need a refresh after a mutation. */
  invalidates?: string[];
  deactivateWarning?: string;
}

const PAGE_SIZE = 20;

export function ResourcePage<T extends { id: string; isActive: boolean }>({ config }: { config: ResourceConfig<T> }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const canManage = can(config.managePermission);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"" | "true" | "false">("");
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search);
  const [editing, setEditing] = useState<T | "new" | null>(null);
  const [toggling, setToggling] = useState<T | null>(null);

  const params = { page, pageSize: PAGE_SIZE, search: debounced || undefined, isActive: status || undefined, ...config.extraQuery };
  const query = useQuery({ queryKey: [config.queryKey, params], queryFn: () => config.list(params), placeholderData: (prev) => prev });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: [config.queryKey] });
    void qc.invalidateQueries({ queryKey: ["setup-summary"] });
    for (const k of config.invalidates ?? []) void qc.invalidateQueries({ queryKey: [k] });
  };

  const toggle = useMutation({
    mutationFn: (row: T) => config.setActive(row.id, !row.isActive),
    onSuccess: (_d, row) => {
      toast.success(`${config.singular} ${row.isActive ? "deactivated" : "reactivated"}`);
      setToggling(null);
      invalidate();
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setToggling(null);
    },
  });

  const filtered = Boolean(debounced || status);
  const columns: Column<T>[] = [
    ...config.columns,
    {
      key: "status",
      header: "Status",
      cell: (r) => <Badge tone={r.isActive ? "success" : "neutral"}>{r.isActive ? "Active" : "Inactive"}</Badge>,
    },
    ...(canManage
      ? [
          {
            key: "actions",
            header: "",
            className: "w-12 text-right",
            cell: (r: T) => (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${config.singular}`} onClick={(e) => e.stopPropagation()}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                {/* React events bubble through portals; without this a menu click would also trigger the row's onClick. */}
                <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
                  <DropdownMenuItem onSelect={() => setEditing(r)}>
                    <Pencil /> Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem danger={r.isActive} onSelect={() => setToggling(r)}>
                    {r.isActive ? <PowerOff /> : <Power />} {r.isActive ? "Deactivate" : "Reactivate"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ),
          } satisfies Column<T>,
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={config.title}
        description={config.description}
        actions={
          canManage && (
            <>
              {config.headerActions}
              <Button onClick={() => setEditing("new")}>
                <Plus /> Add {config.singular.toLowerCase()}
              </Button>
            </>
          )
        }
      />
      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={`Search ${config.plural.toLowerCase()}…`}
              className="pl-9"
              aria-label={`Search ${config.plural.toLowerCase()}`}
            />
          </div>
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as "" | "true" | "false");
              setPage(1);
            }}
            className="sm:w-40"
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </Select>
          {config.extraFilters}
        </div>
        {query.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={query.data?.items}
            loading={query.isLoading}
            page={page}
            pageSize={PAGE_SIZE}
            total={query.data?.total}
            onPageChange={setPage}
            onRowClick={canManage ? (r) => setEditing(r) : undefined}
            empty={
              filtered ? (
                <DefaultEmpty title={`No ${config.plural.toLowerCase()} match your filters`} description="Try a different search or clear the filters." />
              ) : (
                <DefaultEmpty
                  title={`No ${config.plural.toLowerCase()} yet`}
                  description={canManage ? `Add your first ${config.singular.toLowerCase()} to get started.` : `Nothing has been set up yet.`}
                  action={
                    canManage && (
                      <Button onClick={() => setEditing("new")}>
                        <Plus /> Add {config.singular.toLowerCase()}
                      </Button>
                    )
                  }
                />
              )
            }
          />
        )}
      </Card>

      {editing && (
        <ResourceFormDialog
          config={config}
          row={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            invalidate();
          }}
        />
      )}

      <ConfirmDialog
        open={!!toggling}
        onOpenChange={(o) => !o && setToggling(null)}
        title={toggling?.isActive ? `Deactivate this ${config.singular.toLowerCase()}?` : `Reactivate this ${config.singular.toLowerCase()}?`}
        description={
          toggling?.isActive
            ? (config.deactivateWarning ?? `It will no longer be available for new assignments. Existing records keep their history.`)
            : `It will become available for use again.`
        }
        confirmLabel={toggling?.isActive ? "Deactivate" : "Reactivate"}
        danger={toggling?.isActive}
        loading={toggle.isPending}
        onConfirm={() => toggling && toggle.mutate(toggling)}
      />
    </>
  );
}

function ResourceFormDialog<T extends { id: string; isActive: boolean }>({
  config,
  row,
  onClose,
  onSaved,
}: {
  config: ResourceConfig<T>;
  row: T | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = row === null;
  const schema = isNew ? config.createSchema : config.updateSchema;
  const form = useForm<FieldValues>({
    resolver: zodResolver(schema as never) as Resolver<FieldValues>,
    defaultValues: row ? config.toForm(row) : config.defaults,
  });
  const { register, handleSubmit, setError, setValue, watch, formState } = form;
  const values = watch();

  const save = useMutation({
    mutationFn: (values: FieldValues) => (isNew ? config.create(values) : config.update(row.id, values)),
    onSuccess: () => {
      toast.success(`${config.singular} ${isNew ? "created" : "saved"}`);
      onSaved();
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const fields = e.fieldErrors;
        for (const [name, message] of Object.entries(fields)) setError(name, { message });
        if (e.code === "ALREADY_EXISTS") setError("code", { message: "This code is already in use" });
        if (Object.keys(fields).length || e.code === "ALREADY_EXISTS") return;
      }
      toast.error(errorMessage(e));
    },
  });

  const visibleFields = config.fields.filter((f) => isNew || !f.createOnly);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <form onSubmit={handleSubmit((v) => save.mutate(v))} noValidate className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>{isNew ? `Add ${config.singular.toLowerCase()}` : `Edit ${config.singular.toLowerCase()}`}</DialogTitle>
            <DialogDescription>{isNew ? `Create a new ${config.singular.toLowerCase()}.` : `Update details. Codes cannot be changed after creation.`}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <div className="grid gap-4 sm:grid-cols-2">
              {visibleFields.map((f) => {
                const id = `f-${f.name}`;
                const error = formState.errors[f.name]?.message as string | undefined;
                const common = { id, "aria-invalid": !!error, "aria-describedby": error ? `${id}-error` : f.help ? `${id}-help` : undefined } as const;
                const onChange = f.resetOnChange?.length ? () => f.resetOnChange!.forEach((n) => setValue(n, "", { shouldValidate: false })) : undefined;
                return (
                  <Field key={f.name} label={f.label} htmlFor={id} error={error} help={f.help} required={f.required} className={f.wide ? "sm:col-span-2" : undefined}>
                    {f.type === "select" ? (
                      <SelectControl field={f} values={values} common={common} reg={register(f.name, { setValueAs: (v) => (v === "" ? null : v), onChange })} />
                    ) : f.type === "number" ? (
                      <Input type="number" inputMode="numeric" placeholder={f.placeholder} {...common} {...register(f.name, { valueAsNumber: true })} />
                    ) : (
                      <Input placeholder={f.placeholder} autoComplete="off" {...common} {...register(f.name)} />
                    )}
                  </Field>
                );
              })}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {isNew ? "Create" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Select whose options are static, or fetched from the other values currently in the form. */
function SelectControl({
  field,
  values,
  common,
  reg,
}: {
  field: FieldDef;
  values: FieldValues;
  common: Record<string, unknown>;
  reg: UseFormRegisterReturn;
}) {
  const dynamic = field.optionsQuery?.(values);
  const q = useQuery({
    queryKey: dynamic?.key ?? ["static-options", field.name],
    queryFn: () => dynamic!.fetch(),
    enabled: !!dynamic && dynamic.enabled,
    staleTime: 15_000,
  });
  const options = dynamic ? (q.data ?? []) : (field.options ?? []);
  const waiting = !!dynamic && !dynamic.enabled;
  return (
    <Select {...common} {...reg} disabled={waiting}>
      {!field.required && <option value="">None</option>}
      {field.required && (
        <option value="" disabled>
          {waiting ? (field.emptyOptionsText ?? "Choose the field above first") : q.isLoading ? "Loading…" : "Select…"}
        </option>
      )}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  );
}