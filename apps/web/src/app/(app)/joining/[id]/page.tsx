"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Copy, Download, XCircle } from "lucide-react";
import { toast } from "sonner";
import type { JoiningConvertResultDto, JoiningDocumentDto, JoiningFormDetailDto, JoiningInviteResultDto } from "@peopleos/shared-types";
import { longDate } from "@/components/attendance/format";
import { ErrorState } from "@/components/common/page";
import { JOINING_STATUS } from "@/components/joining/joining-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";

const API = process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1";
const DOC_STATUS = { PENDING: { label: "Waiting for you", tone: "warning" }, APPROVED: { label: "Approved", tone: "success" }, REJECTED: { label: "Rejected", tone: "danger" } } as const;
const size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[10rem_1fr] gap-3 py-2 text-[13px]">
      <dt className="text-subtle">{label}</dt>
      <dd className="min-w-0 break-words">{children || "—"}</dd>
    </div>
  );
}

function RejectDialog({ id, doc, onClose }: { id: string; doc: JoiningDocumentDto; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reject = useMutation({
    mutationFn: () => api.joining.decide(id, doc.key, { status: "REJECTED", reason }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["joining"] });
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Reject {doc.label}</DialogTitle>
          <DialogDescription>The new joiner sees your reason when you send the form back.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="What is wrong with it?" htmlFor="rj-reason" required error={error ?? undefined}>
            <Textarea id="rj-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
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

function CreateDialog({ form, onClose, onDone }: { form: JoiningFormDetailDto; onClose: () => void; onDone: (r: JoiningConvertResultDto) => void }) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => api.joining.createEmployee(form.id, email.trim()),
    onSuccess: onDone,
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form
          noValidate
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            create.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>Create {form.name} as an employee</DialogTitle>
            <DialogDescription>They get the next Oncare employee ID. Their HRMS sign-in is emailed to the official email below on {longDate(form.dateOfJoining)}, their joining day.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Official email" htmlFor="c-email" required error={error ?? undefined} help="The company email address they will use to sign in, for example name@oncarecancer.com.">
              <Input id="c-email" type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create employee
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function JoiningReviewPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [rejecting, setRejecting] = useState<JoiningDocumentDto | null>(null);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<JoiningConvertResultDto | null>(null);
  const [backNote, setBackNote] = useState<string | null>(null);
  const [link, setLink] = useState<JoiningInviteResultDto | null>(null);
  const q = useQuery({ queryKey: ["joining", "one", id], queryFn: () => api.joining.get(id) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["joining"] });

  const approve = useMutation({
    mutationFn: (doc: JoiningDocumentDto) => api.joining.decide(id, doc.key, { status: "APPROVED" }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const sendBack = useMutation({
    mutationFn: (note: string) => api.joining.sendBack(id, note),
    onSuccess: (r) => {
      setBackNote(null);
      setLink(r);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const resend = useMutation({
    mutationFn: () => api.joining.resend(id),
    onSuccess: (r) => {
      setLink(r);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const cancel = useMutation({
    mutationFn: () => api.joining.cancel(id),
    onSuccess: () => {
      toast.success("Form cancelled");
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Skeleton className="h-64 w-full" />;
  const f = q.data;
  const submitted = f.status === "SUBMITTED";
  const anyRejected = f.documents.some((d) => d.status === "REJECTED");

  return (
    <div className="space-y-5">
      <Link href="/joining" className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> All new joiners
      </Link>

      <Card>
        <CardContent className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">{f.name}</h1>
              <Badge tone={JOINING_STATUS[f.status].tone}>{JOINING_STATUS[f.status].label}</Badge>
            </div>
            <p className="mt-1 text-[13px] text-muted">
              {[f.designation, f.department, f.centre].filter(Boolean).join(" · ")} · joining {longDate(f.dateOfJoining)} · {f.email}
            </p>
            {f.employee && (
              <p className="mt-1 text-[13px]">
                Employee ID{" "}
                <Link className="font-mono font-medium text-primary hover:underline" href={`/employees/${f.employee.id}`}>
                  {f.employee.employeeCode}
                </Link>
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {f.status !== "CONVERTED" && f.status !== "CANCELLED" && (
              <>
                <Button variant="secondary" loading={resend.isPending} onClick={() => resend.mutate()}>
                  Send the link again
                </Button>
                <Button variant="ghost" loading={cancel.isPending} onClick={() => cancel.mutate()}>
                  Cancel form
                </Button>
              </>
            )}
            {submitted && (
              <Button variant="secondary" onClick={() => setBackNote("")}>
                Send back for changes
              </Button>
            )}
            {submitted && (
              <Button disabled={!f.canCreateEmployee} onClick={() => setCreating(true)}>
                Create employee
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {submitted && f.blockers.length > 0 && (
        <ul className="list-disc space-y-0.5 rounded-lg border border-warning/30 bg-warning-soft px-8 py-3 text-[13px] text-warning" aria-label="What is left before you can create the employee">
          {f.blockers.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      {f.status === "CHANGES_REQUESTED" && <p className="rounded-lg bg-surface-muted px-4 py-3 text-[13px] text-muted">{`Sent back to ${f.name}: ${f.sendBackNote ?? ""}`}</p>}

      <Card>
        <CardHeader>
          <CardTitle>Documents</CardTitle>
          <p className="mt-0.5 text-[13px] text-muted">Open each file, then approve it or reject it with a reason.</p>
        </CardHeader>
        <CardContent className="p-0">
          <ul className="divide-y divide-border">
            {f.documents.map((doc) => (
              <li key={doc.key} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium">
                    {doc.label}
                    {doc.required && <span className="ml-1 text-danger">*</span>}
                  </p>
                  <p className="truncate text-xs text-subtle">{doc.uploaded ? `${doc.fileName} · ${size(doc.sizeBytes ?? 0)}` : "Not uploaded"}</p>
                  {doc.status === "REJECTED" && doc.reason && <p className="text-xs text-danger">{`Rejected: ${doc.reason}`}</p>}
                </div>
                {doc.status && <Badge tone={DOC_STATUS[doc.status].tone}>{DOC_STATUS[doc.status].label}</Badge>}
                {doc.uploaded && (
                  <div className="flex items-center gap-1">
                    <Button asChild variant="ghost" size="icon" aria-label={`Download ${doc.label}`}>
                      <a href={`${API}/joining-forms/${f.id}/documents/${doc.key}/file`} download>
                        <Download />
                      </a>
                    </Button>
                    {submitted && (
                      <>
                        <Button variant="ghost" size="icon" aria-label={`Approve ${doc.label}`} disabled={doc.status === "APPROVED"} loading={approve.isPending && approve.variables?.key === doc.key} onClick={() => approve.mutate(doc)}>
                          <CheckCircle2 />
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Reject ${doc.label}`} disabled={doc.status === "REJECTED"} onClick={() => setRejecting(doc)}>
                          <XCircle />
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Personal details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-border">
              <Row label="Name">{[f.details.firstName, f.details.lastName].filter(Boolean).join(" ")}</Row>
              <Row label="Gender">{f.details.gender}</Row>
              <Row label="Date of birth">{f.details.dateOfBirth ? longDate(f.details.dateOfBirth) : ""}</Row>
              <Row label="Marital status">{f.details.maritalStatus}</Row>
              <Row label="Blood group">{f.details.bloodGroup}</Row>
              <Row label="Mobile">{f.details.mobile}</Row>
              <Row label="Alternate mobile">{f.details.alternateMobile}</Row>
              <Row label="Personal email">{f.details.personalEmail}</Row>
              <Row label="Current address">{f.details.currentAddress}</Row>
              <Row label="Permanent address">{f.details.permanentAddress}</Row>
            </dl>
          </CardContent>
        </Card>
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Emergency contact</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y divide-border">
                <Row label="Name">{f.details.emergencyContactName}</Row>
                <Row label="Relation">{f.details.emergencyContactRelation}</Row>
                <Row label="Phone">{f.details.emergencyContactPhone}</Row>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>PAN, Aadhaar and bank</CardTitle>
              <p className="mt-0.5 text-[13px] text-muted">Check these against the documents above.</p>
            </CardHeader>
            <CardContent>
              <dl className="divide-y divide-border">
                <Row label="PAN">
                  <span className="font-mono">{f.sensitive.pan}</span>
                </Row>
                <Row label="Aadhaar">
                  <span className="font-mono">{f.sensitive.aadhaar}</span>
                </Row>
                <Row label="Bank">{f.sensitive.bankName}</Row>
                <Row label="Account holder">{f.sensitive.bankAccountHolder}</Row>
                <Row label="Account number">
                  <span className="font-mono">{f.sensitive.bankAccountNumber}</span>
                </Row>
                <Row label="IFSC">
                  <span className="font-mono">{f.sensitive.bankIfsc}</span>
                </Row>
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>

      {rejecting && <RejectDialog id={f.id} doc={rejecting} onClose={() => setRejecting(null)} />}
      {creating && (
        <CreateDialog
          form={f}
          onClose={() => setCreating(false)}
          onDone={(r) => {
            setCreating(false);
            setCreated(r);
            refresh();
          }}
        />
      )}
      {created && (
        <Dialog open onOpenChange={(o) => !o && setCreated(null)}>
          <DialogContent size="sm">
            <DialogHeader>
              <DialogTitle>Employee created</DialogTitle>
              <DialogDescription>
                {created.employee.name} is employee <strong className="font-mono">{created.employee.employeeCode}</strong>. Their HRMS sign-in goes to the official email on {longDate(created.credentialsOn)}, their joining day.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button asChild variant="secondary">
                <Link href={`/employees/${created.employee.id}`}>Open the employee</Link>
              </Button>
              <Button onClick={() => setCreated(null)}>Done</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {backNote !== null && (
        <Dialog open onOpenChange={(o) => !o && setBackNote(null)}>
          <DialogContent size="md">
            <DialogHeader>
              <DialogTitle>Send back for changes</DialogTitle>
              <DialogDescription>{anyRejected ? "The rejected documents and their reasons are included in the email." : "Say what the new joiner needs to fix."} They get a new private link.</DialogDescription>
            </DialogHeader>
            <DialogBody>
              <Field label="Note to the new joiner" htmlFor="sb-note" required>
                <Textarea id="sb-note" rows={3} value={backNote} onChange={(e) => setBackNote(e.target.value)} />
              </Field>
            </DialogBody>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setBackNote(null)}>
                Cancel
              </Button>
              <Button loading={sendBack.isPending} disabled={backNote.trim().length === 0} onClick={() => sendBack.mutate(backNote.trim())}>
                Send back
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {link && (
        <Dialog open onOpenChange={(o) => !o && setLink(null)}>
          <DialogContent size="md">
            <DialogHeader>
              <DialogTitle>{link.emailed ? "Link emailed" : "Copy the link and send it"}</DialogTitle>
              <DialogDescription>{link.emailed ? `A new private link was emailed to ${link.form.email}.` : "Email is not set up on the server, so nothing was emailed. Copy the new private link and send it yourself."}</DialogDescription>
            </DialogHeader>
            <DialogBody>
              <Input readOnly aria-label="Private link" value={link.link} onFocus={(e) => e.currentTarget.select()} />
            </DialogBody>
            <DialogFooter>
              <Button
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard.writeText(link.link);
                  toast.success("Link copied");
                }}
              >
                <Copy /> Copy link
              </Button>
              <Button onClick={() => setLink(null)}>Done</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
