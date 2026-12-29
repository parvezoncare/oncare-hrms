"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { Badge, Card } from "@/components/ui/card";
import { Select } from "@/components/ui/form-controls";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";

const OVERALL_LABEL = { NOT_STARTED: "Not started", WAITING_FOR_HR: "Waiting for HR", NEEDS_CORRECTION: "Needs correction", FULLY_VERIFIED: "Fully verified" } as const;
const OVERALL_TONE = { NOT_STARTED: "neutral", WAITING_FOR_HR: "warning", NEEDS_CORRECTION: "danger", FULLY_VERIFIED: "success" } as const;
const FILTERS = [
  { value: "", label: "Every status" },
  { value: "NOT_STARTED", label: "Not started" },
  { value: "WAITING_FOR_HR", label: "Waiting for HR" },
  { value: "NEEDS_CORRECTION", label: "Needs correction" },
  { value: "FULLY_VERIFIED", label: "Fully verified" },
];

export default function BgvDashboardPage() {
  const [filter, setFilter] = useState("");
  const q = useQuery({ queryKey: ["bgv", "status", filter], queryFn: () => api.bgv.status(filter || undefined) });

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title="Background verification" description="Every employee's consent and progress on the 13 checks. Open their profile to fill, verify, reject or waive an item." />
      <Card className="flex items-center gap-3 p-4">
        <label htmlFor="bgv-filter" className="text-[13px] font-medium">
          Status
        </label>
        <Select id="bgv-filter" className="w-56" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </Select>
      </Card>
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? null : q.data.length === 0 ? (
        <Card>
          <EmptyState icon={ShieldCheck} title="No one matches this filter" description="Try a different status." />
        </Card>
      ) : (
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Employee</TH>
                <TH>Consent</TH>
                <TH className="text-right">Verified</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {q.data.map((r) => (
                <TR key={r.employeeId}>
                  <TD>
                    <Link href={`/employees/${r.employeeId}`} className="font-medium text-primary hover:underline">
                      {r.name}
                    </Link>
                    <span className="ml-1.5 font-mono text-xs text-subtle">{r.employeeCode}</span>
                  </TD>
                  <TD>{r.consent ? <Badge tone="success">Given</Badge> : <Badge tone="neutral">Not yet</Badge>}</TD>
                  <TD className="text-right tabular-nums">
                    {r.verified} of {r.total}
                  </TD>
                  <TD>
                    <Badge tone={OVERALL_TONE[r.overallStatus]}>{OVERALL_LABEL[r.overallStatus]}</Badge>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
