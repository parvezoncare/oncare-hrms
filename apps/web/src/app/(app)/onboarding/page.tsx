"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ListChecks } from "lucide-react";
import { longDate } from "@/components/attendance/format";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { Checklist, ProgressBar } from "@/components/onboarding/checklist";
import { Badge, Card, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";

export default function MyOnboardingPage() {
  const mine = useQuery({ queryKey: ["onboarding", "me"], queryFn: () => api.onboarding.mine() });
  const team = useQuery({ queryKey: ["onboarding", "team"], queryFn: () => api.onboarding.team() });
  const item = mine.data?.item;
  const people = team.data?.items ?? [];
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="My onboarding" description="Your first weeks: what to do, and what others are doing for you." />
      {mine.isError ? (
        <ErrorState message={errorMessage(mine.error)} onRetry={() => void mine.refetch()} />
      ) : !mine.data ? (
        <Skeleton className="h-40 w-full" />
      ) : item ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>{item.templateName}</CardTitle>
                <CardDescription>Joined {longDate(item.joiningDate)}</CardDescription>
              </div>
              <Badge tone={item.status === "COMPLETED" ? "success" : "info"}>{item.status === "COMPLETED" ? "Complete" : "In progress"}</Badge>
            </div>
            <ProgressBar done={item.progress.done} total={item.progress.total} className="mt-3" />
          </CardHeader>
          <Checklist onboarding={item} queryKey={["onboarding", "me"]} />
        </Card>
      ) : people.length === 0 ? (
        <EmptyState icon={ListChecks} title="No onboarding for you" description="When HR starts an onboarding checklist for you, or for someone who reports to you, it shows up here." />
      ) : null}
      {people.length > 0 && (
        <section aria-label="New joiners in your team" className="space-y-2">
          <h2 className="text-[13px] font-semibold">New joiners in your team</h2>
          <Card>
            <ul className="divide-y divide-border">
              {people.map((p) => (
                <li key={p.id}>
                  <Link href={`/onboarding/${p.id}`} className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-surface-muted/50">
                    <div className="min-w-0">
                      <p className="font-medium">{p.employee.name}</p>
                      <p className="text-xs text-subtle">
                        {[p.employee.employeeCode, p.employee.centre].filter(Boolean).join(" · ")} · joined {longDate(p.joiningDate)}
                      </p>
                    </div>
                    <div className="w-40">
                      <ProgressBar done={p.progress.done} total={p.progress.total} />
                      {p.progress.overdue > 0 && <p className="text-right text-xs font-medium text-danger">{p.progress.overdue} overdue</p>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}