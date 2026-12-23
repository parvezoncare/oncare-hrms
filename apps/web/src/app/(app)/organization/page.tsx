"use client";

import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, type FieldValues, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { organizationUpdateSchema } from "@peopleos/validation";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ApiError, api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { EmailCard } from "./email-card";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function CompanyProfilePage() {
  const { can } = useAuth();
  const canManage = can("organization:manage");
  const qc = useQueryClient();
  const org = useQuery({ queryKey: ["organization"], queryFn: () => api.organization.get() });
  const form = useForm<FieldValues>({ resolver: zodResolver(organizationUpdateSchema as never) as Resolver<FieldValues> });

  useEffect(() => {
    if (org.data) {
      const d = org.data;
      form.reset({
        name: d.name,
        legalName: d.legalName ?? "",
        timezone: d.timezone,
        fiscalYearStartMonth: d.fiscalYearStartMonth,
        brandColor: d.brandColor,
        pan: d.pan ?? "",
        tan: d.tan ?? "",
        gstin: d.gstin ?? "",
        cin: d.cin ?? "",
        addressLine1: d.addressLine1 ?? "",
        addressLine2: d.addressLine2 ?? "",
        city: d.city ?? "",
        state: d.state ?? "",
        postalCode: d.postalCode ?? "",
      });
    }
  }, [org.data, form]);

  const save = useMutation({
    mutationFn: (v: FieldValues) => api.organization.update(v),
    onSuccess: () => {
      toast.success("Company profile saved");
      void qc.invalidateQueries({ queryKey: ["organization"] });
    },
    onError: (e) => {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) for (const [k, v] of Object.entries(e.fieldErrors)) form.setError(k, { message: v });
      else toast.error(errorMessage(e));
    },
  });
  const { errors } = form.formState;
  const err = (k: string) => errors[k]?.message as string | undefined;
  const text = (name: string, label: string, props: { help?: string; placeholder?: string; wide?: boolean; required?: boolean; mono?: boolean } = {}) => (
    <Field label={label} htmlFor={name} error={err(name)} help={props.help} required={props.required} className={props.wide ? "sm:col-span-2" : undefined}>
      <Input id={name} disabled={!canManage} placeholder={props.placeholder} className={props.mono ? "font-mono uppercase" : undefined} aria-invalid={!!err(name)} {...form.register(name)} />
    </Field>
  );

  return (
    <>
      <PageHeader title="Company profile" description="Oncare’s company details. Centres, departments and policies are managed in their own sections." />
      {org.isError ? (
        <ErrorState message={errorMessage(org.error)} onRetry={() => org.refetch()} />
      ) : org.isLoading ? (
        <Card className="max-w-3xl">
          <CardContent className="space-y-4 py-6">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-2/3" />
          </CardContent>
        </Card>
      ) : (
        <>
        <form className="max-w-3xl space-y-6" noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))}>
          <Card>
            <CardHeader>
              <div>
                <CardTitle>General</CardTitle>
                <CardDescription>{canManage ? "These details appear across the product." : "You have read-only access to these settings."}</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {text("name", "Company name", { required: true })}
              {text("legalName", "Registered name", { placeholder: "Oncare Cancer Care Private Limited" })}
              {text("timezone", "Default time zone", { help: "IANA name, for example Asia/Kolkata." })}
              <Field label="Financial year starts in" htmlFor="fiscalYearStartMonth" error={err("fiscalYearStartMonth")} help="April for the Indian financial year.">
                <Select id="fiscalYearStartMonth" disabled={!canManage} {...form.register("fiscalYearStartMonth", { valueAsNumber: true })}>
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Brand colour" htmlFor="brandColor" error={err("brandColor")} help="Used on payslips and letters, which arrive with the payroll and documents modules.">
                <div className="flex items-center gap-2">
                  <span className="size-9 shrink-0 rounded-md border border-border-strong" style={{ background: form.watch("brandColor") }} aria-hidden />
                  <Input id="brandColor" disabled={!canManage} className="font-mono" {...form.register("brandColor")} />
                </div>
              </Field>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Statutory details</CardTitle>
                <CardDescription>Used for payroll, PF/ESI and tax filings. Visible only to people who can view the company profile.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {text("pan", "PAN", { placeholder: "ABCDE1234F", mono: true })}
              {text("tan", "TAN", { placeholder: "ABCD12345E", mono: true })}
              {text("gstin", "GSTIN", { placeholder: "07ABCDE1234F1Z5", mono: true })}
              {text("cin", "CIN", { mono: true })}
              {text("addressLine1", "Registered address", { wide: true })}
              {text("addressLine2", "Address line 2", { wide: true })}
              {text("city", "City")}
              {text("state", "State")}
              {text("postalCode", "PIN code", { placeholder: "110001" })}
            </CardContent>
          </Card>

          {canManage && (
            <div className="flex justify-end">
              <Button type="submit" loading={save.isPending} disabled={!form.formState.isDirty}>
                Save changes
              </Button>
            </div>
          )}
        </form>
          {canManage && (
            <div className="mt-6 max-w-3xl">
              <EmailCard />
            </div>
          )}
        </>
      )}
    </>
  );
}
