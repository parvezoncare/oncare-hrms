"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { TicketListItemDto } from "@peopleos/shared-types";
import { ticketInputSchema } from "@peopleos/validation";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { CATEGORY, PRIORITY, TicketBadges } from "@/components/helpdesk/helpdesk-meta";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

const PAGE_SIZE = 10;

function NewTicketDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [v, setV] = useState({ subject: "", description: "", category: "HR_QUERY", priority: "MEDIUM" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  const save = useMutation({
    mutationFn: () => {
      const parsed = ticketInputSchema.safeParse(v);
      if (!parsed.success) {
        const found: Record<string, string> = {};
        for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
        setErrors(found);
        throw new Error("");
      }
      setErrors({});
      return api.helpdesk.create(v);
    },
    onSuccess: (t) => {
      toast.success(`Ticket #${t.number} raised`);
      void qc.invalidateQueries({ queryKey: ["helpdesk"] });
      onClose();
      router.push(`/helpdesk/${t.id}`);
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <DialogHeader>
            <DialogTitle>Raise a ticket</DialogTitle>
            <DialogDescription>Tell us what you need. Someone from HR or support will reply here.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Subject" htmlFor="tk-subject" required error={errors.subject}>
              <Input id="tk-subject" value={v.subject} maxLength={120} onChange={(e) => set("subject", e.target.value)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="About" htmlFor="tk-cat">
                <Select id="tk-cat" value={v.category} onChange={(e) => set("category", e.target.value)}>
                  {Object.entries(CATEGORY).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </Select>
              </Field>
              <Field label="How urgent" htmlFor="tk-prio" help="Urgent tickets are answered within 4 hours.">
                <Select id="tk-prio" value={v.priority} onChange={(e) => set("priority", e.target.value)}>
                  {Object.entries(PRIORITY).map(([k, p]) => (
                    <option key={k} value={k}>{p.label}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Details" htmlFor="tk-desc" required error={errors.description}>
              <Textarea id="tk-desc" rows={5} value={v.description} onChange={(e) => set("description", e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={save.isPending}>Send ticket</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function MyTicketsPage() {
  const router = useRouter();
  const [group, setGroup] = useState("");
  const [pageNo, setPageNo] = useState(1);
  const [raising, setRaising] = useState(false);
  const params = { group: group || undefined, page: pageNo, pageSize: PAGE_SIZE };
  const q = useQuery({ queryKey: ["helpdesk", "mine", params], queryFn: () => api.helpdesk.mine(params), placeholderData: (p) => p });
  const columns: Column<TicketListItemDto>[] = [
    { key: "no", header: "#", className: "w-20", cell: (t) => <span className="tabular-nums text-subtle">#{t.number}</span> },
    {
      key: "subject",
      header: "Ticket",
      cell: (t) => (
        <div>
          <div className="font-medium">{t.subject}</div>
          <div className="text-xs text-subtle">
            {CATEGORY[t.category]} · {t.replies} repl{t.replies === 1 ? "y" : "ies"}
          </div>
        </div>
      ),
    },
    { key: "status", header: "Status", cell: (t) => <TicketBadges t={t} /> },
    { key: "who", header: "With", hideOnMobile: true, cell: (t) => t.assignee?.name ?? <span className="text-subtle">Not taken yet</span> },
    { key: "upd", header: "Updated", hideOnMobile: true, cell: (t) => formatDateTime(t.updatedAt) },
  ];
  return (
    <>
      <PageHeader
        title="My tickets"
        description="Questions and problems you have raised, and the replies."
        actions={
          <Button onClick={() => setRaising(true)}>
            <Plus /> Raise a ticket
          </Button>
        }
      />
      <Card>
        <div className="flex gap-1 border-b border-border p-4" role="group" aria-label="Show">
          {([["", "All"], ["open", "Open"], ["done", "Resolved or closed"]] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={group === k}
              onClick={() => {
                setGroup(k);
                setPageNo(1);
              }}
              className={`rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors ${group === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface hover:border-primary/40"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {q.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={q.data?.items} loading={q.isLoading} page={pageNo} pageSize={PAGE_SIZE} total={q.data?.total} onPageChange={setPageNo} onRowClick={(t) => router.push(`/helpdesk/${t.id}`)} empty={<DefaultEmpty title="No tickets" description="Raise one when you need help from HR or support." />} />
        )}
      </Card>
      {raising && <NewTicketDialog onClose={() => setRaising(false)} />}
    </>
  );
}
