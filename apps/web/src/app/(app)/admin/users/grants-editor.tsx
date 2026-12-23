"use client";

import { Plus, Trash2 } from "lucide-react";
import type { RoleDto, ScopeType } from "@peopleos/shared-types";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";

export interface GrantRow {
  roleId: string;
  scopeType: ScopeType;
  centreId: string | null;
  legalEntityId: string | null;
}

export const SCOPE_LABELS: Record<ScopeType, string> = {
  ORGANIZATION: "Entire organization",
  LEGAL_ENTITY: "One legal entity",
  CENTRE: "One centre",
  TEAM: "Own reporting team",
  SELF: "Own records only",
};

export const SCOPE_DEFAULT_FOR_ROLE: Record<string, ScopeType> = {
  SUPER_ADMIN: "ORGANIZATION",
  HR_ADMIN: "ORGANIZATION",
  HR_EXECUTIVE: "CENTRE",
  FINANCE_ADMIN: "ORGANIZATION",
  CENTRE_MANAGER: "CENTRE",
  REPORTING_MANAGER: "TEAM",
  EMPLOYEE: "SELF",
  RECRUITER: "ORGANIZATION",
  AUDITOR: "ORGANIZATION",
};

export function GrantsEditor({
  rows,
  onChange,
  roles,
  centres,
  legalEntities,
}: {
  rows: GrantRow[];
  onChange: (rows: GrantRow[]) => void;
  roles: RoleDto[];
  centres: { id: string; name: string }[];
  legalEntities: { id: string; name: string }[];
}) {
  const update = (i: number, patch: Partial<GrantRow>) => onChange(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const add = () => onChange([...rows, { roleId: roles[0]?.id ?? "", scopeType: "ORGANIZATION", centreId: null, legalEntityId: null }]);

  return (
    <div className="space-y-3">
      {rows.length === 0 && <p className="rounded-md border border-dashed border-border-strong px-3 py-4 text-center text-[13px] text-muted">No roles assigned. This user can sign in but cannot access anything.</p>}
      {rows.map((r, i) => (
        <div key={i} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <Select
            aria-label="Role"
            value={r.roleId}
            onChange={(e) => {
              const role = roles.find((x) => x.id === e.target.value);
              update(i, { roleId: e.target.value, ...(role ? scopeReset(SCOPE_DEFAULT_FOR_ROLE[role.key] ?? "ORGANIZATION") : {}) });
            }}
          >
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </Select>
          <Select aria-label="Applies to" value={r.scopeType} onChange={(e) => update(i, scopeReset(e.target.value as ScopeType))}>
            {(Object.keys(SCOPE_LABELS) as ScopeType[]).filter((s) => s !== "LEGAL_ENTITY" || r.scopeType === "LEGAL_ENTITY").map((s) => (
              <option key={s} value={s}>
                {SCOPE_LABELS[s]}
              </option>
            ))}
          </Select>
          {r.scopeType === "CENTRE" ? (
            <Select aria-label="Centre" value={r.centreId ?? ""} onChange={(e) => update(i, { centreId: e.target.value || null })}>
              <option value="">Choose centre…</option>
              {centres.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          ) : r.scopeType === "LEGAL_ENTITY" ? (
            <Select aria-label="Legal entity" value={r.legalEntityId ?? ""} onChange={(e) => update(i, { legalEntityId: e.target.value || null })}>
              <option value="">Choose legal entity…</option>
              {legalEntities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          ) : (
            <div className="hidden sm:block" />
          )}
          <Button type="button" variant="ghost" size="icon" onClick={() => onChange(rows.filter((_, idx) => idx !== i))} aria-label="Remove role assignment">
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button type="button" variant="secondary" size="sm" onClick={add} disabled={roles.length === 0}>
        <Plus /> Add role
      </Button>
    </div>
  );
}

function scopeReset(scopeType: ScopeType): Pick<GrantRow, "scopeType" | "centreId" | "legalEntityId"> {
  return { scopeType, centreId: null, legalEntityId: null };
}

/** Client-side completeness check; the API remains the authority on validity. */
export function grantsProblem(rows: GrantRow[]): string | null {
  for (const r of rows) {
    if (!r.roleId) return "Choose a role for every row.";
    if (r.scopeType === "CENTRE" && !r.centreId) return "Choose a centre for each centre-scoped role.";
    if (r.scopeType === "LEGAL_ENTITY" && !r.legalEntityId) return "Choose a legal entity for each entity-scoped role.";
  }
  return null;
}
