"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import { ErrorState } from "@/components/common/page";
import { Logo } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";

/** A letter on the company's letterhead. Print it, or save it as a PDF from the print window. */
export default function LetterPage() {
  const { id, key } = useParams<{ id: string; key: string }>();
  const q = useQuery({ queryKey: ["letter", id, key], queryFn: () => api.letters.forEmployee(id, key) });
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link href={`/employees/${id}`} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
          <ArrowLeft className="size-3.5" aria-hidden /> Back to the profile
        </Link>
        <Button onClick={() => window.print()} disabled={!q.data}>
          <Printer /> Print or save as PDF
        </Button>
      </div>
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-[32rem] w-full" />
      ) : (
        <article aria-label={q.data.title} className="rounded-xl border border-border bg-white p-10 text-[14px] leading-7 text-[#1C1A4F] shadow-card print:rounded-none print:border-0 print:p-0 print:shadow-none">
          <header className="mb-8 flex items-center justify-between border-b-2 border-primary pb-4">
            <Logo />
            <p className="text-right text-xs text-subtle">
              {q.data.issuedOn}
              <br />
              Ref: {q.data.employee.employeeCode}
            </p>
          </header>
          <h1 className="mb-6 text-lg font-semibold">{q.data.title}</h1>
          <div className="space-y-4">
            {q.data.paragraphs.map((p, i) => (
              <p key={i} className="whitespace-pre-line">
                {p}
              </p>
            ))}
          </div>
        </article>
      )}
    </div>
  );
}