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
  ],
  createSchema: centreInputSchema,
  updateSchema: centreInputSchema.omit({ code: true, legalEntityId: true }),
  defaults: { code: "", name: "", type: "HOSPITAL", timezone: "Asia/Kolkata", addressLine1: "", addressLine2: "", city: "", state: "", postalCode: "" },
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
  }),
  list: (q) => api.centres.list(q),
  create: (b) => api.centres.create(b),
  update: (id, b) => api.centres.update(id, b),
  setActive: (id, a) => api.centres.setActive(id, a),
};

export default function CentresPage() {
  return <ResourcePage config={config} />;
}
