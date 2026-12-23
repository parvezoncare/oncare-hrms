"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search, Upload, UserRound } from "lucide-react";
import type { EmployeeListItemDto } from "@peopleos/shared-types";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { EmployeeAvatar } from "@/components/employees/employee-avatar";
import { EMPLOYMENT_TYPE_LABEL, STATUS_LABEL, fullName } from "@/components/employees/options";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useDebounced } from "@/lib/hooks";

const PAGE_SIZE = 20;

export default function EmployeesPage() {
  const { can } = useAuth();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [centreId, setCentreId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [status, setStatus] = useState("");
  const [employmentType, setEmploymentType] = useState("");
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search);
  const reset = () => setPage(1);

  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }), enabled: can("centre:read") });
  const departments = useQuery({
    queryKey: ["departments", "filter-options", centreId],
    queryFn: () => api.departments.list({ centreId, pageSize: 100, isActive: "true" }),
    enabled: !!centreId && can("department:read"),
  });

  const params = { page, pageSize: PAGE_SIZE, search: debounced || undefined, centreId: centreId || undefined, departmentId: departmentId || undefined, status: status || undefined, employmentType: employmentType || undefined };
  const list = useQuery({ queryKey: ["employees", params], queryFn: () => api.employees.list(params), placeholderData: (p) => p });
  const filtered = Boolean(debounced || centreId || departmentId || status || employmentType);

  const columns: Column<EmployeeListItemDto>[] = [
    {
      key: "name",
      header: "Employee",
      cell: (e) => (
        <div className="flex items-center gap-3">
          <EmployeeAvatar id={e.id} name={fullName(e)} hasPhoto={e.hasPhoto} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-medium">{fullName(e)}</span>
              {e.missingProfile.length > 0 && (
                <Badge tone="warning" title={`Missing: ${e.missingProfile.join(", ")}`}>
                  Profile incomplete
                </Badge>
              )}
            </div>
            <div className="text-xs text-subtle">{e.employeeCode}</div>
          </div>
        </div>
      ),
    },
    {
      key: "post",
      header: "Post",
      cell: (e) =>
        e.employment ? (
          <div>
            <div>{e.employment.designation.name}</div>
            <div className="text-xs text-subtle">{e.employment.department.name}</div>
          </div>
        ) : (
          "—"
        ),
    },
    { key: "centre", header: "Centre", hideOnMobile: true, cell: (e) => e.employment?.centre.name ?? "—" },
    { key: "type", header: "Type", hideOnMobile: true, cell: (e) => (e.employment ? (EMPLOYMENT_TYPE_LABEL[e.employment.employmentType] ?? e.employment.employmentType) : "—") },
    { key: "contact", header: "Mobile", hideOnMobile: true, cell: (e) => <span className="tabular-nums text-muted">{e.mobile ?? "—"}</span> },
    { key: "status", header: "Status", cell: (e) => <Badge tone={STATUS_LABEL[e.status]?.tone ?? "neutral"}>{STATUS_LABEL[e.status]?.label ?? e.status}</Badge> },
  ];

  return (
    <>
      <PageHeader
        title="Employees"
        description="Everyone who works at Oncare. You only see the centres and teams your access covers."
        actions={
          can("employee:create") && (
            <>
              <Button asChild variant="secondary">
                <Link href="/employees/import">
                  <Upload /> Import
                </Link>
              </Button>
              <Button asChild>
                <Link href="/employees/new">
                  <Plus /> Add employee
                </Link>
              </Button>
            </>
          )
        }
      />
      <Card>
        <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_0.8fr_0.8fr]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                reset();
              }}
              placeholder="Search name, code, mobile or email…"
              className="pl-9"
              aria-label="Search employees"
            />
          </div>
          <Select
            value={centreId}
            onChange={(e) => {
              setCentreId(e.target.value);
              setDepartmentId("");
              reset();
            }}
            aria-label="Filter by centre"
          >
            <option value="">All centres</option>
            {(centres.data?.items ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select
            value={departmentId}
            onChange={(e) => {
              setDepartmentId(e.target.value);
              reset();
            }}
            disabled={!centreId}
            aria-label="Filter by department"
          >
            <option value="">{centreId ? "All departments" : "Choose a centre first"}</option>
            {(departments.data?.items ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
          <Select
            value={employmentType}
            onChange={(e) => {
              setEmploymentType(e.target.value);
              reset();
            }}
            aria-label="Filter by employment type"
          >
            <option value="">All types</option>
            {Object.entries(EMPLOYMENT_TYPE_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              reset();
            }}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="ARCHIVED">Archived</option>
          </Select>
        </div>
        {list.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={list.data?.items}
            loading={list.isLoading}
            page={page}
            pageSize={PAGE_SIZE}
            total={list.data?.total}
            onPageChange={setPage}
            onRowClick={(e) => router.push(`/employees/${e.id}`)}
            empty={
              filtered ? (
                <DefaultEmpty title="No employees match your filters" description="Try a different search or clear the filters." />
              ) : (
                <DefaultEmpty
                  title="No employees yet"
                  description={can("employee:create") ? "Add the first employee. Set up centres, departments and posts first if you have not." : "Nobody is visible to you yet."}
                  action={
                    can("employee:create") && (
                      <Button asChild>
                        <Link href="/employees/new">
                          <UserRound /> Add employee
                        </Link>
                      </Button>
                    )
                  }
                />
              )
            }
          />
        )}
      </Card>
    </>
  );
}
