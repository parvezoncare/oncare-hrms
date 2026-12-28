"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { toast } from "sonner";
import type { OnboardingAssignee, OnboardingDto } from "@peopleos/shared-types";
import { longDate } from "@/components/attendance/format";
import { Badge } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

export const ASSIGNEE: Record<OnboardingAssignee, string> = { EMPLOYEE: "The employee", MANAGER: "Reporting manager", HR: "HR", IT: "IT", FINANCE: "Finance" };

export function ProgressBar({ done, total, className }: { done: number; total: number; className?: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-20 text-right text-xs tabular-nums text-subtle">
        {done} of {total}
      </span>
    </div>
  );
}

/** The tasks of one checklist, each with a box that the right person can tick. */
export function Checklist({ onboarding, queryKey }: { onboarding: OnboardingDto; queryKey: unknown[] }) {
  const qc = useQueryClient();
  const toggle = useMutation({
    mutationFn: ({ key, done }: { key: string; done: boolean }) => api.onboarding.setTask(onboarding.id, key, { done }),
    onSuccess: (next) => {
      qc.setQueryData(queryKey, (old: unknown) => (old && typeof old === "object" && "item" in old ? { item: next } : next));
      void qc.invalidateQueries({ queryKey: ["onboarding"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <ul className="divide-y divide-border" aria-label={`Onboarding tasks for ${onboarding.employee.name}`}>
      {onboarding.tasks.map((t) => (
        <li key={t.key} className="flex items-start gap-3 px-5 py-3.5">
          <button
            type="button"
            role="checkbox"
            aria-checked={t.done}
            aria-label={`${t.done ? "Mark not done" : "Mark done"}: ${t.title}`}
            disabled={!t.canToggle || (toggle.isPending && toggle.variables?.key === t.key)}
            onClick={() => toggle.mutate({ key: t.key, done: !t.done })}
            className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border transition-colors", t.done ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-surface", t.canToggle ? "cursor-pointer hover:border-primary" : "cursor-not-allowed opacity-60")}
          >
            {t.done && <Check className="size-3.5" aria-hidden />}
          </button>
          <div className="min-w-0 flex-1">
            <p className={cn("text-[14px] font-medium", t.done && "text-subtle line-through")}>{t.title}</p>
            {t.description && <p className="mt-0.5 text-[13px] text-muted">{t.description}</p>}
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-subtle">
              <Badge tone="neutral">{ASSIGNEE[t.assignee]}</Badge>
              {t.done ? <span>Done {t.doneBy ? `by ${t.doneBy}` : ""}</span> : <span className={t.overdue ? "font-medium text-danger" : undefined}>{t.overdue ? "Overdue, " : "Due "}{longDate(t.dueDate)}</span>}
              {t.note && <span>· {t.note}</span>}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}