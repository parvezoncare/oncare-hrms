"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/form-controls";
import { api } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";
import { fullName } from "./options";

export interface PickedEmployee {
  id: string;
  label: string;
}

/**
 * Type-ahead picker for choosing another employee (for example a reporting manager). Results
 * come from the employee list API, so people outside the signed-in user's scope never appear.
 */
export function EmployeePicker({
  value,
  onChange,
  excludeId,
  id,
  invalid,
}: {
  value: PickedEmployee | null;
  onChange: (v: PickedEmployee | null) => void;
  excludeId?: string;
  id?: string;
  invalid?: boolean;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const debounced = useDebounced(text.trim(), 250);
  const enabled = debounced.length >= 2;
  const results = useQuery({
    queryKey: ["employees", "picker", debounced],
    queryFn: () => api.employees.list({ search: debounced, status: "ACTIVE", pageSize: 8 }),
    enabled,
  });
  const items = (results.data?.items ?? []).filter((e) => e.id !== excludeId);

  if (value) {
    return (
      <div className="flex h-9 items-center justify-between rounded-md border border-border-strong bg-surface px-3 text-[13px] shadow-card">
        <span className="truncate">{value.label}</span>
        <button type="button" onClick={() => onChange(null)} className="ml-2 rounded p-1 text-subtle hover:bg-surface-muted hover:text-foreground" aria-label="Clear reporting manager">
          <X className="size-3.5" />
        </button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
      <Input
        id={id}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Search by name or employee code…"
        className="pl-9"
        autoComplete="off"
        aria-invalid={invalid}
        role="combobox"
        aria-expanded={open && enabled}
        aria-controls={id ? `${id}-list` : undefined}
      />
      {open && enabled && (
        <ul id={id ? `${id}-list` : undefined} role="listbox" className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-border bg-surface p-1 shadow-pop">
          {results.isLoading ? (
            <li className="px-3 py-2 text-[13px] text-muted">Searching…</li>
          ) : items.length === 0 ? (
            <li className="px-3 py-2 text-[13px] text-muted">No matching employees.</li>
          ) : (
            items.map((e) => (
              <li key={e.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  className="flex w-full flex-col rounded-md px-3 py-2 text-left text-[13px] hover:bg-primary-soft"
                  onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => {
                    onChange({ id: e.id, label: `${fullName(e)} (${e.employeeCode})` });
                    setText("");
                    setOpen(false);
                  }}
                >
                  <span className="font-medium">
                    {fullName(e)} <span className="font-normal text-subtle">{e.employeeCode}</span>
                  </span>
                  <span className="text-xs text-subtle">
                    {e.employment ? `${e.employment.designation.name} · ${e.employment.department.name} · ${e.employment.centre.name}` : "No current employment"}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
