"use client";

import { CalendarRange } from "lucide-react";
import type { LeaveTypeDto } from "@peopleos/shared-types";
import { leaveTypeInputSchema } from "@peopleos/validation";
import { ResourcePage, type ResourceConfig } from "@/components/common/resource-page";
import { Badge } from "@/components/ui/card";
import { api } from "@/lib/api";

const yesNo = [
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
];

const config: ResourceConfig<LeaveTypeDto> = {
  queryKey: "leave-types",
  singular: "Leave type",
  plural: "Leave types",
  title: "Leave types",
  description: "The kinds of leave people can take and how much they get. Changes apply from the next time balances are worked out; days already credited stay as they are.",
  icon: CalendarRange,
  managePermission: "leave:manage",
  deactivateWarning: "People can no longer apply for this type. Existing requests and balances are kept.",
  columns: [
    {
      key: "name",
      header: "Leave type",
      cell: (r) => (
        <div>
          <div className="font-medium">{r.name}</div>
          <div className="text-xs text-subtle">{r.code}</div>
        </div>
      ),
    },
    {
      key: "quota",
      header: "Per year",
      cell: (r) => (r.unlimited ? "No limit" : `${r.daysPerYear} days, ${r.accrual === "MONTHLY" ? "month by month" : "upfront"}`),
    },
    { key: "carry", header: "Carry forward", hideOnMobile: true, cell: (r) => (r.carryForwardMax > 0 ? `up to ${r.carryForwardMax} days` : "—") },
    {
      key: "flags",
      header: "Rules",
      hideOnMobile: true,
      cell: (r) => (
        <div className="flex flex-wrap gap-1">
          {!r.paid && <Badge tone="neutral">Unpaid</Badge>}
          {r.gender && <Badge tone="info">{r.gender === "FEMALE" ? "Women only" : "Men only"}</Badge>}
          {!r.allowHalfDay && <Badge tone="neutral">Whole days</Badge>}
          {r.kind === "COMP_OFF" && <Badge tone="info">Comp-off</Badge>}
          {r.kind === "WFH" && <Badge tone="info">Work from home</Badge>}
          {r.countHolidays && <Badge tone="neutral">Counts holidays</Badge>}
          {r.encashable && <Badge tone="success">Encashable up to {r.maxEncashDays}</Badge>}
        </div>
      ),
    },
  ],
  fields: [
    {
      name: "kind",
      label: "Kind",
      type: "select",
      required: true,
      options: [
        { value: "REGULAR", label: "Regular (a yearly quota)" },
        { value: "COMP_OFF", label: "Compensatory off (earned by working a day off)" },
        { value: "WFH", label: "Work from home (no balance, counts as present)" },
      ],
      help: "Work from home and comp-off ignore the quota fields below.",
    },
    { name: "code", label: "Code", required: true, createOnly: true, placeholder: "CL", help: "Short unique identifier. Cannot be changed later." },
    { name: "name", label: "Name", required: true, placeholder: "Casual leave" },
    { name: "description", label: "Description", wide: true },
    { name: "daysPerYear", label: "Days per leave year", type: "number", required: true, help: "Whole or half days. Ignored when there is no limit." },
    {
      name: "accrual",
      label: "Credited",
      type: "select",
      required: true,
      options: [
        { value: "MONTHLY", label: "A twelfth every month" },
        { value: "YEARLY", label: "All at the start of the year" },
      ],
    },
    { name: "carryForwardMax", label: "Carry forward at most (days)", type: "number", required: true },
    { name: "paid", label: "Paid", type: "select", required: true, options: yesNo },
    { name: "unlimited", label: "No limit (loss of pay)", type: "select", required: true, options: yesNo },
    { name: "allowHalfDay", label: "Half days allowed", type: "select", required: true, options: yesNo },
    { name: "maxConsecutiveDays", label: "Longest at a time (days)", help: "Leave blank for no limit." },
    { name: "countHolidays", label: "Count weekly offs and holidays", type: "select", required: true, options: yesNo, help: "Yes: every calendar day in the dates counts as leave (maternity, for example)." },
    { name: "encashable", label: "Can be encashed", type: "select", required: true, options: yesNo },
    { name: "maxEncashDays", label: "Encash at most (days a year)", type: "number", help: "Needed when it can be encashed." },
    {
      name: "gender",
      label: "Only for",
      type: "select",
      options: [
        { value: "", label: "Everyone" },
        { value: "FEMALE", label: "Women" },
        { value: "MALE", label: "Men" },
      ],
    },
  ],
  createSchema: leaveTypeInputSchema,
  updateSchema: leaveTypeInputSchema.omit({ code: true }),
  defaults: { kind: "REGULAR", countHolidays: "false", encashable: "false", maxEncashDays: 0, code: "", name: "", description: "", daysPerYear: 12, accrual: "MONTHLY", carryForwardMax: 0, paid: "true", unlimited: "false", allowHalfDay: "true", maxConsecutiveDays: "", gender: "" },
  toForm: (r) => ({
    kind: r.kind ?? "REGULAR",
    countHolidays: String(!!r.countHolidays),
    encashable: String(!!r.encashable),
    maxEncashDays: r.maxEncashDays ?? 0,
    code: r.code,
    name: r.name,
    description: r.description ?? "",
    daysPerYear: r.daysPerYear,
    accrual: r.accrual,
    carryForwardMax: r.carryForwardMax,
    paid: String(r.paid),
    unlimited: String(r.unlimited),
    allowHalfDay: String(r.allowHalfDay),
    maxConsecutiveDays: r.maxConsecutiveDays === null ? "" : String(r.maxConsecutiveDays),
    gender: r.gender ?? "",
  }),
  list: (q) => api.leaveTypes.list(q),
  create: (b) => api.leaveTypes.create(b),
  update: (id, b) => api.leaveTypes.update(id, b),
  setActive: (id, a) => api.leaveTypes.setActive(id, a),
};

export default function LeaveTypesPage() {
  return <ResourcePage config={config} />;
}
