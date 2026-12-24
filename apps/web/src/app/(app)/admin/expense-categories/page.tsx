"use client";

import { Receipt } from "lucide-react";
import type { ExpenseCategoryDto } from "@peopleos/shared-types";
import { expenseCategoryInputSchema } from "@peopleos/validation";
import { ResourcePage, type ResourceConfig } from "@/components/common/resource-page";
import { inr } from "@/components/expenses/expense-meta";
import { Badge } from "@/components/ui/card";
import { api } from "@/lib/api";

const config: ResourceConfig<ExpenseCategoryDto> = {
  queryKey: "expense-categories",
  singular: "Expense category",
  plural: "Expense categories",
  title: "Expense categories",
  description: "The kinds of expense people can claim, with a limit per claim and whether a receipt is needed.",
  icon: Receipt,
  managePermission: "expense:manage",
  deactivateWarning: "People can no longer claim this category. Existing claims are kept.",
  columns: [
    {
      key: "name",
      header: "Category",
      cell: (r) => (
        <div>
          <div className="font-medium">{r.name}</div>
          <div className="text-xs text-subtle">{r.code}</div>
        </div>
      ),
    },
    { key: "limit", header: "Limit per claim", cell: (r) => (r.maxPerClaim === null ? "No limit" : inr(r.maxPerClaim)) },
    { key: "receipt", header: "Receipt", hideOnMobile: true, cell: (r) => <Badge tone={r.requiresReceipt ? "info" : "neutral"}>{r.requiresReceipt ? "Required" : "Optional"}</Badge> },
  ],
  fields: [
    { name: "code", label: "Code", required: true, createOnly: true, placeholder: "TRAVEL", help: "Short unique identifier. Cannot be changed later." },
    { name: "name", label: "Name", required: true, placeholder: "Travel" },
    { name: "maxPerClaim", label: "Most per claim (₹)", help: "Leave blank for no limit." },
    {
      name: "requiresReceipt",
      label: "Receipt",
      type: "select",
      required: true,
      options: [
        { value: "true", label: "Required" },
        { value: "false", label: "Optional" },
      ],
    },
  ],
  createSchema: expenseCategoryInputSchema,
  updateSchema: expenseCategoryInputSchema.omit({ code: true }),
  defaults: { code: "", name: "", maxPerClaim: "", requiresReceipt: "true" },
  toForm: (r) => ({ code: r.code, name: r.name, maxPerClaim: r.maxPerClaim === null ? "" : String(r.maxPerClaim), requiresReceipt: String(r.requiresReceipt) }),
  list: (q) => api.expenses.categories(q),
  create: (b) => api.expenses.createCategory(b),
  update: (id, b) => api.expenses.updateCategory(id, b),
  setActive: (id, a) => api.expenses.setCategoryActive(id, a),
};

export default function ExpenseCategoriesPage() {
  return <ResourcePage config={config} />;
}
