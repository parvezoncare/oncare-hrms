"use client";

import type { ReactNode } from "react";
import { Controller, useForm, type FieldValues, type Resolver, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import type { EmployeeDto } from "@peopleos/shared-types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { ApiError } from "@/lib/api";
import { CustomFieldInputs, customFieldDefaults } from "./custom-fields";
import { EmployeePicker } from "./employee-picker";
import { EmploymentFields } from "./employment-fields";
import { BLOOD_GROUP_OPTIONS, ERROR_CODE_FIELD, GENDER_OPTIONS, MARITAL_OPTIONS } from "./options";

export function useEmployeeForm(schema: z.ZodType, defaultValues: FieldValues) {
  return useForm<FieldValues>({ resolver: zodResolver(schema as never) as Resolver<FieldValues>, defaultValues });
}

export const CREATE_DEFAULTS: FieldValues = {
  firstName: "",
  lastName: "",
  gender: "",
  dateOfBirth: "",
  maritalStatus: "",
  bloodGroup: "",
  mobile: "",
  alternateMobile: "",
  workEmail: "",
  personalEmail: "",
  currentAddress: "",
  permanentAddress: "",
  emergencyContactName: "",
  emergencyContactRelation: "",
  emergencyContactPhone: "",
  dateOfJoining: "",
  probationEndDate: "",
  centreId: "",
  departmentId: "",
  designationId: "",
  employmentType: "FULL_TIME",
  reportingManagerId: null,
  pan: "",
  aadhaar: "",
  uan: "",
  esiNumber: "",
  bankName: "",
  bankAccountHolder: "",
  bankAccountNumber: "",
  bankIfsc: "",
  customFields: {},
};

/** Form values for editing: sensitive fields start blank (blank means "keep the stored value"). */
export function editDefaults(e: EmployeeDto): FieldValues {
  return {
    firstName: e.firstName,
    lastName: e.lastName,
    gender: e.gender ?? "",
    dateOfBirth: e.dateOfBirth ?? "",
    maritalStatus: e.maritalStatus ?? "",
    bloodGroup: e.bloodGroup ?? "",
    mobile: e.mobile ?? "",
    alternateMobile: e.alternateMobile ?? "",
    workEmail: e.workEmail ?? "",
    personalEmail: e.personalEmail ?? "",
    currentAddress: e.currentAddress ?? "",
    permanentAddress: e.permanentAddress ?? "",
    emergencyContactName: e.emergencyContactName ?? "",
    emergencyContactRelation: e.emergencyContactRelation ?? "",
    emergencyContactPhone: e.emergencyContactPhone ?? "",
    probationEndDate: e.probationEndDate ?? "",
    leaveApproverId: e.leaveApprover?.id ?? null,
    confirmationDate: e.confirmationDate ?? "",
    pan: "",
    aadhaar: "",
    uan: "",
    esiNumber: "",
    bankName: "",
    bankAccountHolder: "",
    bankAccountNumber: "",
    bankIfsc: "",
    customFields: customFieldDefaults(e.customFields),
  };
}

/** Puts server-side validation and business-rule errors next to the right field; true if handled. */
export function applyServerErrors(form: UseFormReturn<FieldValues>, e: unknown): boolean {
  if (!(e instanceof ApiError)) return false;
  let handled = false;
  for (const [path, message] of Object.entries(e.fieldErrors)) {
    form.setError(path, { message });
    handled = true;
  }
  // Custom-field problems name the field (or fields) in the error details.
  if (e.code.startsWith("CUSTOM_FIELD")) {
    const d = e.details as { key?: string; keys?: string[] } | undefined;
    for (const k of d?.keys ?? (d?.key ? [d.key] : [])) {
      form.setError(`customFields.${k}`, { message: e.message });
      handled = true;
    }
  }
  const field = ERROR_CODE_FIELD[e.code];
  if (field) {
    form.setError(field, { message: e.message });
    handled = true;
  }
  return handled;
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">{children}</CardContent>
    </Card>
  );
}

