"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { OnboardingListItemDto } from "@peopleos/shared-types";
import { longDate } from "@/components/attendance/format";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { ProgressBar } from "@/components/onboarding/checklist";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const PAGE_SIZE = 15;

function StartDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const candidates = useQuery({ queryKey: ["onboarding", "candidates"], queryFn: () => api.onboarding.candidates() });
  const templates = useQuery({ queryKey: ["onboarding", "templates"], queryFn: () => api.onboarding.templates() });
  const [employeeId, setEmployeeId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const active = (templates.data?.items ?? []).filter((t) => t.isActive);
  const tpl = templateId || active[0]?.id || "";
  const start = useMutation({
    mutationFn: () => {
      if (!employeeId) throw new Error("Choose who is joining.");
      return api.onboarding.start({ employeeId, templateId: tpl });
    },
    onSuccess: (o) => {
      toast.success(`Onboarding started for ${o.employee.name}`);
      void qc.invalidateQueries({ queryKey: ["onboarding"] });
      onClose();
      router.push(`/onboarding/${o.id}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            start.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>Start onboarding</DialogTitle>
            <DialogDescription>Shows people who joined in the last 60 days, or have not joined yet, and have no checklist. Their tasks go to them, their manager and the team.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Who is joining" htmlFor="o-emp" required>
              <Select id="o-emp" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                <option value="">Choose…</option>
                {(candidates.data?.items ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.employeeCode}){c.joiningDate ? `, joins ${c.joiningDate}` : ""}
                  </option>
                ))}
              </Select>
            </Field>
            {candidates.data && candidates.data.items.length === 0 && <p className="text-[13px] text-muted">Nobody is waiting. Add the person as an employee first, or they may already have a checklist.</p>}
            <Field required label="Checklist" htmlFor="o-tpl">
              <Select id="o-tpl" value={tpl} onChange={(e) => setTemplateId(e.target.value)}>
                {active.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.tasks.length} tasks)
                  </option>
                ))}
              </Select>
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={start.isPending} disabled={!tpl}>
              Start
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AllOnboardingPage() {
  const { can } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [pageNo, setPageNo] = useState(1);
  const [starting, setStarting] = useState(false);
  const params = { status: status || undefined, search: search || undefined, page: pageNo, pageSize: PAGE_SIZE };
  const q = useQuery({ queryKey: ["onboarding", "list", params], queryFn: () => api.onboarding.list(params), placeholderData: (p) => p, enabled: can("onboarding:manage") });
  if (!can("onboarding:manage")) return <PageHeader title="All onboarding" description="You do not have permission to manage onboarding." />;

  const columns: Column<OnboardingListItemDto>[] = [
    {
      key: "who",
      header: "Employee",
      cell: (o) => (
        <div>
          <div className="font-medium">{o.employee.name}</div>
          <div className="text-xs text-subtle">{[o.employee.employeeCode, o.employee.centre].filter(Boolean).join(" · ")}</div>
        </div>
      ),
    },
    { key: "joined", header: "Joined", hideOnMobile: true, cell: (o) => longDate(o.joiningDate) },
    { key: "tpl", header: "Checklist", hideOnMobile: true, cell: (o) => o.templateName },
    {
      key: "progress",
      header: "Progress",
      cell: (o) => (
        <div className="w-44">
          <ProgressBar done={o.progress.done} total={o.progress.total} />
          {o.progress.overdue > 0 && <p className="text-right text-xs font-medium text-danger">{o.progress.overdue} overdue</p>}
        </div>
      ),
    },
    { key: "status", header: "Status", cell: (o) => <Badge tone={o.status === "COMPLETED" ? "success" : "info"}>{o.status === "COMPLETED" ? "Complete" : "In progress"}</Badge> },
  ];

  return (
    <>
      <PageHeader
        title="All onboarding"
        description="Checklists for new joiners and how far each has got."
        actions={
          <Button onClick={() => setStarting(true)}>
            <Plus /> Start onboarding
          </Button>
        }
      />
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
            className="max-w-48"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPageNo(1);
            }}
          >
            <option value="">Every status</option>
            <option value="IN_PROGRESS">In progress</option>
            <option value="COMPLETED">Complete</option>
          </Select>
        </div>
        {q.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={q.data?.items} loading={q.isLoading} page={pageNo} pageSize={PAGE_SIZE} total={q.data?.total} onPageChange={setPageNo} onRowClick={(o) => router.push(`/onboarding/${o.id}`)} empty={<DefaultEmpty title="No onboarding yet" description="Start one for a new joiner and it shows up here." />} />
        )}
      </Card>
      {starting && <StartDialog onClose={() => setStarting(false)} />}
    </>
  );
}
