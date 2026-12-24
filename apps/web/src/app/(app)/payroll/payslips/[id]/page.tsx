"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import { ErrorState } from "@/components/common/page";
import { monthLabel, money } from "@/components/payroll/payroll-meta";
import { Logo } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <tr className={bold ? "font-semibold" : undefined}>
      <td className="py-1.5 pr-4">{label}</td>
      <td className="py-1.5 text-right tabular-nums">{value}</td>
    </tr>
  );
}

/** One payslip on the company's letterhead. Print it, or save it as a PDF from the print window. */
export default function PayslipPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const q = useQuery({ queryKey: ["payslip", id], queryFn: () => api.payroll.payslip(id) });
  const p = q.data;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link href={can("payroll:manage") && p?.runStatus === "DRAFT" ? "/payroll/runs" : "/payroll"} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
          <ArrowLeft className="size-3.5" aria-hidden /> Back
        </Link>
        <Button onClick={() => window.print()} disabled={!p}>
          <Printer /> Print or save as PDF
        </Button>
      </div>
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !p ? (
        <Skeleton className="h-[32rem] w-full" />
      ) : (
        <article aria-label={`Payslip for ${monthLabel(p.month)}`} className="rounded-xl border border-border bg-white p-10 text-[13px] text-[#1C1A4F] shadow-card print:rounded-none print:border-0 print:p-0 print:shadow-none">
          <header className="mb-6 flex items-center justify-between border-b-2 border-primary pb-4">
            <Logo />
            <p className="text-right text-xs text-subtle">
              Payslip for
              <br />
              <span className="text-sm font-semibold text-[#1C1A4F]">{monthLabel(p.month)}</span>
            </p>
          </header>
          {p.runStatus === "DRAFT" && <p className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-xs font-medium text-warning">Draft: this payroll is not final yet.</p>}
          <dl className="mb-6 grid grid-cols-2 gap-x-8 gap-y-1.5 text-[13px]">
            {[
              ["Employee", p.employee.name],
              ["Employee code", p.employee.employeeCode],
              ["Designation", p.employee.designation ?? "—"],
              ["Centre", p.employee.centre ?? "—"],
              ["UAN", p.employee.uan ?? "—"],
              ["ESI number", p.employee.esiNumber ?? "—"],
              ["Days in month", String(p.monthDays)],
              ["Days paid", String(p.paidDays)],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-border/60 py-1">
                <dt className="text-subtle">{k}</dt>
                <dd className="text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-8 sm:grid-cols-2">
            <section aria-label="Earnings">
              <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-subtle">Earnings</h2>
              <table className="w-full">
                <tbody>
                  {p.earnings.map((e) => (
                    <Row key={e.code} label={e.label} value={money(e.earned)} />
                  ))}
                  {p.additions.map((a, i) => (
                    <Row key={`${a.code}-${i}`} label={a.label} value={money(a.amount)} />
                  ))}
                  <Row label="Total earnings" value={money(p.gross)} bold />
                </tbody>
              </table>
            </section>
            <section aria-label="Deductions">
              <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-subtle">Deductions</h2>
              <table className="w-full">
                <tbody>
                  {p.deductions.length === 0 && <Row label="None" value={money(0)} />}
                  {p.deductions.map((d, i) => (
                    <Row key={`${d.code}-${i}`} label={d.label} value={money(d.amount)} />
                  ))}
                  <Row label="Total deductions" value={money(p.totalDeductions)} bold />
                </tbody>
              </table>
            </section>
          </div>
          <div className="mt-6 flex items-center justify-between rounded-lg bg-primary-soft px-4 py-3">
            <span className="font-semibold">Net pay</span>
            <span className="text-lg font-semibold tabular-nums">{money(p.net)}</span>
          </div>
          {p.lopDays > 0 && (
            <p className="mt-3 text-xs text-subtle">
              {p.lopDays} day{p.lopDays === 1 ? "" : "s"} not paid this month. Earnings above are for {p.paidDays} paid days; a full month pays{" "}
              {money(p.earnings.reduce((t, e) => t + e.full, 0))}.
            </p>
          )}
          {p.employer.length > 0 && <p className="mt-3 text-xs text-subtle">Paid by the company on top of this: {p.employer.map((e) => `${e.label} ${money(e.amount)}`).join(", ")}.</p>}
          <p className="mt-8 text-center text-[11px] text-subtle">This is a computer-generated payslip and needs no signature.</p>
        </article>
      )}
    </div>
  );
}
