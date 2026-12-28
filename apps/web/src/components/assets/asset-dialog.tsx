"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { AssetDto } from "@peopleos/shared-types";
import { assetInputSchema } from "@peopleos/validation";
import { CATEGORY, CONDITION } from "@/components/assets/asset-meta";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";

/** Add an asset, or change the details of one. */
export function AssetDialog({ asset, onClose, onSaved }: { asset: AssetDto | null; onClose: () => void; onSaved?: (a: AssetDto) => void }) {
  const qc = useQueryClient();
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }) });
  const [v, setV] = useState({
    assetTag: asset?.assetTag ?? "",
    name: asset?.name ?? "",
    category: asset?.category ?? "LAPTOP",
    serialNumber: asset?.serialNumber ?? "",
    purchaseDate: asset?.purchaseDate ?? "",
    purchaseCost: asset?.purchaseCost === null || asset?.purchaseCost === undefined ? "" : String(asset.purchaseCost),
    condition: asset?.condition ?? "NEW",
    centreId: asset?.centre?.id ?? "",
    notes: asset?.notes ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  const save = useMutation({
    mutationFn: () => {
      const parsed = assetInputSchema.safeParse(v);
      if (!parsed.success) {
        const found: Record<string, string> = {};
        for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
        setErrors(found);
        throw new Error("");
      }
      setErrors({});
      return asset ? api.assets.update(asset.id, v) : api.assets.create(v);
    },
    onSuccess: (a) => {
      toast.success(asset ? "Asset saved" : `${a.assetTag} added`);
      void qc.invalidateQueries({ queryKey: ["assets"] });
      onSaved?.(a);
      onClose();
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{asset ? "Edit asset" : "Add an asset"}</DialogTitle>
            <DialogDescription>Leave the tag blank to have one made. Giving the asset to someone is done from its page.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
              <Field label="Name" htmlFor="a-name" required error={errors.name}>
                <Input id="a-name" value={v.name} maxLength={100} onChange={(e) => set("name", e.target.value)} />
              </Field>
              <Field label="Tag" htmlFor="a-tag" error={errors.assetTag}>
                <Input id="a-tag" placeholder="AST-0001" value={v.assetTag} onChange={(e) => set("assetTag", e.target.value)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Category" htmlFor="a-cat" required>
                <Select id="a-cat" value={v.category} onChange={(e) => set("category", e.target.value)}>
                  {Object.entries(CATEGORY).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Condition" htmlFor="a-cond">
                <Select id="a-cond" value={v.condition} onChange={(e) => set("condition", e.target.value)}>
                  {Object.entries(CONDITION).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Centre" htmlFor="a-centre">
                <Select id="a-centre" value={v.centreId} onChange={(e) => set("centreId", e.target.value)}>
                  <option value="">Not set</option>
                  {(centres.data?.items ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Serial number" htmlFor="a-serial" error={errors.serialNumber}>
                <Input id="a-serial" value={v.serialNumber} onChange={(e) => set("serialNumber", e.target.value)} />
              </Field>
              <Field label="Bought on" htmlFor="a-date" error={errors.purchaseDate}>
                <Input id="a-date" type="date" value={v.purchaseDate} onChange={(e) => set("purchaseDate", e.target.value)} />
              </Field>
              <Field label="Cost (₹)" htmlFor="a-cost" error={errors.purchaseCost}>
                <Input id="a-cost" inputMode="decimal" value={v.purchaseCost} onChange={(e) => set("purchaseCost", e.target.value)} />
              </Field>
            </div>
            <Field label="Notes" htmlFor="a-notes" error={errors.notes}>
              <Textarea id="a-notes" rows={2} value={v.notes} onChange={(e) => set("notes", e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {asset ? "Save" : "Add asset"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
