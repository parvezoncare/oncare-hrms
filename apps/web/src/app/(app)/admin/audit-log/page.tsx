"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ScrollText, Search } from "lucide-react";
import type { AuditLogDto } from "@peopleos/shared-types";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useDebounced } from "@/lib/hooks";
import { describeUserAgent, formatDateTime } from "@/lib/utils";

const PAGE_SIZE = 25;

const toneFor = (action: string): "success" | "danger" | "warning" | "info" | "neutral" =>
  /locked|reuse|disable|deactivate|delete|revoked|reset/.test(action) ? "warning" : /create|enable|activate/.test(action) ? "success" : /update|changed|replaced/.test(action) ? "info" : "neutral";

export default function AuditLogPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AuditLogDto | null>(null);
  const debounced = useDebounced(search);
  const params = { page, pageSize: PAGE_SIZE, search: debounced || undefined };
  const q = useQuery({ queryKey: ["audit", params], queryFn: () => api.audit.list(params), placeholderData: (p) => p });

  const columns: Column<AuditLogDto>[] = [
    { key: "when", header: "When", cell: (l) => <time dateTime={l.createdAt} className="whitespace-nowrap text-muted">{formatDateTime(l.createdAt)}</time> },
    { key: "actor", header: "Actor", cell: (l) => l.actorEmail ?? <span className="text-subtle">System</span> },
    { key: "action", header: "Action", cell: (l) => <Badge tone={toneFor(l.action)}>{l.action}</Badge> },
    { key: "entity", header: "Record", hideOnMobile: true, cell: (l) => <span className="text-muted">{l.entityType}</span> },
    { key: "ip", header: "IP address", hideOnMobile: true, cell: (l) => <span className="font-mono text-xs text-muted">{l.ipAddress ?? "—"}</span> },
  ];

  return (
    <>
      <PageHeader title="Audit log" description="A tamper-evident record of administrative and security events. Entries cannot be edited or deleted." />
      <Card>
        <div className="border-b border-border p-4">
          <div className="relative sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by actor or action…"
              className="pl-9"
              aria-label="Search audit log"
            />
          </div>
        </div>
        {q.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={q.data?.items}
            loading={q.isLoading}
            page={page}
            pageSize={PAGE_SIZE}
            total={q.data?.total}
            onPageChange={setPage}
            onRowClick={setSelected}
            empty={<DefaultEmpty title={debounced ? "No matching events" : "No events recorded yet"} description={debounced ? "Try a different search." : "Administrative changes will appear here."} />}
          />
        )}
      </Card>

      {selected && (
        <Dialog open onOpenChange={(o) => !o && setSelected(null)}>
          <DialogContent size="lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ScrollText className="size-4 text-subtle" aria-hidden /> {selected.action}
              </DialogTitle>
              <DialogDescription>{formatDateTime(selected.createdAt)}</DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-4 text-[13px]">
              <dl className="grid grid-cols-[7rem_1fr] gap-y-2">
                <dt className="text-subtle">Actor</dt>
                <dd>{selected.actorEmail ?? "System"}</dd>
                <dt className="text-subtle">Record</dt>
                <dd>
                  {selected.entityType}
                  {selected.entityId && <span className="ml-2 font-mono text-xs text-subtle">{selected.entityId}</span>}
                </dd>
                <dt className="text-subtle">Device</dt>
                <dd>
                  {describeUserAgent(selected.userAgent)} · <span className="font-mono text-xs">{selected.ipAddress ?? "unknown IP"}</span>
                </dd>
                <dt className="text-subtle">Request ID</dt>
                <dd className="font-mono text-xs">{selected.requestId ?? "—"}</dd>
              </dl>
              {selected.changes != null && (
                <div>
                  <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-subtle">Changes</p>
                  <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-surface-muted p-3 font-mono text-xs leading-relaxed">{JSON.stringify(selected.changes, null, 2)}</pre>
                </div>
              )}
            </DialogBody>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
