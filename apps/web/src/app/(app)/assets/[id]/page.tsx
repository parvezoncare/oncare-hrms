"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import type { AssetDto } from "@peopleos/shared-types";
import { AssetDialog } from "@/components/assets/asset-dialog";
import { CATEGORY, CONDITION, STATUS } from "@/components/assets/asset-meta";
import { longDate } from "@/components/attendance/format";
import { EmployeePicker } from "@/components/common/employee-picker";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/utils";

function AssignDialog({ asset, onClose, onDone }: { asset: AssetDto; onClose: () => void; onDone: (a: AssetDto) => void }) {
  const [who, setWho] = useState({ id: "", name: "" });
  const [note, setNote] = useState("");
  const save = useMutation({
    mutationFn: () => {
      if (!who.id) throw new Error("Choose who gets it.");
      return api.assets.assign(asset.id, { employeeId: who.id, note });
    },
    onSuccess: (a) => {
      toast.success(`${asset.name} given to ${who.name}`);
      onDone(a);
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <DialogHeader>
            <DialogTitle>Give {asset.name} to someone</DialogTitle>
            <DialogDescription>They are told and asked to confirm they received it.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <EmployeePicker value={who.id} onChange={(id, name) => setWho({ id, name })} />
            {who.id && <p className="text-[13px]">Selected: <span className="font-medium">{who.name}</span></p>}
            <Field label="Note" htmlFor="as-note" help="Optional, for example accessories handed over.">
              <Input id="as-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={save.isPending}>Give asset</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReturnDialog({ asset, onClose, onDone }: { asset: AssetDto; onClose: () => void; onDone: (a: AssetDto) => void }) {
  const [condition, setCondition] = useState("GOOD");
  const [next, setNext] = useState("AVAILABLE");
  const [note, setNote] = useState("");
  const save = useMutation({
    mutationFn: () => api.assets.giveBack(asset.id, { condition, next, note }),
    onSuccess: (a) => {
      toast.success(`${asset.name} taken back`);
      onDone(a);
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <DialogHeader>
            <DialogTitle>Take {asset.name} back</DialogTitle>
            <DialogDescription>From {asset.holder?.name}. Record the state it came back in.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Condition" htmlFor="rt-cond">
                <Select id="rt-cond" value={condition} onChange={(e) => { setCondition(e.target.value); if (e.target.value === "DAMAGED") setNext("IN_REPAIR"); }}>
                  {Object.entries(CONDITION).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Then" htmlFor="rt-next">
                <Select id="rt-next" value={next} onChange={(e) => setNext(e.target.value)}>
                  <option value="AVAILABLE">Available to give again</option>
                  <option value="IN_REPAIR">Send for repair</option>
                  <option value="RETIRED">Retire it</option>
                </Select>
              </Field>
            </div>
            <Field label="Note" htmlFor="rt-note">
              <Input id="rt-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={save.isPending}>Take back</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AssetPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<"assign" | "return" | "edit" | null>(null);
  const key = ["assets", "one", id];
  const q = useQuery({ queryKey: key, queryFn: () => api.assets.get(id) });
  const a = q.data;
  const update = (next: AssetDto) => {
    qc.setQueryData(key, next);
    void qc.invalidateQueries({ queryKey: ["assets", "list"] });
    void qc.invalidateQueries({ queryKey: ["assets", "summary"] });
  };
  const status = useMutation({ mutationFn: (s: string) => api.assets.setStatus(id, s), onSuccess: update, onError: (e) => toast.error(errorMessage(e)) });
  const manage = can("asset:manage");
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={manage ? "/assets" : "/assets/mine"} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> Back
      </Link>
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !a ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <PageHeader
            title={a.name}
            description={`${a.assetTag} · ${CATEGORY[a.category]}`}
            actions={
              <>
                <Badge tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Badge>
                {manage && a.status === "AVAILABLE" && (
                  <Button onClick={() => setDialog("assign")}>
                    <UserPlus /> Give to someone
                  </Button>
                )}
                {manage && a.status === "ASSIGNED" && (
                  <Button variant="secondary" onClick={() => setDialog("return")}>
                    <UserMinus /> Take back
                  </Button>
                )}
                {manage && a.status === "IN_REPAIR" && (
                  <Button variant="secondary" loading={status.isPending} onClick={() => status.mutate("AVAILABLE")}>
                    Repaired, available again
                  </Button>
                )}
                {manage && (a.status === "AVAILABLE" || a.status === "IN_REPAIR") && (
                  <Button variant="secondary" loading={status.isPending} onClick={() => status.mutate("RETIRED")}>
                    Retire
                  </Button>
                )}
                {manage && a.status === "RETIRED" && (
                  <Button variant="secondary" loading={status.isPending} onClick={() => status.mutate("AVAILABLE")}>
                    Bring back
                  </Button>
                )}
                {manage && (
                  <Button variant="secondary" onClick={() => setDialog("edit")}>
                    Edit
                  </Button>
                )}
              </>
            }
          />
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Details</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="space-y-1.5 text-[13px]">
                  {(
                    [
                      ["Condition", CONDITION[a.condition]],
                      ["Serial number", a.serialNumber ?? "—"],
                      ["Centre", a.centre?.name ?? "—"],
                      ["Bought on", a.purchaseDate ? longDate(a.purchaseDate) : "—"],
                      ...(manage ? [["Cost", a.purchaseCost === null ? "—" : `₹${a.purchaseCost.toLocaleString("en-IN")}`]] : []),
                    ] as [string, string][]
                  ).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-3">
                      <dt className="text-subtle">{k}</dt>
                      <dd className="text-right font-medium">{v}</dd>
                    </div>
                  ))}
                </dl>
                {a.notes && <p className="mt-3 whitespace-pre-line text-[13px] text-muted">{a.notes}</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>With</CardTitle>
              </CardHeader>
              <CardContent className="text-[13px]">
                {a.holder ? (
                  <>
                    <p className="font-medium">
                      {a.holder.name} <span className="font-normal text-subtle">({a.holder.employeeCode})</span>
                    </p>
                    <p className="text-muted">Since {a.assignedAt ? formatDateTime(a.assignedAt) : ""}</p>
                    <p className="mt-1">{a.acknowledgedAt ? <Badge tone="success">Received, confirmed {formatDateTime(a.acknowledgedAt)}</Badge> : <Badge tone="warning">Waiting for them to confirm</Badge>}</p>
                  </>
                ) : (
                  <p className="text-muted">Nobody.</p>
                )}
              </CardContent>
            </Card>
          </div>
          {a.history.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>History</CardTitle>
              </CardHeader>
              <CardContent>
                <ol className="space-y-2 text-[13px]" aria-label="History">
                  {a.history.map((h, i) => (
                    <li key={i} className="border-l border-border pl-3">
                      <span className="font-medium">{h.employee.name}</span> <span className="text-subtle">({h.employee.employeeCode})</span>
                      <span className="block text-muted">
                        {formatDateTime(h.assignedAt)} {h.returnedAt ? `to ${formatDateTime(h.returnedAt)}, returned ${h.returnCondition ? CONDITION[h.returnCondition].toLowerCase() : ""}` : "to now"}
                        {h.note ? ` · ${h.note}` : ""} · by {h.by}
                      </span>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}
          {dialog === "assign" && <AssignDialog asset={a} onClose={() => setDialog(null)} onDone={update} />}
          {dialog === "return" && <ReturnDialog asset={a} onClose={() => setDialog(null)} onDone={update} />}
          {dialog === "edit" && <AssetDialog asset={a} onClose={() => setDialog(null)} onSaved={update} />}
        </>
      )}
    </div>
  );
}
