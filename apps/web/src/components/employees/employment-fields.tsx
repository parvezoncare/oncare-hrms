"use client";

import { useQuery } from "@tanstack/react-query";
import { Controller, type FieldValues, type UseFormReturn } from "react-hook-form";
import { Field, Select } from "@/components/ui/form-controls";
import { api } from "@/lib/api";
import { EmployeePicker, type PickedEmployee } from "./employee-picker";
import { EMPLOYMENT_TYPE_OPTIONS } from "./options";

/**
 * Centre, department, post, employment type and reporting manager, wired so each choice narrows
 * the next one (a centre's departments, a department's designations). Used when hiring and when
 * transferring. `managerLabel` is the display text of an already-chosen manager.
 */
export function EmploymentFields({
  form,
  employeeId,
  managerLabel,
}: {
  form: UseFormReturn<FieldValues>;
  employeeId?: string;
  managerLabel?: string | null;
}) {
  const { register, setValue, watch, control, formState } = form;
  const centreId = watch("centreId") as string | undefined;
  const departmentId = watch("departmentId") as string | undefined;
  const err = (k: string) => formState.errors[k]?.message as string | undefined;

  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }) });
  const departments = useQuery({
    queryKey: ["departments", "by-centre", centreId],
    queryFn: () => api.departments.list({ centreId, pageSize: 100, isActive: "true" }),
    enabled: !!centreId,
  });
  const posts = useQuery({
    queryKey: ["designations", "by-department", departmentId],
    queryFn: () => api.designations.list({ departmentId, pageSize: 100, isActive: "true" }),
    enabled: !!departmentId,
  });

  const select = (name: string, label: string, options: { value: string; label: string }[], opts: { disabled?: boolean; placeholder: string; onChange?: () => void }) => (
    <Field label={label} htmlFor={name} error={err(name)} required>
      <Select id={name} aria-invalid={!!err(name)} disabled={opts.disabled} {...register(name, { onChange: opts.onChange })}>
        <option value="">{opts.placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </Field>
  );

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {select("centreId", "Centre", (centres.data?.items ?? []).map((c) => ({ value: c.id, label: c.name })), {
        placeholder: centres.isLoading ? "Loading…" : "Select centre…",
        onChange: () => {
          setValue("departmentId", "");
          setValue("designationId", "");
        },
      })}
      {select("departmentId", "Department", (departments.data?.items ?? []).map((d) => ({ value: d.id, label: d.name })), {
        disabled: !centreId,
        placeholder: !centreId ? "Choose a centre first" : departments.isLoading ? "Loading…" : (departments.data?.items.length ? "Select department…" : "No departments in this centre yet"),
        onChange: () => setValue("designationId", ""),
      })}
      {select("designationId", "Designation", (posts.data?.items ?? []).map((p) => ({ value: p.id, label: p.name })), {
        disabled: !departmentId,
        placeholder: !departmentId ? "Choose a department first" : posts.isLoading ? "Loading…" : (posts.data?.items.length ? "Select designation…" : "No posts in this department yet"),
      })}
      {select("employmentType", "Employment type", EMPLOYMENT_TYPE_OPTIONS, { placeholder: "Select type…" })}
      <Field label="Reporting manager" htmlFor="reportingManagerId" error={err("reportingManagerId")} help="Optional. Leave empty for someone who reports to no one." className="sm:col-span-2">
        <Controller
          control={control}
          name="reportingManagerId"
          render={({ field }) => (
            <EmployeePicker
              id="reportingManagerId"
              excludeId={employeeId}
              invalid={!!err("reportingManagerId")}
              value={field.value ? ({ id: field.value as string, label: pickedLabels.get(field.value as string) ?? managerLabel ?? "Selected manager" } satisfies PickedEmployee) : null}
              onChange={(v) => {
                if (v) pickedLabels.set(v.id, v.label);
                field.onChange(v?.id ?? null);
              }}
            />
          )}
        />
      </Field>
    </div>
  );
}

/** Remembers the display text of managers picked in this session. */
const pickedLabels = new Map<string, string>();
