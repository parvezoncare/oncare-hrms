"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, ShieldCheck, TriangleAlert, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import type { BgvItemDto } from "@peopleos/shared-types";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

const API = process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1";
const STATUS = { PENDING: { label: "Waiting", tone: "warning" }, VERIFIED: { label: "Verified", tone: "success" }, REJECTED: { label: "Rejected", tone: "danger" }, WAIVED: { label: "Waived", tone: "neutral" } } as const;
/** Checks whose value is a number, email or contact; the rest are proof documents with no inherent text value. */
const NEEDS_VALUE = new Set(["PAN", "AADHAAR", "PERSONAL_EMAIL", "PERSONAL_MOBILE", "BANK_PROOF", "REFERENCE_1", "REFERENCE_2"]);
const PLACEHOLDER: Record<string, string> = {
  PAN: "ABCPE1234F",
  AADHAAR: "12-digit number",
  PERSONAL_EMAIL: "name@example.com",
  PERSONAL_MOBILE: "10-digit mobile",
  BANK_PROOF: "IFSC then account number, e.g. HDFC0001234 123456789012",
  REFERENCE_1: "Name, phone or email",
  REFERENCE_2: "Name, phone or email",
};

function FillDialog({ employeeId, item, onClose }: { employeeId: string; item: BgvItemDto; onClose: () => void }) {
  const qc = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(item.value ?? "");
  const [notApplicable, setNotApplicable] = useState(item.notApplicable);
  const [error, setError] = useState<string | null>(null);
  const needsValue = NEEDS_VALUE.has(item.checkType);

  const send = useMutation({
    mutationFn: () => {
      const f = file.current?.files?.[0];
      if (!notApplicable) {
        if (needsValue && !value.trim()) throw new Error(`Enter ${item.label.toLowerCase()}.`);
        if (item.needsAttachment && !f && !item.fileName) throw new Error("Attach a file.");
        if (f && f.size > 8 * 1024 * 1024) throw new Error("The file is larger than 8 MB.");
      }
      const form = new FormData();
      form.append("checkType", item.checkType);
      if (value.trim()) form.append("value", value.trim());
      form.append("notApplicable", String(notApplicable));
      if (f) form.append("file", f);
      return api.bgv.submit(employeeId, form);
    },
    onSuccess: () => {
      toast.success("Saved");
      void qc.invalidateQueries({ queryKey: ["bgv", employeeId] });
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            send.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{item.label}</DialogTitle>
            <DialogDescription>HR checks this before it counts. A rejected item can be filled again.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {item.optional && (
              <label className="flex items-center gap-2 text-[13px]">
                <input id="bgv-na" type="checkbox" className="size-4 rounded border-border-strong accent-primary" checked={notApplicable} onChange={(e) => setNotApplicable(e.target.checked)} />
                Not applicable to me
              </label>
            )}
            {!notApplicable && needsValue && (
              <Field label="Details" htmlFor="bgv-value" required>
                <Input id="bgv-value" value={value} placeholder={PLACEHOLDER[item.checkType]} onChange={(e) => setValue(e.target.value)} />
              </Field>
            )}
            {!notApplicable && item.needsAttachment && (
              <Field label="File" htmlFor="bgv-file" required={!item.fileName} help={item.fileName ? `Replaces ${item.fileName} if you choose a new one.` : undefined}>
                <Input id="bgv-file" ref={file} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,application/pdf,image/jpeg,image/png,image/webp" />
              </Field>
            )}
            {error && (
              <p role="alert" className="text-[13px] text-danger">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={send.isPending}>
              <Upload /> Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RejectDialog({ employeeId, item, onClose, onDone }: { employeeId: string; item: BgvItemDto; onClose: () => void; onDone: () => void }) {
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reject = useMutation({
    mutationFn: () => api.bgv.verify(employeeId, item.checkType, { status: "REJECTED", remarks }),
    onSuccess: onDone,
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Reject {item.label}</DialogTitle>
          <DialogDescription>The employee sees your reason and can submit it again.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="What is wrong with it?" htmlFor="bgv-reject-reason" required error={error ?? undefined}>
            <Textarea id="bgv-reject-reason" rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={reject.isPending} onClick={() => reject.mutate()}>
            Reject
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const OVERALL_LABEL = { NOT_STARTED: "Not started", WAITING_FOR_HR: "Waiting for HR", NEEDS_CORRECTION: "Needs correction", FULLY_VERIFIED: "Fully verified" } as const;
const OVERALL_TONE = { NOT_STARTED: "neutral", WAITING_FOR_HR: "warning", NEEDS_CORRECTION: "danger", FULLY_VERIFIED: "success" } as const;

/** The background verification tab of an employee profile: consent, the thirteen checks, and HR's decisions. */
export function EmployeeBgv({ employeeId }: { employeeId: string }) {
  const qc = useQueryClient();
  const [filling, setFilling] = useState<BgvItemDto | null>(null);
  const [rejecting, setRejecting] = useState<BgvItemDto | null>(null);
  const key = ["bgv", employeeId];
  const q = useQuery({ queryKey: key, queryFn: () => api.bgv.get(employeeId) });
  const refresh = () => void qc.invalidateQueries({ queryKey: key });

  const consent = useMutation({
    mutationFn: () => api.bgv.consent(employeeId),
    onSuccess: () => {
      toast.success("Consent recorded");
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const decide = useMutation({
    mutationFn: ({ item, status }: { item: BgvItemDto; status: "VERIFIED" | "WAIVED" }) => api.bgv.verify(employeeId, item.checkType, { status }),
    onSuccess: () => {
      toast.success("Saved");
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isLoading) return <Skeleton className="h-40 w-full" />;
  if (q.isError || !q.data) return <p className="text-[13px] text-danger">{errorMessage(q.error)}</p>;
  const d = q.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-subtle" aria-hidden />
          <p className="text-[13px] font-medium">{`${d.progress.verified + d.progress.waived} of ${d.progress.total} checks done`}</p>
          <Badge tone={OVERALL_TONE[d.overallStatus]}>{OVERALL_LABEL[d.overallStatus]}</Badge>
        </div>
        {!d.consent && d.can.submit && (
          <Button size="sm" loading={consent.isPending} onClick={() => consent.mutate()}>
            I consent to this verification
          </Button>
        )}
      </div>

      {!d.consent ? (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-warning-soft px-4 py-3 text-[13px] text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{d.can.submit ? "Give consent above before filling in any item." : "Waiting for the employee to give consent."}</span>
        </p>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>The 13 checks</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {d.items.map((item) => (
                <li key={item.checkType} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium">
                      {item.label}
                      {!item.optional && <span className="ml-1 text-danger">*</span>}
                    </p>
                    {item.notApplicable ? (
                      <p className="text-xs text-subtle">Marked not applicable</p>
                    ) : item.value || item.fileName ? (
                      <p className="truncate text-xs text-subtle">
                        {item.value}
                        {item.value && item.fileName ? " · " : ""}
                        {item.fileName}
                        {item.submittedAt ? ` · submitted ${formatDateTime(item.submittedAt)}` : ""}
                      </p>
                    ) : (
                      <p className="text-xs text-subtle">Not submitted yet</p>
                    )}
                    {item.mismatch && item.mismatchNote && (
                      <p className="flex items-center gap-1 text-xs text-warning">
                        <TriangleAlert className="size-3" aria-hidden /> {item.mismatchNote}
                      </p>
                    )}
                    {item.status === "REJECTED" && item.hrRemarks && <p className="text-xs text-danger">Rejected: {item.hrRemarks}</p>}
                    {(item.status === "VERIFIED" || item.status === "WAIVED") && item.verifiedBy && <p className="text-xs text-subtle">By {item.verifiedBy}</p>}
                  </div>
                  <Badge tone={STATUS[item.status].tone}>{STATUS[item.status].label}</Badge>
                  <div className="flex items-center gap-1">
                    {item.fileName && (
                      <Button asChild variant="ghost" size="icon" aria-label={`Download ${item.label}`}>
                        <a href={`${API}/employees/${employeeId}/bgv/items/${item.checkType}/file`} download>
                          <Download />
                        </a>
                      </Button>
                    )}
                    {item.can.submit && (
                      <Button size="sm" variant="secondary" onClick={() => setFilling(item)}>
                        {item.value || item.fileName || item.notApplicable ? "Edit" : "Fill"}
                      </Button>
                    )}
                    {item.can.verify && (
                      <>
                        <Button variant="ghost" size="icon" aria-label={`Verify ${item.label}`} loading={decide.isPending && decide.variables?.item.checkType === item.checkType && decide.variables.status === "VERIFIED"} onClick={() => decide.mutate({ item, status: "VERIFIED" })}>
                          <CheckCircle2 />
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Reject ${item.label}`} onClick={() => setRejecting(item)}>
                          <XCircle />
                        </Button>
                        {item.optional && (
                          <Button size="sm" variant="ghost" loading={decide.isPending && decide.variables?.item.checkType === item.checkType && decide.variables.status === "WAIVED"} onClick={() => decide.mutate({ item, status: "WAIVED" })}>
                            Waive
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {filling && <FillDialog employeeId={employeeId} item={filling} onClose={() => setFilling(null)} />}
      {rejecting && (
        <RejectDialog
          employeeId={employeeId}
          item={rejecting}
          onClose={() => setRejecting(null)}
          onDone={() => {
            toast.success("Rejected");
            setRejecting(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
