"use client";

import { useQuery } from "@tanstack/react-query";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import type { CustomFieldDto } from "@peopleos/shared-types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { api } from "@/lib/api";

/** The organization's active custom fields, in the order HR set (grouped by section). */
export function useCustomFields() {
  return useQuery({ queryKey: ["custom-fields", "active"], queryFn: async () => (await api.customFields.list({ pageSize: 100, isActive: "true" })).items, staleTime: 60_000 });
}

const bySection = (fields: CustomFieldDto[]) => {
  const groups = new Map<string, CustomFieldDto[]>();
  for (const f of fields) groups.set(f.section, [...(groups.get(f.section) ?? []), f]);
  return [...groups.entries()];
};

/** Inputs for the custom fields on the Add and Edit employee forms. Values are stored under `customFields.<key>`. */
export function CustomFieldInputs({ form, canSensitive }: { form: UseFormReturn<FieldValues>; canSensitive: boolean }) {
  const fields = useCustomFields();
  const visible = (fields.data ?? []).filter((f) => !f.sensitive || canSensitive);
  if (visible.length === 0) return null;
  const { register, formState } = form;
  const err = (key: string) => (formState.errors.customFields as Record<string, { message?: string }> | undefined)?.[key]?.message;

  return (
    <>
      {bySection(visible).map(([section, list]) => (
        <Card key={section}>
          <CardHeader>
            <div>
              <CardTitle>{section}</CardTitle>
              <CardDescription>Set up by HR under Custom fields.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {list.map((f) => {
              const id = `cf-${f.key}`;
              const name = `customFields.${f.key}`;
              return (
                <Field key={f.key} label={f.label} htmlFor={id} required={f.required} error={err(f.key)} help={f.helpText ?? undefined}>
                  {f.type === "SELECT" ? (
                    <Select id={id} {...register(name)}>
                      <option value="">Not specified</option>
                      {f.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </Select>
                  ) : f.type === "CHECKBOX" ? (
                    <label className="flex h-9 items-center gap-2 text-[13px]">
                      <input id={id} type="checkbox" {...register(name)} /> Yes
                    </label>
                  ) : (
                    <Input id={id} type={f.type === "NUMBER" ? "number" : f.type === "DATE" ? "date" : "text"} step={f.type === "NUMBER" ? "any" : undefined} autoComplete="off" {...register(name)} />
                  )}
                </Field>
              );
            })}
          </CardContent>
        </Card>
      ))}
    </>
  );
}

/** Starting values for the custom-field inputs when editing an employee. */
export function customFieldDefaults(values: Record<string, string | number | boolean | null> | undefined): Record<string, string | boolean> {
  return Object.fromEntries(Object.entries(values ?? {}).map(([k, v]) => [k, typeof v === "boolean" ? v : v === null ? "" : String(v)]));
}

const show = (f: CustomFieldDto, v: string | number | boolean | null | undefined) => (v === undefined || v === null || v === "" ? "—" : f.type === "CHECKBOX" ? (v ? "Yes" : "No") : String(v));

/** Read-only custom field values on the employee profile. */
export function CustomFieldValues({ values }: { values: Record<string, string | number | boolean | null> }) {
  const fields = useCustomFields();
  const list = (fields.data ?? []).filter((f) => f.key in values);
  if (list.length === 0) return null;
  return (
    <>
      {bySection(list).map(([section, group]) => (
        <Card key={section} className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{section}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-8 sm:grid-cols-3">
              {group.map((f) => (
                <div key={f.key} className="py-1.5">
                  <dt className="text-xs text-subtle">{f.label}</dt>
                  <dd className="text-[13px]">{show(f, values[f.key])}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      ))}
    </>
  );
}
