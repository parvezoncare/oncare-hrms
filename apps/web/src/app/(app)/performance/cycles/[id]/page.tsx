"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import type { PerformanceReviewListItemDto, PerformanceReviewStatus } from "@peopleos/shared-types";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { REVIEW_STATUS, Rating, StatusBadge } from "@/components/performance/performance-meta";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const PAGE_SIZE = 20;

export default function CycleReviewsPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState<PerformanceReviewStatus | "">("");
  const [search, setSearch] = useState("");
  const [pageNo, setPageNo] = useState(1);
  const params = { status: status || undefined, search: search || undefined, page: pageNo, pageSize: PAGE_SIZE };
  const list = useQuery({ queryKey: ["performance", "cycle", id, params], queryFn: () => api.performance.cycleReviews(id, params), placeholderData: (p) => p, enabled: can("performance:manage") });
  const cycles = useQuery({ queryKey: ["performance", "cycles"], queryFn: () => api.performance.cycles(), enabled: can("performance:manage") });
  const cycle = cycles.data?.items.find((c) => c.id === id);
  if (!can("performance:manage")) return <PageHeader title="Reviews" description="You do not have permission to see every review." />;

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
    { key: "mgr", header: "Reviewer", hideOnMobile: true, cell: (r) => r.manager ?? <span className="text-subtle">HR (no manager)</span> },
    { key: "status", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
    { key: "goals", header: "Goals", hideOnMobile: true, cell: (r) => r.goals },
    { key: "final", header: "Final rating", hideOnMobile: true, cell: (r) => <Rating value={r.finalRating} /> },
  ];

  return (
    <div className="space-y-4">
      <Link href="/performance/cycles" className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> All review cycles
      </Link>
      <PageHeader title={cycle?.name ?? "Reviews"} description={cycle ? `${cycle.counts.completed} of ${cycle.counts.total} done. ${cycle.counts.managerPending} are with managers and ${cycle.counts.selfPending} have not submitted a self review.` : undefined} />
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
            aria-label="Status"
            className="max-w-56"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as PerformanceReviewStatus | "");
              setPageNo(1);
            }}
          >
            <option value="">Every status</option>
            {(Object.keys(REVIEW_STATUS) as PerformanceReviewStatus[]).map((s) => (
              <option key={s} value={s}>
                {REVIEW_STATUS[s].label}
              </option>
            ))}
          </Select>
        </div>
        {list.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={list.data?.items} loading={list.isLoading} page={pageNo} pageSize={PAGE_SIZE} total={list.data?.total} onPageChange={setPageNo} onRowClick={(r) => router.push(`/performance/reviews/${r.id}`)} empty={<DefaultEmpty title="No reviews found" description="Try a different search or status." />} />
        )}
      </Card>
    </div>
  );
}
