"use client";

import { Clock3 } from "lucide-react";
import type { ShiftDto } from "@peopleos/shared-types";
import { shiftInputSchema, shiftUpdateSchema } from "@peopleos/validation";
import { ResourcePage, type ResourceConfig } from "@/components/common/resource-page";
import { Badge } from "@/components/ui/card";
import { api } from "@/lib/api";

const centreOptions = () => ({
  key: ["centres", "shift-options"],
  enabled: true,
  fetch: async () => [{ value: "", label: "Every centre" }, ...(await api.centres.list({ pageSize: 100, isActive: "true" })).items.map((c) => ({ value: c.id, label: c.name }))],
});

const config: ResourceConfig<ShiftDto> = {
  queryKey: "shifts",
  singular: "Shift",
  plural: "Shifts",
  title: "Shifts",
  description: "Working patterns such as Day, Evening and Night. Give a person a default shift, or plan a week in the Roster. A shift that ends earlier than it starts runs past midnight.",
  icon: Clock3,
  managePermission: "shift:manage",
  deactivateWarning: "It can no longer be chosen. Days already planned with it are kept.",
  columns: [
    {
      key: "name",
      header: "Shift",
      cell: (r) => (
        <div>
          <div className="font-medium">{r.name}</div>
          <div className="text-xs text-subtle">{r.code}</div>
        </div>
      ),
    },
    {
      key: "hours",
      header: "Hours",
      cell: (r) => (
        <span className="tabular-nums">
          {r.startTime} to {r.endTime}
          {r.endTime < r.startTime && <Badge tone="info" className="ml-2">Past midnight</Badge>}
        </span>
      ),
    },
    { key: "centre", header: "Centre", hideOnMobile: true, cell: (r) => r.centreName ?? "Every centre" },
    { key: "rules", header: "Counts as", hideOnMobile: true, cell: (r) => `${Math.round(r.fullDayMinutes / 60)}h full day, ${Math.round(r.halfDayMinutes / 60)}h half day` },
  ],
  fields: [
    { name: "code", label: "Code", required: true, createOnly: true, placeholder: "NIGHT", help: "Short unique identifier. Cannot be changed later." },
    { name: "name", label: "Name", required: true, placeholder: "Night shift" },
    { name: "centreId", label: "Centre", type: "select", optionsQuery: centreOptions, help: "Limit this shift to one centre, or leave it for every centre." },
    { name: "startTime", label: "Starts (24-hour)", required: true, placeholder: "09:00" },
    { name: "endTime", label: "Ends (24-hour)", required: true, placeholder: "18:00" },
    { name: "graceMinutes", label: "Grace for late arrival (minutes)", type: "number", required: true },
    { name: "fullDayMinutes", label: "Minutes for a full day", type: "number", required: true },
    { name: "halfDayMinutes", label: "Minutes for a half day", type: "number", required: true },
  ],
  createSchema: shiftInputSchema,
  updateSchema: shiftUpdateSchema,
  defaults: { code: "", name: "", centreId: "", startTime: "09:00", endTime: "18:00", graceMinutes: 15, fullDayMinutes: 480, halfDayMinutes: 240 },
  toForm: (r) => ({ code: r.code, name: r.name, centreId: r.centreId ?? "", startTime: r.startTime, endTime: r.endTime, graceMinutes: r.graceMinutes, fullDayMinutes: r.fullDayMinutes, halfDayMinutes: r.halfDayMinutes }),
  list: (q) => api.shifts.list(q),
  create: (b) => api.shifts.create(b),
  update: (id, b) => api.shifts.update(id, b),
  setActive: (id, a) => api.shifts.setActive(id, a),
};

export default function ShiftsPage() {
  return <ResourcePage config={config} />;
}
