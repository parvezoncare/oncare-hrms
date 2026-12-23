"use client";

import { FileText } from "lucide-react";
import type { DocumentTypeDto } from "@peopleos/shared-types";
import { documentTypeInputSchema } from "@peopleos/validation";
import { ResourcePage, type ResourceConfig } from "@/components/common/resource-page";
import { Badge } from "@/components/ui/card";
import { api } from "@/lib/api";

const yesNo = [
  { value: "false", label: "No" },
  { value: "true", label: "Yes" },
];

const config: ResourceConfig<DocumentTypeDto> = {
  queryKey: "document-types",
  singular: "Document type",
  plural: "Document types",
  title: "Document types",
  description: "The kinds of documents kept on an employee's file. Mark the ones every employee must have: anyone missing one is flagged on their profile.",
  icon: FileText,
  managePermission: "document:manage",
  deactivateWarning: "People can no longer upload this type. Documents already uploaded are kept.",
  columns: [
    {
      key: "name",
      header: "Document",
      cell: (r) => (
        <div>
          <div className="font-medium">{r.name}</div>
          <div className="font-mono text-xs text-subtle">{r.code}</div>
        </div>
      ),
    },
    {
      key: "flags",
      header: "Rules",
      cell: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.required ? <Badge tone="warning">Mandatory</Badge> : <Badge tone="neutral">Optional</Badge>}
          {r.hasExpiry && <Badge tone="info">Has expiry date</Badge>}
        </div>
      ),
    },
  ],
  fields: [
    { name: "code", label: "Code", required: true, createOnly: true, placeholder: "COUNCIL_REGISTRATION", help: "Letters, numbers and underscores. Cannot be changed later." },
    { name: "name", label: "Name", required: true, placeholder: "Medical council registration" },
    { name: "required", label: "Mandatory for every employee", type: "select", required: true, options: yesNo },
    { name: "hasExpiry", label: "Has an expiry date", type: "select", required: true, options: yesNo, help: "Uploaders must enter a date, and it is flagged before it runs out." },
  ],
  createSchema: documentTypeInputSchema,
  updateSchema: documentTypeInputSchema.omit({ code: true }),
  defaults: { code: "", name: "", required: "false", hasExpiry: "false" },
  toForm: (r) => ({ code: r.code, name: r.name, required: String(r.required), hasExpiry: String(r.hasExpiry) }),
  list: (q) => api.documentTypes.list(q),
  create: (b) => api.documentTypes.create(b),
  update: (id, b) => api.documentTypes.update(id, b),
  setActive: (id, a) => api.documentTypes.setActive(id, a),
};

export default function DocumentTypesPage() {
  return <ResourcePage config={config} />;
}
