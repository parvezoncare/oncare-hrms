"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Banknote } from "lucide-react";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { monthLabel, money } from "@/components/payroll/payroll-meta";
import { Card, Skeleton } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";

export default function MyPayslipsPage() {
  const q = useQuery({ queryKey: ["payroll", "mine"], queryFn: () => api.payroll.mine() });
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="My payslips" description="Your pay for each month, once payroll for it is final." />
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-40 w-full" />
      ) : q.data.items.length === 0 ? (
        <EmptyState icon={Banknote} title="No payslips yet" description="Your payslip appears here when payroll for a month is final." />
      ) : (
        <Card>
          <ul className="divide-y divide-border" aria-label="Payslips">
            {q.data.items.map((p) => (
              <li key={p.id}>
                <Link href={`/payroll/payslips/${p.id}`} className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-surface-muted/50">
                  <div>
                    <p className="font-medium">{monthLabel(p.month)}</p>
                    <p className="text-xs text-subtle">
                      {p.paidDays} of {p.monthDays} days paid
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="font-semibold tabular-nums">{money(p.net)}</p>
                      <p className="text-xs text-subtle">take-home</p>
                    </div>
                    <ChevronRight className="size-4 text-subtle" aria-hidden />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
