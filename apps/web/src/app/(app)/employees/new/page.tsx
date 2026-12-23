"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { employeeCreateSchema } from "@peopleos/validation";
import { CREATE_DEFAULTS, EmployeeFormSections, applyServerErrors, useEmployeeForm } from "@/components/employees/employee-form";
import { PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function NewEmployeePage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { can } = useAuth();
  const form = useEmployeeForm(employeeCreateSchema, CREATE_DEFAULTS);

  const create = useMutation({
    mutationFn: (values: unknown) => api.employees.create(values),
    onSuccess: (e) => {
      toast.success(`${e.firstName} ${e.lastName} added as ${e.employeeCode}`);
      void qc.invalidateQueries({ queryKey: ["employees"] });
      void qc.invalidateQueries({ queryKey: ["setup-summary"] });
      router.push(`/employees/${e.id}`);
    },
    onError: (e) => {
      if (!applyServerErrors(form, e)) toast.error(errorMessage(e));
      else toast.error("Please fix the highlighted fields.");
    },
  });

  if (!can("employee:create")) {
    return <PageHeader title="Add employee" description="You do not have permission to add employees." />;
  }
  return (
    <form noValidate onSubmit={form.handleSubmit((v) => create.mutate(v))} className="mx-auto max-w-3xl">
      <PageHeader title="Add employee" description="The employee code (ONC-001, ONC-002 …) is generated automatically when you save." />
      <EmployeeFormSections form={form} mode="create" canSensitive={can("employee:read_sensitive")} />
      <div className="sticky bottom-0 -mx-4 mt-6 flex justify-end gap-2 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <Button asChild variant="secondary">
          <Link href="/employees">Cancel</Link>
        </Button>
        <Button type="submit" loading={create.isPending}>
          Add employee
        </Button>
      </div>
    </form>
  );
}
