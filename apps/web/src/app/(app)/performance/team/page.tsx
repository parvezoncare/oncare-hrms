"use client";

import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Rating, StatusBadge } from "@/components/performance/performance-meta";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";
import type { PerformanceReviewListItemDto } from "@peopleos/shared-types";

export default function TeamReviewsPage() {
  const router = useRouter();
  const q = useQuery({ queryKey: ["performance", "team"], queryFn: () => api.performance.team() });
  const columns: Column<PerformanceReviewListItemDto>[] = [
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
    { key: "cycle", header: "Cycle", hideOnMobile: true, cell: (r) => r.cycle.name },
    { key: "status", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
    { key: "goals", header: "Goals", hideOnMobile: true, cell: (r) => r.goals },
    { key: "rating", header: "Final rating", hideOnMobile: true, cell: (r) => <Rating value={r.finalRating} /> },
    {
      key: "act",
      header: "",
      className: "w-32",
      cell: (r) => (
        <Button size="sm" variant={r.status === "MANAGER_PENDING" ? "primary" : "secondary"} aria-label={`${r.status === "MANAGER_PENDING" ? "Review" : "Open"} ${r.employee.name}'s review`} onClick={() => router.push(`/performance/reviews/${r.id}`)}>
          {r.status === "MANAGER_PENDING" ? "Review" : "Open"}
        </Button>
      ),
    },
  ];
  return (
    <>
      <PageHeader title="Team reviews" description="Reviews of the people who report to you. Those waiting for you come first." />
      <Card>
        {q.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={q.data?.items} loading={q.isLoading} empty={<DefaultEmpty title="No reviews for you yet" description="When a review cycle starts, your reports' reviews show up here." />} />
        )}
      </Card>
    </>
  );
}
