"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Package } from "lucide-react";
import { toast } from "sonner";
import { CATEGORY, CONDITION } from "@/components/assets/asset-meta";
import { EmptyState, ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, Skeleton } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

export default function MyAssetsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["assets", "mine"], queryFn: () => api.assets.mine() });
  const ack = useMutation({
    mutationFn: (id: string) => api.assets.acknowledge(id),
    onSuccess: () => {
      toast.success("Thank you, noted that you have it");
      void qc.invalidateQueries({ queryKey: ["assets", "mine"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="My assets" description="What the organisation has given you. Confirm each one when you receive it, and hand it back when you leave." />
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton className="h-32 w-full" />
      ) : q.data.items.length === 0 ? (
        <EmptyState icon={Package} title="Nothing assigned to you" description="Laptops, phones, ID cards and uniforms given to you show up here." />
      ) : (
        <Card>
          <ul className="divide-y divide-border" aria-label="Assets">
            {q.data.items.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <p className="font-medium">{a.name}</p>
                  <p className="text-xs text-subtle">
                    {[a.assetTag, CATEGORY[a.category], a.serialNumber, CONDITION[a.condition]].filter(Boolean).join(" · ")}
                    {a.assignedAt ? ` · given ${formatDateTime(a.assignedAt)}` : ""}
                  </p>
                </div>
                {a.acknowledgedAt ? (
                  <Badge tone="success">Received</Badge>
                ) : (
                  <Button size="sm" loading={ack.isPending && ack.variables === a.id} aria-label={`Confirm you received ${a.name}`} onClick={() => ack.mutate(a.id)}>
                    I have received it
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
