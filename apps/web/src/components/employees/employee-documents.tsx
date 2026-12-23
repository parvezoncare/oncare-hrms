"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, FileText, Trash2, TriangleAlert, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import type { EmployeeDocumentDto } from "@peopleos/shared-types";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

const API = process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1";
const STATUS = { PENDING: { label: "Waiting for HR", tone: "warning" }, VERIFIED: { label: "Verified", tone: "success" }, REJECTED: { label: "Rejected", tone: "danger" } } as const;
const size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function UploadDialog({ employeeId, onClose }: { employeeId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [typeId, setTypeId] = useState("");
  const [title, setTitle] = useState("");
  const [expiry, setExpiry] = useState("");
  const [error, setError] = useState<string | null>(null);
  const types = useQuery({ queryKey: ["document-types", "active"], queryFn: async () => (await api.documentTypes.list({ pageSize: 100, isActive: "true" })).items });
  const type = types.data?.find((t) => t.id === typeId);

  const send = useMutation({
    mutationFn: () => {
      const f = file.current?.files?.[0];
      if (!typeId) throw new Error("Choose the kind of document.");
      if (!f) throw new Error("Choose a file.");
      if (f.size > 8 * 1024 * 1024) throw new Error("The file is larger than 8 MB.");
      const form = new FormData();
      form.append("documentTypeId", typeId);
      if (title.trim()) form.append("title", title.trim());
      if (type?.hasExpiry) form.append("expiryDate", expiry);
      form.append("file", f);
      return api.documents.upload(employeeId, form);
    },
    onSuccess: () => {
      toast.success("Document uploaded");
      void qc.invalidateQueries({ queryKey: ["employee", employeeId, "documents"] });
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
            <DialogTitle>Upload a document</DialogTitle>
            <DialogDescription>PDF, JPEG, PNG, WebP or Word, up to 8 MB. HR checks it before it counts.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Kind of document" htmlFor="u-type" required>
              <Select id="u-type" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
                <option value="">Select…</option>
                {(types.data ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="File" htmlFor="u-file" required>
              <Input id="u-file" ref={file} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,application/pdf,image/jpeg,image/png,image/webp" />
            </Field>
            {type?.hasExpiry && (
              <Field label="Expiry date" htmlFor="u-expiry" required>
                <Input id="u-expiry" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
              </Field>
            )}
            <Field label="Note" htmlFor="u-title" help="Optional, for example “both sides”.">
              <Input id="u-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
            </Field>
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
              <Upload /> Upload
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RejectDialog({ doc, onClose, onDone }: { doc: EmployeeDocumentDto; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reject = useMutation({
    mutationFn: () => api.documents.verify(doc.id, { status: "REJECTED", reason }),
    onSuccess: onDone,
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Reject {doc.type.name}</DialogTitle>
          <DialogDescription>The employee sees your reason and can upload a better copy.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="What is wrong with it?" htmlFor="r-reason" required error={error ?? undefined}>
            <Textarea id="r-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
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

/** The documents tab of an employee profile: what is on file, what is missing, upload, verify, remove. */
export function EmployeeDocuments({ employeeId }: { employeeId: string }) {
  const qc = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [rejecting, setRejecting] = useState<EmployeeDocumentDto | null>(null);
  const [removing, setRemoving] = useState<EmployeeDocumentDto | null>(null);
  const key = ["employee", employeeId, "documents"];
  const docs = useQuery({ queryKey: key, queryFn: () => api.documents.list(employeeId) });
  const refresh = () => void qc.invalidateQueries({ queryKey: key });

  const verify = useMutation({
    mutationFn: (d: EmployeeDocumentDto) => api.documents.verify(d.id, { status: "VERIFIED" }),
    onSuccess: () => {
      toast.success("Verified");
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (d: EmployeeDocumentDto) => api.documents.remove(d.id),
    onSuccess: () => {
      toast.success("Document removed");
      setRemoving(null);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (docs.isLoading) return <Skeleton className="h-40 w-full" />;
  if (docs.isError || !docs.data) return <p className="text-[13px] text-danger">{errorMessage(docs.error)}</p>;
  const d = docs.data;

  return (
    <div className="space-y-4">
      {d.missingRequired.length > 0 && (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-warning-soft px-4 py-3 text-[13px] text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>Still needed: {d.missingRequired.map((m) => m.name).join(", ")}.</span>
        </p>
      )}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Documents</CardTitle>
          {d.can.upload && (
            <Button size="sm" onClick={() => setUploading(true)}>
              <Upload /> Upload
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {d.items.length === 0 ? (
            <p className="px-5 py-8 text-center text-[13px] text-muted">No documents on file yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {d.items.map((doc) => (
                <li key={doc.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <FileText className="size-5 shrink-0 text-subtle" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium">
                      {doc.type.name}
                      {doc.title ? ` · ${doc.title}` : ""}
                    </p>
                    <p className="truncate text-xs text-subtle">
                      {doc.fileName} · {size(doc.sizeBytes)} · uploaded {formatDateTime(doc.createdAt)}
                      {doc.uploadedBy ? ` by ${doc.uploadedBy}` : ""}
                    </p>
                    {doc.expiryDate && (
                      <p className="text-xs">
                        <span className={doc.expired ? "text-danger" : doc.expiringSoon ? "text-warning" : "text-subtle"}>
                          {doc.expired ? "Expired" : doc.expiringSoon ? "Expires soon" : "Valid until"} {doc.expiryDate}
                        </span>
                      </p>
                    )}
                    {doc.status === "REJECTED" && doc.rejectionReason && <p className="text-xs text-danger">Rejected: {doc.rejectionReason}</p>}
                    {doc.status === "VERIFIED" && doc.verifiedBy && <p className="text-xs text-subtle">Verified by {doc.verifiedBy}</p>}
                  </div>
                  <Badge tone={STATUS[doc.status].tone}>{STATUS[doc.status].label}</Badge>
                  <div className="flex items-center gap-1">
                    <Button asChild variant="ghost" size="icon" aria-label={`Download ${doc.fileName}`}>
                      <a href={`${API}/documents/${doc.id}/file`} download>
                        <Download />
                      </a>
                    </Button>
                    {doc.can.verify && (
                      <>
                        <Button variant="ghost" size="icon" aria-label={`Verify ${doc.type.name}`} loading={verify.isPending && verify.variables?.id === doc.id} onClick={() => verify.mutate(doc)}>
                          <CheckCircle2 />
                        </Button>
                        {doc.status !== "REJECTED" && (
                          <Button variant="ghost" size="icon" aria-label={`Reject ${doc.type.name}`} onClick={() => setRejecting(doc)}>
                            <XCircle />
                          </Button>
                        )}
                      </>
                    )}
                    {doc.can.remove && (
                      <Button variant="ghost" size="icon" aria-label={`Remove ${doc.type.name}`} onClick={() => setRemoving(doc)}>
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {uploading && <UploadDialog employeeId={employeeId} onClose={() => setUploading(false)} />}
      {rejecting && (
        <RejectDialog
          doc={rejecting}
          onClose={() => setRejecting(null)}
          onDone={() => {
            toast.success("Rejected");
            setRejecting(null);
            refresh();
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          open
          title={`Remove ${removing.type.name}?`}
          description="It disappears from the employee's file. The removal is recorded in the audit log."
          confirmLabel="Remove"
          danger
          loading={remove.isPending}
          onConfirm={() => remove.mutate(removing)}
          onOpenChange={(o) => !o && setRemoving(null)}
        />
      )}
    </div>
  );
}
