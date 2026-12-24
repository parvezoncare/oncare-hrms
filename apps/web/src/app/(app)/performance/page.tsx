"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Target } from "lucide-react";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { Rating, StatusBadge } from "@/components/performance/performance-meta";
import { Card, Skeleton } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";

export default function MyReviewsPage() {
  const q = useQuery({ queryKey: ["performance", "mine"], queryFn: () => api.performance.mine() });
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="My reviews" description="Your goals and reviews, one for each review cycle." />
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-40 w-full" />
      ) : q.data.items.length === 0 ? (
        <EmptyState icon={Target} title="No review yet" description="When HR starts a review cycle, your review appears here and you set your goals." />
      ) : (
        <Card>
          <ul className="divide-y divide-border" aria-label="Reviews">
            {q.data.items.map((r) => (
              <li key={r.id}>
                <Link href={`/performance/reviews/${r.id}`} className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-surface-muted/50">
                  <div>
                    <p className="font-medium">{r.cycle.name}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-subtle">
                      <StatusBadge status={r.status} />
                      <span>{r.goals} goal{r.goals === 1 ? "" : "s"}</span>
                      {r.manager && <span>Manager: {r.manager}</span>}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {r.finalRating !== null && (
                      <span className="text-[13px]">
                        <Rating value={r.finalRating} />
                      </span>
                    )}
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
