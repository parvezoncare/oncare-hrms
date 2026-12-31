"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Briefcase, CheckCircle2, Circle, GitBranch, MapPin, UserRound, Users } from "lucide-react";
import type { SetupSummaryDto } from "@peopleos/shared-types";
import { PunchCard } from "@/components/attendance/punch-card";
import { ErrorState } from "@/components/common/page";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const STATS = [
  { key: "employees", label: "Employees", href: "/employees", icon: UserRound, permission: "employee:read" },
  { key: "centres", label: "Centres", href: "/organization/centres", icon: MapPin, permission: "centre:read" },
  { key: "departments", label: "Departments", href: "/organization/departments", icon: GitBranch, permission: "department:read" },
  { key: "designations", label: "Posts", href: "/organization/designations", icon: Briefcase, permission: "designation:read" },
  { key: "users", label: "User accounts", href: "/admin/users", icon: Users, permission: "user:read" },
] as const;

const STEPS: { label: string; hint: string; href: string; done: (s: SetupSummaryDto) => boolean }[] = [
  { label: "Add your centres", hint: "The head office and each hospital.", href: "/organization/centres", done: (s) => s.centres > 0 },
  { label: "Define departments", hint: "Each centre has its own. Copy one hospital's list to the others.", href: "/organization/departments", done: (s) => s.departments > 0 },
  { label: "Define posts", hint: "Job titles within each department.", href: "/organization/designations", done: (s) => s.designations > 0 },
  { label: "Invite your HR team", hint: "Create accounts and give each person access to the right centres.", href: "/admin/users", done: (s) => s.users > 1 },
  { label: "Add your employees", hint: "Employee codes are generated automatically (ONC001, ONC002 …).", href: "/employees", done: (s) => s.employees > 0 },
];

export default function DashboardPage() {
  const { user, can } = useAuth();
  const canSeeOrg = can("organization:read");
  const summary = useQuery({ queryKey: ["setup-summary"], queryFn: () => api.organization.setupSummary(), enabled: canSeeOrg });
  const approvals = useQuery({ queryKey: ["approvals", "summary"], queryFn: () => api.approvals.summary(), enabled: can("leave:approve") || can("attendance:approve") || can("expense:approve"), refetchInterval: 120_000 });
  const pending = approvals.data?.pending ?? 0;
  const firstName = user.displayName.split(" ")[0];
  const stats = STATS.filter((s) => can(s.permission));

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-xl bg-gradient-to-r from-[#7126d9] via-[#5b2bd0] to-[#2f2a9e] px-6 py-7 text-white shadow-card sm:px-8">
        <div className="pointer-events-none absolute -right-10 -top-16 size-56 rounded-full bg-white/10 blur-2xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-20 right-24 size-48 rounded-full bg-fuchsia-300/20 blur-3xl" aria-hidden />
        <p className="text-[13px] text-violet-100/80">Oncare Cancer Care Centre</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Welcome, {firstName}</h1>
        <p className="mt-1.5 max-w-xl text-[13px] text-violet-100/85">Here’s where your workspace stands today.</p>
      </section>

      {can("attendance:punch") && <PunchCard compact />}
      {pending > 0 && (
        <Link href="/approvals" className="flex items-center gap-3 rounded-xl border border-warning/30 bg-warning-soft px-5 py-3.5 text-[13px] transition-colors hover:border-warning/60">
          <span className="font-semibold text-warning">{pending} waiting for your approval</span>
          <span className="text-muted">Leave requests and attendance corrections from your team.</span>
          <ArrowRight className="ml-auto size-4 text-warning" aria-hidden />
        </Link>
      )}
      {can("recruitment:request") && (
        <Link href="/recruitment/requests" className="flex items-center gap-3 rounded-xl border border-border bg-surface px-5 py-3.5 text-[13px] shadow-card transition-colors hover:border-primary/40">
          <span className="font-semibold">Need someone for your team?</span>
          <span className="text-muted">Ask for a hire. HR and then the Super Admin approve it.</span>
          <ArrowRight className="ml-auto size-4 text-primary" aria-hidden />
        </Link>
      )}
      {!canSeeOrg ? (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="text-sm font-medium">Your account is active.</p>
            <p className="mx-auto mt-1 max-w-md text-[13px] text-muted">Self-service features such as attendance, leave and payslips arrive in upcoming releases. Ask your HR administrator if you expected to see more here.</p>
          </CardContent>
        </Card>
      ) : summary.isError ? (
        <ErrorState message={errorMessage(summary.error)} onRetry={() => summary.refetch()} />
      ) : (
        <>
          <section aria-label="Organization summary" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {stats.map((s) => (
              <Link key={s.key} href={s.href} className="group rounded-xl border border-border bg-surface p-4 shadow-card transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-pop">
                <div className="flex items-center justify-between">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-primary-soft text-primary">
                    <s.icon className="size-[18px]" aria-hidden />
                  </span>
                  <ArrowRight className="size-4 text-subtle opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                </div>
                {summary.isLoading ? <Skeleton className="mt-4 h-8 w-10" /> : <p className="mt-4 text-3xl font-semibold tabular-nums text-foreground">{summary.data?.[s.key] ?? 0}</p>}
                <p className="mt-0.5 text-[13px] text-muted">{s.label}</p>
              </Link>
            ))}
          </section>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Getting started</CardTitle>
                <CardDescription>Set up your organization structure before adding employees.</CardDescription>
              </div>
            </CardHeader>
            <ul className="divide-y divide-border">
              {STEPS.map((step) => {
                const done = summary.data ? step.done(summary.data) : false;
                return (
                  <li key={step.label}>
                    <Link href={step.href} className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-primary-soft/50">
                      {done ? <CheckCircle2 className="size-5 shrink-0 text-primary" aria-label="Done" /> : <Circle className="size-5 shrink-0 text-border-strong" aria-label="Not done" />}
                      <div className="min-w-0 flex-1">
                        <p className={cn("text-[13px] font-medium", done && "text-muted line-through decoration-border-strong")}>{step.label}</p>
                        <p className="text-xs text-subtle">{step.hint}</p>
                      </div>
                      <ArrowRight className="size-4 text-subtle" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
