"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileCheck2, Trash2, TriangleAlert, Upload } from "lucide-react";
import { toast } from "sonner";
import type { JoiningDocumentDto, JoiningPublicDto } from "@peopleos/shared-types";
import { BrandLogo } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";

const GENDERS = [
  { value: "FEMALE", label: "Female" },
  { value: "MALE", label: "Male" },
  { value: "OTHER", label: "Other" },
];
const MARITAL = [
  { value: "", label: "Select…" },
  { value: "SINGLE", label: "Single" },
  { value: "MARRIED", label: "Married" },
  { value: "DIVORCED", label: "Divorced" },
  { value: "WIDOWED", label: "Widowed" },
];
const BLOOD = ["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const DOC_STATUS = { PENDING: { label: "Waiting for HR", tone: "warning" }, APPROVED: { label: "Approved", tone: "success" }, REJECTED: { label: "Rejected", tone: "danger" } } as const;
const size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const longDate = (v: string) => new Intl.DateTimeFormat("en-IN", { dateStyle: "long" }).format(new Date(`${v}T00:00:00`));

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-background px-4 py-8">
      <div className="mx-auto w-full max-w-3xl space-y-5">
        <BrandLogo height={40} />
        {children}
      </div>
    </div>
  );
}

function DocumentRow({ doc, token, editable }: { doc: JoiningDocumentDto; token: string; editable: boolean }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const put = (d: JoiningPublicDto) => qc.setQueryData(["join", token], d);
  const send = useMutation({
    mutationFn: (file: File) => {
      if (file.size > 8 * 1024 * 1024) throw new Error("The file is larger than 8 MB.");
      const form = new FormData();
      form.append("file", file);
      return api.join.upload(token, doc.key, form);
    },
    onSuccess: put,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({ mutationFn: () => api.join.remove(token, doc.key), onSuccess: put, onError: (e) => toast.error(errorMessage(e)) });
  const locked = !editable || doc.status === "APPROVED";
  return (
    <li className="flex flex-wrap items-center gap-3 px-5 py-3">
      <FileCheck2 className={`size-5 shrink-0 ${doc.uploaded ? "text-success" : "text-subtle"}`} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium">
          {doc.label}
          {doc.required && <span className="ml-1 text-danger">*</span>}
        </p>
        <p className="truncate text-xs text-subtle">{doc.uploaded ? `${doc.fileName} · ${size(doc.sizeBytes ?? 0)}` : "Not uploaded yet"}</p>
        {doc.status === "REJECTED" && doc.reason && <p className="text-xs text-danger">{`HR says: ${doc.reason}`}</p>}
      </div>
      {doc.status && <Badge tone={DOC_STATUS[doc.status].tone}>{DOC_STATUS[doc.status].label}</Badge>}
      {!locked && (
        <div className="flex items-center gap-1">
          <input
            ref={input}
            type="file"
            className="hidden"
            aria-label={`Choose a file for ${doc.label}`}
            accept={doc.key === "PHOTO" ? ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" : ".pdf,.jpg,.jpeg,.png,.webp,.docx,application/pdf,image/jpeg,image/png,image/webp"}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) send.mutate(f);
            }}
          />
          <Button size="sm" variant="secondary" loading={send.isPending} onClick={() => input.current?.click()}>
            <Upload /> {doc.uploaded ? "Replace" : "Upload"}
          </Button>
          {doc.uploaded && (
            <Button size="icon" variant="ghost" aria-label={`Remove ${doc.label}`} loading={remove.isPending} onClick={() => remove.mutate()}>
              <Trash2 />
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

export default function JoiningFormPage() {
  const { token } = useParams<{ token: string }>();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["join", token], queryFn: () => api.join.get(token), retry: false });
  const [v, setV] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  // "Permanent address is the same as the current one": the permanent box follows the current one.
  const [sameAddress, setSameAddress] = useState(false);
  const [problem, setProblem] = useState<{ message: string; fields: string[] } | null>(null);
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  // The IFSC code tells the bank: once it is complete, look it up and fill the bank name.
  const [bankHint, setBankHint] = useState<{ ifsc: string; text: string; ok: boolean } | null>(null);
  const autoBank = useRef("");
  const ifscNow = (v.bankIfsc ?? "").trim().toUpperCase();
  useEffect(() => {
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscNow)) return;
    let live = true;
    api.join
      .ifsc(token, ifscNow)
      .then((r) => {
        if (!live) return;
        setBankHint({ ifsc: ifscNow, ok: true, text: [r.bank, r.branch, r.city].filter(Boolean).join(", ") });
        // Do not overwrite a bank name the person typed themselves.
        setV((x) => (!x.bankName || x.bankName === autoBank.current ? ((autoBank.current = r.bank), { ...x, bankName: r.bank }) : x));
      })
      .catch((e) => {
        if (live) setBankHint({ ifsc: ifscNow, ok: false, text: errorMessage(e) });
      });
    return () => {
      live = false;
    };
  }, [ifscNow, token]);

  useEffect(() => {
    if (q.data && !loaded) {
      setV({ ...q.data.details, ...q.data.sensitive });
      const cur = q.data.details.currentAddress ?? "";
      const perm = q.data.details.permanentAddress ?? "";
      setSameAddress(!!cur && cur === perm);
      setLoaded(true);
    }
  }, [q.data, loaded]);

  const save = useMutation({
    mutationFn: () => api.join.save(token, v),
    onSuccess: (d) => qc.setQueryData(["join", token], d),
  });
  const submit = useMutation({
    mutationFn: async () => {
      setProblem(null);
      await api.join.save(token, v);
      return api.join.submit(token);
    },
    onSuccess: (d) => {
      qc.setQueryData(["join", token], d);
      window.scrollTo({ top: 0 });
    },
    onError: (e) => {
      const fields = (e as { details?: { fields?: string[] } }).details?.fields ?? [];
      setProblem({ message: errorMessage(e), fields });
    },
  });

  if (q.isLoading) {
    return (
      <Shell>
        <Skeleton className="h-40 w-full" />
      </Shell>
    );
  }
  if (q.isError || !q.data) {
    return (
      <Shell>
        <Card>
          <CardContent className="space-y-2 py-8 text-center">
            <TriangleAlert className="mx-auto size-6 text-warning" aria-hidden />
            <p className="text-sm font-semibold">This link does not work</p>
            <p className="text-[13px] text-muted">{errorMessage(q.error)} If you think this is a mistake, ask HR to send you a new link.</p>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  const d = q.data;
  const bad = (k: string) => (problem?.fields.includes(k) ? "Please check this" : undefined);
  const text = (k: string, label: string, opts: { required?: boolean; type?: string; help?: string; max?: number; inputMode?: "numeric" | "tel" | "email" } = {}) => (
    <Field label={label} htmlFor={`j-${k}`} required={opts.required} help={opts.help} error={bad(k)}>
      <Input id={`j-${k}`} type={opts.type ?? "text"} inputMode={opts.inputMode} maxLength={opts.max ?? 120} disabled={!d.canEdit} value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} />
    </Field>
  );

  if (d.status === "SUBMITTED" || d.status === "CONVERTED") {
    return (
      <Shell>
        <Card>
          <CardContent className="space-y-3 py-8 text-center">
            <CheckCircle2 className="mx-auto size-8 text-success" aria-hidden />
            <h1 className="text-xl font-semibold">{d.status === "CONVERTED" ? "You are all set" : "Thank you, your form is with HR"}</h1>
            <p className="text-[13px] text-muted">
              {d.status === "CONVERTED"
                ? `HR has created your employee record. Your Oncare HRMS sign-in will be emailed to your official email address on ${longDate(d.dateOfJoining)}.`
                : "HR will check your documents. If anything needs a change you will get an email with the same kind of link."}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Your documents</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {d.documents
                .filter((x) => x.uploaded)
                .map((doc) => (
                  <DocumentRow key={doc.key} doc={doc} token={token} editable={false} />
                ))}
            </ul>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  return (
    <Shell>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{`Welcome, ${d.name.split(" ")[0]}`}</h1>
        <p className="mt-1 text-[13px] text-muted">
          {`Joining ${d.designation ? `as ${d.designation} ` : ""}${d.centre ? `at ${d.centre} ` : ""}on ${longDate(d.dateOfJoining)}. Fill in your details, upload your documents, and send the form to HR.`}
        </p>
      </div>

      {d.sendBackNote && (
        <p role="status" className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-[13px] text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <strong>HR asked for changes:</strong> {d.sendBackNote}
          </span>
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>About you</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {text("firstName", "First name", { required: true, max: 60 })}
          {text("lastName", "Last name", { required: true, max: 60 })}
          <Field label="Gender" htmlFor="j-gender" required error={bad("gender")}>
            <Select id="j-gender" disabled={!d.canEdit} value={v.gender ?? ""} onChange={(e) => set("gender", e.target.value)}>
              <option value="">Select…</option>
              {GENDERS.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </Select>
          </Field>
          {text("dateOfBirth", "Date of birth", { required: true, type: "date" })}
          <Field label="Marital status" htmlFor="j-marital">
            <Select id="j-marital" disabled={!d.canEdit} value={v.maritalStatus ?? ""} onChange={(e) => set("maritalStatus", e.target.value)}>
              {MARITAL.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Blood group" htmlFor="j-blood">
            <Select id="j-blood" disabled={!d.canEdit} value={v.bloodGroup ?? ""} onChange={(e) => set("bloodGroup", e.target.value)}>
              {BLOOD.map((b) => (
                <option key={b} value={b}>
                  {b || "Select…"}
                </option>
              ))}
            </Select>
          </Field>
          {text("mobile", "Mobile number", { required: true, inputMode: "tel", max: 15 })}
          {text("alternateMobile", "Alternate mobile", { inputMode: "tel", max: 15 })}
          {text("personalEmail", "Personal email", { required: true, inputMode: "email", max: 120 })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Address</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Field label="Current address" htmlFor="j-currentAddress" required error={bad("currentAddress")}>
            <Textarea
              id="j-currentAddress"
              rows={2}
              maxLength={300}
              disabled={!d.canEdit}
              value={v.currentAddress ?? ""}
              onChange={(e) => setV((x) => ({ ...x, currentAddress: e.target.value, ...(sameAddress ? { permanentAddress: e.target.value } : {}) }))}
            />
          </Field>
          <label className="flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              className="size-4 rounded border-border-strong accent-primary"
              disabled={!d.canEdit}
              checked={sameAddress}
              onChange={(e) => {
                setSameAddress(e.target.checked);
                if (e.target.checked) set("permanentAddress", v.currentAddress ?? "");
              }}
            />
            Permanent address is the same as my current address
          </label>
          <Field label="Permanent address" htmlFor="j-permanentAddress">
            <Textarea id="j-permanentAddress" rows={2} maxLength={300} disabled={!d.canEdit || sameAddress} value={v.permanentAddress ?? ""} onChange={(e) => set("permanentAddress", e.target.value)} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Emergency contact</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          {text("emergencyContactName", "Name", { required: true, max: 100 })}
          {text("emergencyContactRelation", "Relation", { required: true, max: 50 })}
          {text("emergencyContactPhone", "Phone", { required: true, inputMode: "tel", max: 15 })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>PAN, Aadhaar and bank</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {text("pan", "PAN number", { required: true, max: 10 })}
          {text("aadhaar", "Aadhaar number", { required: true, inputMode: "numeric", max: 14 })}
          {text("bankIfsc", "IFSC code", { required: true, max: 11, help: bankHint && bankHint.ifsc === ifscNow ? undefined : "Type the IFSC and the bank name fills in by itself." })}
          <div className="sm:pt-7 text-[13px]">
            {bankHint && bankHint.ifsc === ifscNow && <p className={bankHint.ok ? "text-success" : "text-danger"}>{bankHint.ok ? `✓ ${bankHint.text}` : bankHint.text}</p>}
          </div>
          {text("bankName", "Bank name", { required: true, max: 100 })}
          {text("bankAccountHolder", "Name on the bank account", { required: true, max: 100 })}
          {text("bankAccountNumber", "Account number", { required: true, inputMode: "numeric", max: 18 })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Documents</CardTitle>
          <p className="mt-0.5 text-[13px] text-muted">PDF, JPEG, PNG, WebP or Word, up to 8 MB each. Items marked * are needed. Please sign your offer letter and upload the signed copy.</p>
        </CardHeader>
        <CardContent className="p-0">
          <ul className="divide-y divide-border">
            {d.documents.map((doc) => (
              <DocumentRow key={doc.key} doc={doc} token={token} editable={d.canEdit} />
            ))}
          </ul>
        </CardContent>
      </Card>

      {problem && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
          {problem.message}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-8">
        <Button
          variant="secondary"
          loading={save.isPending}
          onClick={() => save.mutate(undefined, { onSuccess: () => toast.success("Saved. You can come back to this link any time.") })}
        >
          Save and finish later
        </Button>
        <Button size="lg" loading={submit.isPending} onClick={() => submit.mutate()}>
          Submit to HR
        </Button>
      </div>
    </Shell>
  );
}
