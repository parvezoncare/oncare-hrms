"use client";

import { MapPin } from "lucide-react";
import type { CentreDto } from "@peopleos/shared-types";
import { centreInputSchema } from "@peopleos/validation";
import { ResourcePage, type ResourceConfig } from "@/components/common/resource-page";
import { Badge } from "@/components/ui/card";
import { api } from "@/lib/api";

const blank = (v: string | null | undefined) => v ?? "";
const TYPE_LABEL = { HEAD_OFFICE: "Head office", HOSPITAL: "Hospital", OTHER: "Other" } as const;

const config: ResourceConfig<CentreDto> = {
  queryKey: "centres",
  singular: "Centre",
  plural: "Centres",
  title: "Centres",
  description: "The head office and each hospital. Departments, posts, attendance, leave and holiday policies are set per centre, and managers can be limited to a single centre.",
  icon: MapPin,
  managePermission: "centre:manage",
  deactivateWarning: "Employees working here must be transferred first. Existing records keep their history.",
  columns: [
    {
      key: "name",
      header: "Centre",
      cell: (r) => (
        <div>
          <div className="font-medium">{r.name}</div>
          <div className="text-xs text-subtle">{r.code}</div>
        </div>
      ),
    },
    { key: "type", header: "Type", cell: (r) => <Badge tone={r.type === "HEAD_OFFICE" ? "primary" : "neutral"}>{TYPE_LABEL[r.type]}</Badge> },
    { key: "city", header: "Location", hideOnMobile: true, cell: (r) => [r.city, r.state].filter(Boolean).join(", ") || "—" },
  ],
  fields: [
    { name: "code", label: "Code", required: true, createOnly: true, placeholder: "BLR", help: "Short unique identifier. Cannot be changed later." },
    { name: "name", label: "Name", required: true, placeholder: "Oncare Bengaluru" },
    {
      name: "type",
      label: "Type",
      type: "select",
      required: true,
      options: [
        { value: "HEAD_OFFICE", label: "Head office" },
        { value: "HOSPITAL", label: "Hospital" },
        { value: "OTHER", label: "Other" },
      ],
    },
    { name: "timezone", label: "Time zone", required: true },
    { name: "addressLine1", label: "Address line 1", wide: true },
    { name: "addressLine2", label: "Address line 2", wide: true },
    { name: "city", label: "City" },
    { name: "state", label: "State" },
    { name: "postalCode", label: "PIN code", placeholder: "560001" },
    { name: "latitude", label: "Latitude", placeholder: "12.9716", help: "Where the centre is. With both coordinates set, staff can punch only within the radius below." },
    { name: "longitude", label: "Longitude", placeholder: "77.5946" },
    { name: "geofenceRadiusM", label: "Punch radius (metres)", type: "number", required: true },
    {
      name: "weeklyOffs",
      label: "Weekly off",
      type: "select",
      required: true,
      options: [
        { value: "0", label: "Sunday" },
        { value: "0,6", label: "Saturday and Sunday" },
        { value: "6", label: "Saturday" },
        { value: "none", label: "None" },
      ],
    },
    {
      name: "requireSelfie",
      label: "Selfie with each punch",
      type: "select",
      required: true,
      options: [
        { value: "false", label: "Not required" },
        { value: "true", label: "Required" },
      ],
    },
    { name: "workStart", label: "Work starts (24-hour)", required: true, placeholder: "09:00" },
    { name: "workEnd", label: "Work ends (24-hour)", required: true, placeholder: "18:00" },
    { name: "graceMinutes", label: "Grace for late arrival (minutes)", type: "number", required: true },
    { name: "fullDayMinutes", label: "Minutes for a full day", type: "number", required: true },
    { name: "halfDayMinutes", label: "Minutes for a half day", type: "number", required: true },
  ],
  createSchema: centreInputSchema,
  updateSchema: centreInputSchema.omit({ code: true, legalEntityId: true }),
  defaults: { code: "", name: "", type: "HOSPITAL", timezone: "Asia/Kolkata", addressLine1: "", addressLine2: "", city: "", state: "", postalCode: "", latitude: "", longitude: "", geofenceRadiusM: 100, weeklyOffs: "0", requireSelfie: "false", workStart: "09:00", workEnd: "18:00", graceMinutes: 15, fullDayMinutes: 480, halfDayMinutes: 240 },
  toForm: (r) => ({
    code: r.code,
    name: r.name,
    type: r.type,
    timezone: r.timezone,
    addressLine1: blank(r.addressLine1),
    addressLine2: blank(r.addressLine2),
    city: blank(r.city),
    state: blank(r.state),
    postalCode: blank(r.postalCode),
    latitude: typeof r.latitude === "number" ? String(r.latitude) : "",
    longitude: typeof r.longitude === "number" ? String(r.longitude) : "",
    geofenceRadiusM: r.geofenceRadiusM,
    weeklyOffs: r.weeklyOffs.length ? r.weeklyOffs.join(",") : "none",
    requireSelfie: String(r.requireSelfie),
    workStart: r.workStart,
    workEnd: r.workEnd,
    graceMinutes: r.graceMinutes,
    fullDayMinutes: r.fullDayMinutes,
    halfDayMinutes: r.halfDayMinutes,
  }),
  list: (q) => api.centres.list(q),
  create: (b) => api.centres.create(b),
  update: (id, b) => api.centres.update(id, b),
  setActive: (id, a) => api.centres.setActive(id, a),
};

export default function CentresPage() {
  return <ResourcePage config={config} />;
}
