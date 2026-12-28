"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import type { ReportCell, ReportColumnDto } from "@peopleos/shared-types";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Card, Skeleton } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const API = process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1";
const iso = (d: Date) => d.toISOString().slice(0, 10);

function cell(v: ReportCell, c: ReportColumnDto): string {
  if (v === null || v === undefined || v === "") return "—";
  if (c.type === "money") return `₹${Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (c.type === "number") return Number(v).toLocaleString("en-IN");
  if (c.type === "percent") return `${v}%`;
  return String(v);
}

export default function ReportsPage() {
  const { can } = useAuth();
  const today = new Date();
  const [key, setKey] = useState("");
  const [from, setFrom] = useState(iso(new Date(today.getFullYear(), today.getMonth() - 2, 1)));
  const [to, setTo] = useState(iso(today));
  const [centreId, setCentreId] = useState("");
  const enabled = can("report:read");
  const list = useQuery({ queryKey: ["reports", "list"], queryFn: () => api.reports.list(), enabled });
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }), enabled: enabled && can("centre:read") });
  useEffect(() => {
    if (!key && list.data?.items[0]) setKey(list.data.items[0].key);
  }, [key, list.data]);
  const info = list.data?.items.find((r) => r.key === key);
  const uses = info?.filters ?? [];
  const params = { from: uses.includes("range") ? from : undefined, to: uses.includes("range") ? to : undefined, centreId: uses.includes("centre") && centreId ? centreId : undefined };
  const report = useQuery({ queryKey: ["reports", key, params], queryFn: () => api.reports.run(key, params), enabled: enabled && !!info, placeholderData: (p) => p });
  if (!enabled) return <PageHeader title="Reports" description="You do not have permission to open reports." />;
  const qs = new URLSearchParams({ format: "csv", ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) } as Record<string, string>).toString();
  const r = report.data;

  return (
    <div className="space-y-4">
      <PageHeader title="Reports" description="Figures from live data. Pick a report, set the period, and download it as a spreadsheet." />
      {list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
          <nav aria-label="Reports" className="space-y-1">
            {list.data.items.map((it) => (
              <button
                key={it.key}
                type="button"
                aria-current={key === it.key ? "page" : undefined}
                onClick={() => setKey(it.key)}
                className={cn("block w-full rounded-lg border px-3 py-2.5 text-left transition-colors", key === it.key ? "border-primary bg-primary-soft" : "border-border bg-surface hover:border-primary/40")}
              >
                <span className="block text-[14px] font-medium">{it.title}</span>
                <span className="block text-xs text-subtle">{it.description}</span>
              </button>
            ))}
          </nav>
          <Card>
            <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
              {uses.includes("range") && (
                <>
                  <Field label="From" htmlFor="rp-from">
                    <Input id="rp-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
                  </Field>
                  <Field label="To" htmlFor="rp-to">
                    <Input id="rp-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
                  </Field>
                </>
              )}
              {uses.includes("centre") && (
                <Field label="Centre" htmlFor="rp-centre">
                  <Select id="rp-centre" className="w-52" value={centreId} onChange={(e) => setCentreId(e.target.value)}>
                    <option value="">All centres</option>
                    {(centres.data?.items ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {info && (
                <a href={`${API}/reports/${key}?${qs}`} download className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-[13px] font-medium hover:border-primary/40">
                  <Download className="size-4" aria-hidden /> Download spreadsheet
                </a>
              )}
            </div>
            {report.isError ? (
              <div className="p-4">
                <ErrorState message={errorMessage(report.error)} onRetry={() => void report.refetch()} />
              </div>
            ) : !r ? (
              <Skeleton className="m-4 h-40" />
            ) : (
              <div className="p-4">
                <h2 className="text-base font-semibold">{r.title}</h2>
                <p className="mb-3 text-xs text-subtle">{r.scope}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]" aria-label={r.title}>
                    <thead>
                      <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-subtle">
                        {r.columns.map((c) => (
                          <th key={c.key} scope="col" className={cn("px-3 py-2 font-medium", c.type !== "text" && c.type !== "date" && "text-right")}>
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {r.rows.map((row, i) => (
                        <tr key={i} className="border-b border-border/60">
                          {r.columns.map((c) => (
                            <td key={c.key} className={cn("px-3 py-2", c.type !== "text" && c.type !== "date" && "text-right tabular-nums")}>
                              {cell(row[c.key] ?? null, c)}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {r.rows.length === 0 && (
                        <tr>
                          <td colSpan={r.columns.length} className="px-3 py-8 text-center text-muted">
                            Nothing to show for this period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    {r.totals && r.rows.length > 0 && (
                      <tfoot>
                        <tr className="font-semibold">
                          {r.columns.map((c) => (
                            <td key={c.key} className={cn("px-3 py-2", c.type !== "text" && c.type !== "date" && "text-right tabular-nums")}>
                              {cell(r.totals![c.key] ?? null, c)}
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
                {r.notes.length > 0 && (
                  <ul className="mt-3 space-y-1 text-xs text-muted">
                    {r.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
