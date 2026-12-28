"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { longDate } from "@/components/attendance/format";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Checklist, ProgressBar } from "@/components/onboarding/checklist";
import { Badge, Card, CardHeader, Skeleton } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";

export default function OnboardingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const key = ["onboarding", "one", id];
  const q = useQuery({ queryKey: key, queryFn: () => api.onboarding.get(id) });
  const o = q.data;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={o?.canManage ? "/onboarding/all" : "/onboarding"} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> Back
      </Link>
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !o ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <PageHeader
            title={o.employee.name}
            description={`${[o.employee.employeeCode, o.employee.designation, o.employee.centre].filter(Boolean).join(" · ")}. ${o.templateName}, joined ${longDate(o.joiningDate)}.`}
            actions={<Badge tone={o.status === "COMPLETED" ? "success" : "info"}>{o.status === "COMPLETED" ? "Complete" : "In progress"}</Badge>}
          />
          <Card>
            <CardHeader>
              <ProgressBar done={o.progress.done} total={o.progress.total} />
              {o.progress.overdue > 0 && <p className="mt-1 text-xs font-medium text-danger">{o.progress.overdue} overdue</p>}
            </CardHeader>
            <Checklist onboarding={o} queryKey={key} />
          </Card>
        </>
      )}
    </div>
  );
}