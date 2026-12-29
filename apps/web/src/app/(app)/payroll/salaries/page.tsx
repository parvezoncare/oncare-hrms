"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { SalaryListItemDto } from "@peopleos/shared-types";
import { salaryStructureInputSchema } from "@peopleos/validation";
import { todayIst } from "@/components/attendance/format";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { money } from "@/components/payroll/payroll-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { longDate } from "@/components/attendance/format";

const YES_NO = [
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
];

function SalaryDialog({ item, onClose }: { item: SalaryListItemDto; onClose: () => void }) {
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ["payroll", "salary", item.employee.id], queryFn: () => api.payroll.salary(item.employee.id) });
  const cur = detail.data?.current;
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [gross, setGross] = useState("");
  const v = form ?? {
    effectiveFrom: todayIst(),
    basic: cur ? String(cur.basic) : "",
    hra: cur ? String(cur.hra) : "",
    other: cur ? String(cur.other) : "",
    pfApplicable: String(cur?.pfApplicable ?? true),
    esiApplicable: String(cur?.esiApplicable ?? false),
    ptApplicable: String(cur?.ptApplicable ?? true),
    payWithoutAttendance: String(cur?.payWithoutAttendance ?? false),
    note: "",
  };
  const set = (k: string, val: string) => setForm({ ...v, [k]: val });
  const total = (Number(v.basic) || 0) + (Number(v.hra) || 0) + (Number(v.other) || 0);

  const fromGross = () => {
    const g = Number(gross);
    if (!Number.isFinite(g) || g <= 0) return;
    const basic = Math.round(g * 0.5);
    const hra = Math.round(basic * 0.4);
    setForm({ ...v, basic: String(basic), hra: String(hra), other: String(Math.round((g - basic - hra) * 100) / 100) });
  };

  const save = useMutation({
    mutationFn: () => {
      const parsed = salaryStructureInputSchema.safeParse(v);
      if (!parsed.success) {
        const found: Record<string, string> = {};
        for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
        setErrors(found);
        throw new Error("");
      }
      setErrors({});
      return api.payroll.setSalary(item.employee.id, v);
    },
    onSuccess: () => {
      toast.success(`Salary saved for ${item.employee.name}`);
      void qc.invalidateQueries({ queryKey: ["payroll"] });
      onClose();
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>Salary for {item.employee.name}</DialogTitle>
            <DialogDescription>
              {item.employee.employeeCode}. Monthly amounts in rupees. A new salary replaces the old one from its start date; the old one stays in the history.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Starts on" htmlFor="s-from" required error={errors.effectiveFrom}>
                <Input id="s-from" type="date" value={v.effectiveFrom} onChange={(e) => set("effectiveFrom", e.target.value)} />
              </Field>
              <Field label="Fill from monthly gross" htmlFor="s-gross" help="Basic 50%, house rent 40% of basic, the rest other.">
                <div className="flex gap-2">
                  <Input id="s-gross" inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} />
                  <Button type="button" variant="secondary" onClick={fromGross}>
                    Fill
                  </Button>
                </div>
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Basic (₹)" htmlFor="s-basic" required error={errors.basic}>
                <Input id="s-basic" inputMode="decimal" value={v.basic} onChange={(e) => set("basic", e.target.value)} />
              </Field>
              <Field label="House rent (₹)" htmlFor="s-hra" error={errors.hra}>
                <Input id="s-hra" inputMode="decimal" value={v.hra} onChange={(e) => set("hra", e.target.value)} />
              </Field>
              <Field label="Other (₹)" htmlFor="s-other" error={errors.other}>
                <Input id="s-other" inputMode="decimal" value={v.other} onChange={(e) => set("other", e.target.value)} />
              </Field>
            </div>
            <p className="text-[13px] text-muted">
              Monthly gross: <span className="font-medium text-foreground">{money(total)}</span>
            </p>
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  ["pfApplicable", "Provident fund", "s-pf"],
                  ["esiApplicable", "ESI", "s-esi"],
                  ["ptApplicable", "Professional tax", "s-pt"],
                ] as const
              ).map(([k, label, fid]) => (
                <Field key={k} label={label} htmlFor={fid}>
                  <Select id={fid} value={v[k]} onChange={(e) => set(k, e.target.value)}>
                    {YES_NO.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>
            <Field label="Pay without attendance" htmlFor="s-noattendance" help="Paid in full every month regardless of attendance, for example a promoter or founder.">
              <Select id="s-noattendance" value={v.payWithoutAttendance} onChange={(e) => set("payWithoutAttendance", e.target.value)}>
                {YES_NO.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Note" htmlFor="s-note" help="Optional, for example “revised after appraisal”.">
              <Input id="s-note" value={v.note} maxLength={300} onChange={(e) => set("note", e.target.value)} />
            </Field>
            {detail.data && detail.data.history.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-subtle">History</p>
                <ul className="space-y-1 text-[13px]">
                  {detail.data.history.map((h) => (
                    <li key={h.id} className="flex justify-between gap-3">
                      <span className="text-muted">From {longDate(h.effectiveFrom)}</span>
                      <span className="tabular-nums">{money(h.gross)} a month</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Save salary
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function SalariesPage() {
  const { can } = useAuth();
  const [search, setSearch] = useState("");
  const [missing, setMissing] = useState("");
  const [pageNo, setPageNo] = useState(1);
  const [editing, setEditing] = useState<SalaryListItemDto | null>(null);
  const params = { page: pageNo, pageSize: 20, search: search || undefined, missing: missing || undefined };
  const list = useQuery({ queryKey: ["payroll", "salaries", params], queryFn: () => api.payroll.salaries(params), placeholderData: (p) => p, enabled: can("payroll:manage") });

  if (!can("payroll:manage")) return <PageHeader title="Salaries" description="You do not have permission to see or set salaries." />;

  const columns: Column<SalaryListItemDto & { id: string }>[] = [
    {
      key: "who",
      header: "Employee",
      cell: (r) => (
        <div>
          <div className="font-medium">{r.employee.name}</div>
          <div className="text-xs text-subtle">{[r.employee.employeeCode, r.employee.centre].filter(Boolean).join(" · ")}</div>
        </div>
      ),
    },
    { key: "gross", header: "Monthly gross", cell: (r) => (r.gross === null ? <Badge tone="warning">Not set</Badge> : <span className="tabular-nums">{money(r.gross)}</span>) },
    { key: "from", header: "Since", hideOnMobile: true, cell: (r) => (r.effectiveFrom ? longDate(r.effectiveFrom) : "—") },
    {
      key: "act",
      header: "",
      className: "w-28",
      cell: (r) => (
        <Button size="sm" variant="secondary" aria-label={`${r.gross === null ? "Set" : "Change"} salary for ${r.employee.name}`} onClick={() => setEditing(r)}>
          {r.gross === null ? "Set salary" : "Change"}
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Salaries" description="Monthly pay for each person. Payroll uses the salary in force for the month it is run." />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <Input
            aria-label="Search people"
            placeholder="Search by name or code"
            className="max-w-64"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPageNo(1);
            }}
          />
          <Select
            aria-label="Show"
            className="max-w-48"
            value={missing}
            onChange={(e) => {
              setMissing(e.target.value);
              setPageNo(1);
            }}
          >
            <option value="">Everyone</option>
            <option value="true">No salary set</option>
            <option value="false">Salary set</option>
          </Select>
        </div>
        {list.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={list.data?.items.map((i) => ({ ...i, id: i.employee.id }))}
            loading={list.isLoading}
            page={pageNo}
            pageSize={20}
            total={list.data?.total}
            onPageChange={setPageNo}
            empty={<DefaultEmpty title="Nobody found" description="Try a different search." />}
          />
        )}
      </Card>
      {editing && <SalaryDialog item={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
