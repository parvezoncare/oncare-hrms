"use client";

import { SlidersHorizontal } from "lucide-react";
import type { CustomFieldDto } from "@peopleos/shared-types";
import { customFieldInputSchema, customFieldUpdateSchema } from "@peopleos/validation";
import { ResourcePage, type ResourceConfig } from "@/components/common/resource-page";
import { Badge } from "@/components/ui/card";
import { api } from "@/lib/api";

const TYPE_LABEL = { TEXT: "Text", NUMBER: "Number", DATE: "Date", SELECT: "Dropdown", CHECKBOX: "Yes or no" } as const;
const yesNo = [
  { value: "false", label: "No" },
  { value: "true", label: "Yes" },
];

const config: ResourceConfig<CustomFieldDto> = {
  queryKey: "custom-fields",
  singular: "Custom field",
  plural: "Custom fields",
  title: "Custom fields",
  description: "Extra details to keep on every employee record, such as a council registration number. They appear on the Add and Edit employee forms and on the profile.",
  icon: SlidersHorizontal,
  managePermission: "custom_field:manage",
  deactivateWarning: "The field disappears from forms and profiles. Values already saved are kept and come back if you turn the field on again.",
  columns: [
    {
      key: "label",
      header: "Field",
      cell: (r) => (
        <div>
          <div className="font-medium">{r.label}</div>
          <div className="font-mono text-xs text-subtle">{r.key}</div>
        </div>
      ),
    },
    { key: "type", header: "Type", cell: (r) => TYPE_LABEL[r.type] },
    { key: "section", header: "Section", hideOnMobile: true, cell: (r) => r.section },
    {
      key: "flags",
      header: "Rules",
      hideOnMobile: true,
      cell: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.required && <Badge tone="warning">Required</Badge>}
          {r.sensitive && <Badge tone="info">Restricted</Badge>}
        </div>
      ),
    },
  ],
  fields: [
    { name: "key", label: "Key", required: true, createOnly: true, placeholder: "council_reg_no", help: "Lower-case letters, numbers and underscores. Cannot be changed later." },
    { name: "label", label: "Label", required: true, placeholder: "Council registration number" },
    {
      name: "type",
      label: "Type",
      type: "select",
      required: true,
      createOnly: true,
      options: Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label })),
      help: "Cannot be changed later.",
    },
    { name: "section", label: "Section", required: true, help: "Fields with the same section are shown together." },
    { name: "options", label: "Dropdown choices", wide: true, help: "For a dropdown: one choice per line, at least two. Ignored for other types." },
    { name: "required", label: "Required for new employees", type: "select", required: true, options: yesNo },
    { name: "sensitive", label: "Restricted", type: "select", required: true, options: yesNo, help: "Only people who may see PAN and Aadhaar can see or change it." },
    { name: "helpText", label: "Hint shown under the field", wide: true },
    { name: "sortOrder", label: "Order", type: "number", required: true, help: "Lower numbers come first." },
  ],
  createSchema: customFieldInputSchema,
  updateSchema: customFieldUpdateSchema,
  defaults: { key: "", label: "", type: "TEXT", section: "Additional information", options: "", required: "false", sensitive: "false", helpText: "", sortOrder: 0 },
  toForm: (r) => ({ key: r.key, label: r.label, type: r.type, section: r.section, options: r.options.join("\n"), required: String(r.required), sensitive: String(r.sensitive), helpText: r.helpText ?? "", sortOrder: r.sortOrder }),
  list: (q) => api.customFields.list(q),
  create: (b) => api.customFields.create(b),
  update: (id, b) => api.customFields.update(id, b),
  setActive: (id, a) => api.customFields.setActive(id, a),
};

export default function CustomFieldsPage() {
  return <ResourcePage config={config} />;
}
