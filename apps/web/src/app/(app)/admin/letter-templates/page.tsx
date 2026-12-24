"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { LetterTemplateDto } from "@peopleos/shared-types";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

function Template({ t }: { t: LetterTemplateDto }) {
  const qc = useQueryClient();
  const [body, setBody] = useState(t.body);
  useEffect(() => setBody(t.body), [t.body]);
  const done = () => void qc.invalidateQueries({ queryKey: ["letter-templates"] });
  const save = useMutation({
    mutationFn: () => api.letters.save(t.key, { body }),
    onSuccess: () => {
      toast.success(`${t.name} saved`);
      done();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const reset = useMutation({
    mutationFn: () => api.letters.reset(t.key),
    onSuccess: () => {
      toast.success(`${t.name} is back to the standard wording`);
      done();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{t.name}</CardTitle>
          {t.isCustom ? <Badge tone="info">Reworded</Badge> : <Badge tone="neutral">Standard wording</Badge>}
        </div>
        <CardDescription>A blank line starts a new paragraph.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Textarea aria-label={`${t.name} wording`} rows={12} value={body} onChange={(e) => setBody(e.target.value)} className="font-mono text-[12.5px] leading-6" />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={body === t.body} loading={save.isPending} onClick={() => save.mutate()}>
            Save wording
          </Button>
          {t.isCustom && (
            <Button size="sm" variant="ghost" loading={reset.isPending} onClick={() => reset.mutate()}>
              Back to standard wording
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default function LetterTemplatesPage() {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ["letter-templates"], queryFn: () => api.letters.templates() });
  if (!can("organization:manage")) return <PageHeader title="Letter templates" description="You do not have permission to change letter wording." />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Letter templates" description="The wording of the letters HR gives employees. Write a name in double braces and it is replaced with that employee's own detail." />
      {q.data && (
        <p className="rounded-lg border border-border bg-surface-muted/50 p-3 text-[13px] text-muted">
          Names you can use: {q.data.items[0]?.placeholders.map((p) => <code key={p} className="mr-1.5 rounded bg-surface px-1 py-0.5 font-mono text-xs">{`{{${p}}}`}</code>)}
        </p>
      )}
      {q.isError ? <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} /> : !q.data ? <Skeleton className="h-64 w-full" /> : q.data.items.map((t) => <Template key={t.key} t={t} />)}
    </div>
  );
}