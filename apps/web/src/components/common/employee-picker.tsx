"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/form-controls";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Search for a current employee and choose one. */
export function EmployeePicker({ value, onChange, label = "Search for a person" }: { value: string; onChange: (id: string, name: string) => void; label?: string }) {
  const [search, setSearch] = useState("");
  const q = useQuery({ queryKey: ["employee-picker", search], queryFn: () => api.employees.list({ search: search || undefined, status: "ACTIVE", pageSize: 8 }), placeholderData: (p) => p });
  return (
    <div>
      <Input aria-label={label} placeholder="Name or employee code" value={search} onChange={(e) => setSearch(e.target.value)} />
      <ul className="mt-2 max-h-44 divide-y divide-border overflow-y-auto rounded-md border border-border" role="listbox" aria-label="People">
        {(q.data?.items ?? []).map((p) => (
          <li key={p.id} role="option" aria-selected={value === p.id}>
            <button type="button" onClick={() => onChange(p.id, `${p.firstName} ${p.lastName}`)} className={cn("flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] hover:bg-surface-muted/60", value === p.id && "bg-primary-soft")}>
              <span className="font-medium">
                {p.firstName} {p.lastName}
              </span>
              <span className="text-xs text-subtle">{[p.employeeCode, p.employment?.designation?.name].filter(Boolean).join(" · ")}</span>
            </button>
          </li>
        ))}
        {q.data && q.data.items.length === 0 && <li className="px-3 py-3 text-[13px] text-muted">Nobody found.</li>}
      </ul>
    </div>
  );
}