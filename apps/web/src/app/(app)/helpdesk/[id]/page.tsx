"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Lock } from "lucide-react";
import { toast } from "sonner";
import type { TicketDto } from "@peopleos/shared-types";
import { ErrorState, PageHeader } from "@/components/common/page";
import { CATEGORY, TicketBadges } from "@/components/helpdesk/helpdesk-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn, formatDateTime } from "@/lib/utils";

export default function TicketPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const qc = useQueryClient();
  const key = ["helpdesk", "one", id];
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const q = useQuery({ queryKey: key, queryFn: () => api.helpdesk.get(id) });
  const t = q.data;
  const agent = can("helpdesk:manage");
  const agents = useQuery({ queryKey: ["helpdesk", "agents"], queryFn: () => api.helpdesk.agents(), enabled: agent });
  const update = (next: TicketDto) => {
    qc.setQueryData(key, next);
    void qc.invalidateQueries({ queryKey: ["helpdesk", "queue"] });
    void qc.invalidateQueries({ queryKey: ["helpdesk", "mine"] });
    void qc.invalidateQueries({ queryKey: ["helpdesk", "summary"] });
  };
  const send = useMutation({
    mutationFn: () => api.helpdesk.comment(id, { body, internal }),
    onSuccess: (next) => {
      setBody("");
      update(next);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const status = useMutation({ mutationFn: (s: string) => api.helpdesk.setStatus(id, s), onSuccess: update, onError: (e) => toast.error(errorMessage(e)) });
  const reopen = useMutation({ mutationFn: () => api.helpdesk.reopen(id), onSuccess: update, onError: (e) => toast.error(errorMessage(e)) });
  const assign = useMutation({ mutationFn: (userId: string | null) => api.helpdesk.assign(id, userId), onSuccess: update, onError: (e) => toast.error(errorMessage(e)) });

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={agent ? "/helpdesk/queue" : "/helpdesk"} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> Back
      </Link>
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !t ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <PageHeader title={`#${t.number} ${t.subject}`} description={`${t.requester.name}${t.requester.employeeCode ? ` (${t.requester.employeeCode})` : ""} · ${CATEGORY[t.category]} · raised ${formatDateTime(t.createdAt)}`} actions={<TicketBadges t={t} />} />

          {t.can.manage && (
            <Card className="flex flex-wrap items-end gap-3 p-4">
              <Field label="Assigned to" htmlFor="tk-assignee">
                <Select id="tk-assignee" className="w-52" value={t.assignee?.userId ?? ""} disabled={assign.isPending} onChange={(e) => assign.mutate(e.target.value || null)}>
                  <option value="">Nobody</option>
                  {(agents.data?.items ?? []).map((a) => (
                    <option key={a.userId} value={a.userId}>{a.name}</option>
                  ))}
                </Select>
              </Field>
              {t.status !== "CLOSED" && (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Change status">
                  {t.status !== "IN_PROGRESS" && <Button variant="secondary" size="sm" loading={status.isPending} onClick={() => status.mutate("IN_PROGRESS")}>In progress</Button>}
                  {t.status !== "WAITING" && <Button variant="secondary" size="sm" loading={status.isPending} onClick={() => status.mutate("WAITING")}>Waiting for the requester</Button>}
                  {t.status !== "RESOLVED" && <Button size="sm" loading={status.isPending} onClick={() => status.mutate("RESOLVED")}>Mark resolved</Button>}
                </div>
              )}
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>What was asked</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-line text-[14px]">{t.description}</p>
            </CardContent>
          </Card>

          <section aria-label="Conversation" className="space-y-3">
            {t.comments.map((c) => (
              <Card key={c.id} className={cn("p-4", c.internal && "border-warning/40 bg-warning-soft/40")}>
                <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium">
                  {c.author}
                  {c.authorIsAgent && <Badge tone="info">Support</Badge>}
                  {c.internal && (
                    <Badge tone="warning">
                      <Lock className="size-3" aria-hidden /> Internal note
                    </Badge>
                  )}
                  <span className="font-normal text-subtle">{formatDateTime(c.at)}</span>
                </p>
                <p className="mt-1.5 whitespace-pre-line text-[14px]">{c.body}</p>
              </Card>
            ))}
            {t.comments.length === 0 && <p className="text-[13px] text-muted">No replies yet.</p>}
          </section>

          {t.can.comment && (
            <Card className="space-y-3 p-4">
              <Field label={internal ? "Internal note (the requester cannot see this)" : "Your reply"} htmlFor="tk-reply">
                <Textarea id="tk-reply" rows={4} value={body} onChange={(e) => setBody(e.target.value)} />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <Button loading={send.isPending} disabled={!body.trim()} onClick={() => send.mutate()}>
                  {internal ? "Add note" : "Send reply"}
                </Button>
                {t.can.internalNote && (
                  <label className="flex items-center gap-1.5 text-[13px]">
                    <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note
                  </label>
                )}
                {t.can.close && !t.can.manage && (
                  <Button variant="secondary" className="ml-auto" loading={status.isPending} onClick={() => status.mutate("CLOSED")}>
                    Close this ticket
                  </Button>
                )}
              </div>
            </Card>
          )}
          {t.can.reopen && (
            <Button variant="secondary" loading={reopen.isPending} onClick={() => reopen.mutate()}>
              Reopen this ticket
            </Button>
          )}
          {t.can.manage && t.status === "RESOLVED" && (
            <Button variant="secondary" loading={status.isPending} onClick={() => status.mutate("CLOSED")}>
              Close it
            </Button>
          )}
        </>
      )}
    </div>
  );
}
