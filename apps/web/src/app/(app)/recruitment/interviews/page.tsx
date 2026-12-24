"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { MessagesSquare } from "lucide-react";
import type { InterviewDto } from "@peopleos/shared-types";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { FeedbackDialog, InterviewCard } from "@/components/recruitment/interview-parts";
import { Skeleton } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";

export default function MyInterviewsPage() {
  const [feedback, setFeedback] = useState<InterviewDto | null>(null);
  const q = useQuery({ queryKey: ["recruitment", "interviews"], queryFn: () => api.recruitment.myInterviews() });
  const waiting = q.data?.items.filter((x) => x.interview.can.feedback) ?? [];
  const rest = q.data?.items.filter((x) => !x.interview.can.feedback) ?? [];
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="My interviews" description="Interviews you are asked to take. Give your feedback after each one; you then see what your colleagues said." />
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-40 w-full" />
      ) : q.data.items.length === 0 ? (
        <EmptyState icon={MessagesSquare} title="No interviews for you" description="When someone asks you to interview a candidate, it shows up here." />
      ) : (
        <>
          {waiting.length > 0 && (
            <section aria-label="Waiting for your feedback" className="space-y-2">
              <h2 className="text-[13px] font-semibold">Waiting for your feedback ({waiting.length})</h2>
              <ul className="space-y-3">
                {waiting.map((x) => (
                  <li key={x.interview.id}>
                    <p className="mb-1 text-[13px]">
                      <Link href={`/recruitment/candidates/${x.candidate.id}`} className="font-medium text-primary hover:underline">
                        {x.candidate.name}
                      </Link>{" "}
                      <span className="text-subtle">for {x.candidate.job}</span>
                    </p>
                    <InterviewCard i={x.interview} onFeedback={setFeedback} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {rest.length > 0 && (
            <section aria-label="Other interviews" className="space-y-2">
              <h2 className="text-[13px] font-semibold">Everything else</h2>
              <ul className="space-y-3">
                {rest.map((x) => (
                  <li key={x.interview.id}>
                    <p className="mb-1 text-[13px]">
                      <Link href={`/recruitment/candidates/${x.candidate.id}`} className="font-medium text-primary hover:underline">
                        {x.candidate.name}
                      </Link>{" "}
                      <span className="text-subtle">for {x.candidate.job}</span>
                    </p>
                    <InterviewCard i={x.interview} onFeedback={setFeedback} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {feedback && <FeedbackDialog interview={feedback} onClose={() => setFeedback(null)} />}
    </div>
  );
}