export function EmployeeFormSections({
  form,
  mode,
  canSensitive,
  employee,
}: {
  form: UseFormReturn<FieldValues>;
  mode: "create" | "edit";
  canSensitive: boolean;
  employee?: EmployeeDto;
}) {
  const { register, formState, control } = form;
  const err = (k: string) => formState.errors[k]?.message as string | undefined;

  const text = (name: string, label: string, p: { required?: boolean; type?: string; placeholder?: string; help?: string; wide?: boolean; mono?: boolean; autoComplete?: string } = {}) => (
    <Field label={label} htmlFor={name} error={err(name)} required={p.required} help={p.help} className={p.wide ? "sm:col-span-2" : undefined}>
      <Input id={name} type={p.type ?? "text"} placeholder={p.placeholder} autoComplete={p.autoComplete ?? "off"} className={p.mono ? "font-mono" : undefined} aria-invalid={!!err(name)} {...register(name)} />
    </Field>
  );
  const select = (name: string, label: string, options: { value: string; label: string }[], p: { required?: boolean } = {}) => (
    <Field label={label} htmlFor={name} error={err(name)} required={p.required}>
      <Select id={name} aria-invalid={!!err(name)} {...register(name)}>
        <option value="">{p.required ? "Select…" : "Not specified"}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </Field>
  );
  const keepHint = (has: boolean, masked: string | null) => (mode === "edit" && has ? `Stored (${masked ?? "hidden"}). Leave blank to keep it.` : undefined);
  const s = employee?.sensitive;

  return (
    <div className="space-y-6">
      <Section title="Personal details" description="Required for every employee.">
        {text("firstName", "First name", { required: true, autoComplete: "given-name" })}
        {text("lastName", "Last name", { required: true, autoComplete: "family-name" })}
        {select("gender", "Gender", GENDER_OPTIONS, { required: true })}
        {text("dateOfBirth", "Date of birth", { required: true, type: "date", help: "Employees must be at least 18." })}
        {select("maritalStatus", "Marital status", MARITAL_OPTIONS)}
        {select("bloodGroup", "Blood group", BLOOD_GROUP_OPTIONS)}
      </Section>

      <Section title="Contact" description="A mobile number is required. A work email is needed only if the person will sign in.">
        {text("mobile", "Mobile number", { required: true, type: "tel", placeholder: "98765 43210", autoComplete: "tel" })}
        {text("alternateMobile", "Alternate mobile", { type: "tel" })}
        {text("workEmail", "Work email", { type: "email", help: "Used for sign-in and email notifications." })}
        {text("personalEmail", "Personal email", { type: "email" })}
        <Field label="Current address" htmlFor="currentAddress" error={err("currentAddress")} className="sm:col-span-2">
          <Textarea id="currentAddress" rows={2} {...register("currentAddress")} />
        </Field>
        <Field label="Permanent address" htmlFor="permanentAddress" error={err("permanentAddress")} className="sm:col-span-2">
          <Textarea id="permanentAddress" rows={2} {...register("permanentAddress")} />
        </Field>
      </Section>

      <Section title="Emergency contact" description="Enter all three or leave all blank.">
        {text("emergencyContactName", "Name")}
        {text("emergencyContactRelation", "Relation", { placeholder: "Spouse, parent…" })}
        {text("emergencyContactPhone", "Phone", { type: "tel" })}
      </Section>

      {mode === "create" ? (
        <Section title="Employment" description="Where and how this person works. Changing these later creates a history entry.">
          {text("dateOfJoining", "Date of joining", { required: true, type: "date" })}
          {text("probationEndDate", "Probation ends on", { type: "date" })}
          <div className="sm:col-span-2">
            <EmploymentFields form={form} />
          </div>
        </Section>
      ) : (
        <>
          <Section title="Probation" description="Dates here do not change where the person works. Use Transfer for that.">
            {text("probationEndDate", "Probation ends on", { type: "date" })}
            {text("confirmationDate", "Confirmation date", { type: "date" })}
          </Section>
          <Section title="Approvals" description="Who decides this person's leave. Their reporting manager and anyone whose access covers them can always decide too.">
            <Field label="Leave approver" htmlFor="leaveApproverId" error={err("leaveApproverId")} help="Optional. Add someone who should decide this person's leave in addition." className="sm:col-span-2">
              <Controller
                control={control}
                name="leaveApproverId"
                render={({ field }) => (
                  <EmployeePicker
                    id="leaveApproverId"
                    excludeId={employee?.id}
                    invalid={!!err("leaveApproverId")}
                    value={field.value ? { id: field.value as string, label: employee?.leaveApprover && employee.leaveApprover.id === field.value ? `${employee.leaveApprover.name} (${employee.leaveApprover.employeeCode})` : "Selected approver" } : null}
                    onChange={(v) => field.onChange(v?.id ?? null)}
                  />
                )}
              />
            </Field>
          </Section>
        </>
      )}

      {canSensitive ? (
        <Section title="Statutory and bank details" description="Needed before payroll can run. Encrypted at rest and visible only to people with permission.">
          {text("pan", "PAN", { placeholder: "ABCDE1234F", mono: true, help: keepHint(!!s?.has.pan, s?.pan ?? null) })}
          {text("aadhaar", "Aadhaar number", { placeholder: "1234 5678 9012", mono: true, help: keepHint(!!s?.has.aadhaar, s?.aadhaar ?? null) })}
          {text("uan", "UAN (PF)", { mono: true, help: keepHint(!!s?.has.uan, s?.uan ?? null) })}
          {text("esiNumber", "ESI number", { mono: true, help: keepHint(!!s?.has.esiNumber, s?.esiNumber ?? null) })}
          {text("bankName", "Bank name")}
          {text("bankAccountHolder", "Account holder name")}
          {text("bankAccountNumber", "Account number", { mono: true, help: keepHint(!!s?.has.bank, s?.bankAccountNumber ?? null) })}
          {text("bankIfsc", "IFSC code", { placeholder: "SBIN0001234", mono: true })}
        </Section>
      ) : (
        <Card>
          <CardContent className="py-4 text-[13px] text-muted">PAN, Aadhaar and bank details are entered by an HR administrator with access to sensitive information.</CardContent>
        </Card>
      )}

      <CustomFieldInputs form={form} canSensitive={canSensitive} />
    </div>
  );
}
