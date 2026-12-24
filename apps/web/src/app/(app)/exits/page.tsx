"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { SeparationDto } from "@peopleos/shared-types";
import { longDate } from "@/components/attendance/format";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { EmployeeAvatar } from "@/components/employees/employee-avatar";
import { ErrorState, PageHeader } from "@/components/common/page";
import { SEPARATION_STATUS, SEPARATION_TYPE_LABEL } from "@/components/lifecycle/exit-meta";
import { StartExitDialog } from "@/components/lifecycle/start-exit-dialog";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 15;

/** The checklist, what is left to settle, and the button that closes the exit. */
function ManageDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["separations", "summary", id], queryFn: () => api.separations.summary(id) });
  const [note, setNote] = useState("");
  const [force, setForce] = useState(false);
  const [error, setError] = useState("");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["separations"] });
    void qc.invalidateQueries({ queryKey: ["employees"] });
    void qc.invalidateQueries({ queryKey: ["employee"] });
  };
  const toggle = useMutation({
    mutationFn: (v: { key: string; done: boolean }) => api.separations.toggle(id, v.key, { done: v.done }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const complete = useMutation({
    mutationFn: () => api.separations.complete(id, { force, settlementNote: note }),
    onSuccess: () => {
      toast.success("Exit closed. Their sign-in is switched off.");
      refresh();
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const cancel = useMutation({
    mutationFn: () => api.separations.cancel(id),
    onSuccess: () => {
      toast.success("Exit called off. They are an active employee again.");
      refresh();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const s = q.data?.separation;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{s ? `${s.employee.name}: ${SEPARATION_TYPE_LABEL[s.type].toLowerCase()}` : "Exit"}</DialogTitle>
          <DialogDescription>{s ? `Last working day ${longDate(s.lastWorkingDate)}. Tick each formality as it is done, then close the exit.` : "Loading…"}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          {q.isError ? (
            <ErrorState message={errorMessage(q.error)} />
          ) : !q.data || !s ? (
            <p className="text-[13px] text-muted">Loading…</p>
          ) : (
            <>
              <section aria-label="Exit checklist">
                <h3 className="mb-2 text-[13px] font-semibold">Checklist</h3>
                <ul className="space-y-1.5">
                  {s.checklist.map((c) => (
                    <li key={c.key}>
                      <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1 text-[13px] hover:bg-surface-muted">
                        <input type="checkbox" className="size-4 accent-primary" checked={c.done} disabled={toggle.isPending || !s.can.manage} onChange={(e) => toggle.mutate({ key: c.key, done: e.target.checked })} />
                        <span className={cn(c.done && "text-muted line-through")}>{c.label}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
              <section aria-label="To settle" className="rounded-lg bg-surface-muted p-3 text-[13px]">
                <h3 className="mb-1.5 font-semibold">To settle</h3>
                {q.data.leaveBalances.length ? (
                  <ul className="mb-1.5 list-disc pl-5">
                    {q.data.leaveBalances.map((b) => (
                      <li key={b.leaveType}>
                        {b.leaveType}: {b.balance} day{b.balance === 1 ? "" : "s"} left{b.encashable ? " (can be encashed)" : ""}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mb-1.5 text-muted">No leave balance left.</p>
                )}
                <p className="text-muted">
                  {q.data.pendingRequests} request{q.data.pendingRequests === 1 ? "" : "s"} still waiting (they are cancelled when you close the exit). {q.data.activeReports} active {q.data.activeReports === 1 ? "person reports" : "people report"} to them.
                </p>
                {q.data.activeReports > 0 && <p className="mt-1 text-danger">Move their team to another manager first, or the exit cannot be closed.</p>}
              </section>
              {s.can.manage && (
                <>
                  <Field label="Settlement note" htmlFor="e-note" help="For example how the final settlement was paid. Kept with the exit.">
                    <Textarea id="e-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
                  </Field>
                  <label className="flex items-center gap-2 text-[13px] text-muted">
                    <input type="checkbox" className="size-4 accent-primary" checked={force} onChange={(e) => setForce(e.target.checked)} />
                    Close even if the checklist is not finished or the last working day has not come
                  </label>
                </>
              )}
              {error && (
                <p role="alert" className="text-[13px] text-danger">
                  {error}
                </p>
              )}
            </>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Close window
          </Button>
          {s?.can.manage && (
            <>
              <Button variant="ghost" loading={cancel.isPending} onClick={() => cancel.mutate()}>
                Call off the exit
              </Button>
              <Button variant="danger" loading={complete.isPending} onClick={() => (setError(""), complete.mutate())}>
                Close the exit
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function ExitsPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState("APPROVED");
  const [pageNo, setPageNo] = useState(1);
  const [starting, setStarting] = useState(false);
  const [managing, setManaging] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["separations", "list", status, pageNo], queryFn: () => api.separations.list({ status: status || undefined, page: pageNo, pageSize: PAGE_SIZE }), placeholderData: (p) => p });
  if (!can("employee:archive")) return <PageHeader title="Exits" description="You do not have permission to manage exits." />;

  const columns: Column<SeparationDto>[] = [
    {
      key: "who",
      header: "Employee",
      cell: (r) => (
        <div className="flex items-center gap-3">
          <EmployeeAvatar id={r.employee.id} name={r.employee.name} hasPhoto={r.employee.hasPhoto} />
          <div className="min-w-0">
            <Link href={`/employees/${r.employee.id}`} className="block truncate font-medium hover:text-primary hover:underline">
              {r.employee.name}
            </Link>
            <div className="text-xs text-subtle">{[r.employee.employeeCode, r.employee.designation, r.employee.centre].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
      ),
    },
    { key: "type", header: "Kind", hideOnMobile: true, cell: (r) => SEPARATION_TYPE_LABEL[r.type] },
    {
      key: "last",
      header: "Last working day",
      cell: (r) => (
        <div>
          <div>{longDate(r.lastWorkingDate)}</div>
          {r.status === "APPROVED" && <div className={cn("text-xs", r.daysLeft < 0 ? "text-danger" : "text-subtle")}>{r.daysLeft < 0 ? `${-r.daysLeft} day${r.daysLeft === -1 ? "" : "s"} ago, ready to close` : r.daysLeft === 0 ? "today" : `in ${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"}`}</div>}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (r) => (
        <div>
          <Badge tone={SEPARATION_STATUS[r.status].tone}>{SEPARATION_STATUS[r.status].label}</Badge>
          {r.status === "APPROVED" && (
            <div className="mt-1 text-xs text-subtle">
              {r.checklist.filter((c) => c.done).length} of {r.checklist.length} done
            </div>
          )}
        </div>
      ),
    },
    {
      key: "act",
      header: "",
      className: "w-32",
      cell: (r) =>
        r.status === "APPROVED" || r.status === "COMPLETED" ? (
          <Button size="sm" variant="secondary" onClick={() => setManaging(r.id)}>
            {r.status === "APPROVED" ? "Manage" : "View"}
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title="Exits"
        description="People who are leaving: serving notice, waiting for approval, or already gone."
        actions={
          <Button onClick={() => setStarting(true)}>
            <Plus /> Start an exit
          </Button>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPageNo(1);
            }}
            aria-label="Filter by status"
            className="max-w-56"
          >
            <option value="APPROVED">Serving notice</option>
            <option value="PENDING">Waiting for approval</option>
            <option value="COMPLETED">Left</option>
            <option value="REJECTED">Not accepted</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="">All</option>
          </Select>
        </div>
        {list.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={list.data?.items} loading={list.isLoading} page={pageNo} pageSize={PAGE_SIZE} total={list.data?.total} onPageChange={setPageNo} empty={<DefaultEmpty title="Nobody here" description="No exits with this status." />} />
        )}
      </Card>
      {starting && <StartExitDialog onClose={() => setStarting(false)} />}
      {managing && <ManageDialog id={managing} onClose={() => setManaging(null)} />}
    </>
  );
}