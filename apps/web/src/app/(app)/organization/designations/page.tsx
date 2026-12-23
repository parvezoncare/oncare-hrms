"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Briefcase } from "lucide-react";
import type { DesignationDto } from "@peopleos/shared-types";
import { designationInputSchema } from "@peopleos/validation";
import { ResourcePage, type ResourceConfig } from "@/components/common/resource-page";
import { Select } from "@/components/ui/form-controls";
import { api } from "@/lib/api";

export default function DesignationsPage() {
  const [centreId, setCentreId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }) });
  const departments = useQuery({
    queryKey: ["departments", "filter-options", centreId],
    queryFn: () => api.departments.list({ centreId, pageSize: 100, isActive: "true" }),
    enabled: !!centreId,
  });
  const centreOptions = useMemo(() => (centres.data?.items ?? []).map((c) => ({ value: c.id, label: c.name })), [centres.data]);

  const config: ResourceConfig<DesignationDto> = {
    queryKey: "designations",
    singular: "Post",
    plural: "Posts",
    title: "Posts",
    description: "Job titles (designations). Posts belong to a department, so the same title can differ between departments and centres. Level orders posts by seniority within a department.",
    icon: Briefcase,
    managePermission: "designation:manage",
    deactivateWarning: "No employees may currently hold it. Existing records keep their history.",
    extraQuery: { centreId: centreId || undefined, departmentId: departmentId || undefined },
    extraFilters: (
      <>
        <Select
          value={centreId}
          onChange={(e) => {
            setCentreId(e.target.value);
            setDepartmentId("");
          }}
          className="sm:w-52"
          aria-label="Filter by centre"
        >
          <option value="">All centres</option>
          {centreOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        <Select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} disabled={!centreId} className="sm:w-52" aria-label="Filter by department">
          <option value="">{centreId ? "All departments" : "Choose a centre first"}</option>
          {(departments.data?.items ?? []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      </>
    ),
    columns: [
      {
        key: "name",
        header: "Post",
        cell: (r) => (
          <div>
            <div className="font-medium">{r.name}</div>
            <div className="text-xs text-subtle">{r.code}</div>
          </div>
        ),
      },
      { key: "department", header: "Department", cell: (r) => r.department?.name ?? "—" },
      { key: "centre", header: "Centre", hideOnMobile: true, cell: (r) => r.department?.centre.name ?? "—" },
      { key: "level", header: "Level", hideOnMobile: true, cell: (r) => r.level },
    ],
    fields: [
      { name: "centreId", label: "Centre", type: "select", required: true, createOnly: true, options: centreOptions, wide: true, resetOnChange: ["departmentId"] },
      {
        name: "departmentId",
        label: "Department",
        type: "select",
        required: true,
        createOnly: true,
        wide: true,
        emptyOptionsText: "Choose a centre first",
        optionsQuery: (v) => ({
          key: ["departments", "post-form", v.centreId],
          enabled: !!v.centreId,
          fetch: async () => (await api.departments.list({ centreId: v.centreId, pageSize: 100, isActive: "true" })).items.map((d) => ({ value: d.id, label: d.name })),
        }),
      },
      { name: "code", label: "Code", required: true, createOnly: true, placeholder: "SN", help: "Unique within the department. Cannot be changed later." },
      { name: "name", label: "Title", required: true, placeholder: "Staff Nurse" },
      { name: "level", label: "Level", type: "number", required: true, help: "0 to 50. Higher means more senior." },
    ],
    createSchema: designationInputSchema,
    updateSchema: designationInputSchema.omit({ code: true, departmentId: true }),
    defaults: { centreId: centreId || "", departmentId: departmentId || "", code: "", name: "", level: 0 },
    toForm: (r) => ({ centreId: r.department?.centre.id ?? "", departmentId: r.departmentId, code: r.code, name: r.name, level: r.level }),
    list: (q) => api.designations.list(q),
    create: (b) => api.designations.create(b),
    update: (id, b) => api.designations.update(id, b),
    setActive: (id, a) => api.designations.setActive(id, a),
  };

  return <ResourcePage config={config} />;
}
