"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { PerformanceGoalDto, PerformanceReviewDto } from "@peopleos/shared-types";
import { performanceGoalInputSchema } from "@peopleos/validation";
import { longDate } from "@/components/attendance/format";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Rating, RatingSelect, StatusBadge } from "@/components/performance/performance-meta";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/utils";

function GoalDialog({ review, goal, onClose, onSaved }: { review: PerformanceReviewDto; goal: PerformanceGoalDto | null; onClose: () => void; onSaved: (r: PerformanceReviewDto) => void }) {
  const left = 100 - review.totalWeight + (goal?.weight ?? 0);
  const [v, setV] = useState({ title: goal?.title ?? "", description: goal?.description ?? "", weight: goal ? String(goal.weight) : String(Math.min(left, 25)), progress: goal ? String(goal.progress) : "0" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => {
      const parsed = performanceGoalInputSchema.safeParse(v);
      if (!parsed.success) {
        const found: Record<string, string> = {};
        for (const i of parsed.error.issues) found[String(i.path[0])] ??= i.message;
        setErrors(found);
        throw new Error("");
      }
      setErrors({});
      return goal ? api.performance.updateGoal(goal.id, v) : api.performance.addGoal(review.id, v);
    },
    onSuccess: (r) => {
      onSaved(r);
      onClose();
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });
  const set = (k: string, val: string) => setV((x) => ({ ...x, [k]: val }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{goal ? "Edit goal" : "Add a goal"}</DialogTitle>
            <DialogDescription>What you want to achieve this cycle, and how much of the review it counts for. {left}% is left to give.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Goal" htmlFor="g-title" required error={errors.title}>
              <Input id="g-title" value={v.title} maxLength={120} onChange={(e) => set("title", e.target.value)} />
            </Field>
            <Field label="Details" htmlFor="g-desc" help="How you will know it is done." error={errors.description}>
              <Textarea id="g-desc" rows={3} value={v.description} onChange={(e) => set("description", e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Weight (%)" htmlFor="g-weight" required error={errors.weight}>
                <Input id="g-weight" inputMode="numeric" value={v.weight} onChange={(e) => set("weight", e.target.value)} />
              </Field>
              <Field label="Progress so far (%)" htmlFor="g-progress" error={errors.progress}>
                <Input id="g-progress" inputMode="numeric" value={v.progress} onChange={(e) => set("progress", e.target.value)} />
              </Field>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {goal ? "Save goal" : "Add goal"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function GoalCard({ goal, review, onEdit, onRemove }: { goal: PerformanceGoalDto; review: PerformanceReviewDto; onEdit: () => void; onRemove: () => void }) {
  return (
    <li className="rounded-lg border border-border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{goal.title}</p>
          {goal.description && <p className="mt-0.5 whitespace-pre-line text-[13px] text-muted">{goal.description}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge tone="neutral">{goal.weight}%</Badge>
          {review.can.editGoals && (
            <>
              <button type="button" onClick={onEdit} aria-label={`Edit goal ${goal.title}`} className="rounded p-1.5 text-subtle hover:bg-surface-muted hover:text-foreground">
                <Pencil className="size-4" aria-hidden />
              </button>
              <button type="button" onClick={onRemove} aria-label={`Remove goal ${goal.title}`} className="rounded p-1.5 text-subtle hover:bg-surface-muted hover:text-danger">
                <Trash2 className="size-4" aria-hidden />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-valuenow={goal.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Progress on ${goal.title}`}>
          <div className="h-full rounded-full bg-primary" style={{ width: `${goal.progress}%` }} />
        </div>
        <span className="w-10 text-right text-xs tabular-nums text-subtle">{goal.progress}%</span>
      </div>
      {goal.selfRating !== null && !review.can.submitSelf && (
        <p className="mt-3 text-[13px]">
          <span className="font-medium">Self rating: </span>
          <Rating value={goal.selfRating} />
          {goal.selfComment && <span className="block text-muted">{goal.selfComment}</span>}
        </p>
      )}
      {review.managerSideVisible && goal.managerRating !== null && (
        <p className="mt-2 text-[13px]">
          <span className="font-medium">Manager rating: </span>
          <Rating value={goal.managerRating} />
          {goal.managerComment && <span className="block text-muted">{goal.managerComment}</span>}
        </p>
      )}
    </li>
  );
}

function SelfReview({ review, onDone }: { review: PerformanceReviewDto; onDone: (r: PerformanceReviewDto) => void }) {
  const [rows, setRows] = useState<Record<string, { rating: string; comment: string }>>(() => Object.fromEntries(review.goals.map((g) => [g.id, { rating: g.selfRating ? String(g.selfRating) : "", comment: g.selfComment ?? "" }])));
  const [comment, setComment] = useState(review.selfComment ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [top, setTop] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => {
      const found: Record<string, string> = {};
      for (const g of review.goals) if (!rows[g.id]?.rating) found[g.id] = "Choose a rating from 1 to 5";
      setErrors(found);
      if (review.totalWeight !== 100) {
        setTop(`Your goal weights add up to ${review.totalWeight}%. They must add up to 100% before you submit.`);
        throw new Error("");
      }
      setTop(null);
      if (Object.keys(found).length > 0) throw new Error("");
      return api.performance.submitSelf(review.id, { goals: review.goals.map((g) => ({ id: g.id, selfRating: rows[g.id]!.rating, selfComment: rows[g.id]!.comment })), comment });
    },
    onSuccess: (r) => {
      toast.success("Self review sent to your manager");
      onDone(r);
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Rate yourself</CardTitle>
        <CardDescription>Rate each goal honestly. Your manager sees this and then adds their own rating. You cannot change goals after you submit.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {review.goals.length === 0 && <p className="text-[13px] text-muted">Add your goals first.</p>}
        {review.goals.map((g) => (
          <div key={g.id} className="grid gap-2 sm:grid-cols-[1fr_16rem]">
            <div>
              <p className="text-[13px] font-medium">{g.title}</p>
              <Input aria-label={`Comment on ${g.title}`} placeholder="What you achieved (optional)" className="mt-1" value={rows[g.id]?.comment ?? ""} onChange={(e) => setRows((x) => ({ ...x, [g.id]: { ...x[g.id]!, comment: e.target.value } }))} />
            </div>
            <RatingSelect id={`self-${g.id}`} label={`Your rating for ${g.title}`} value={rows[g.id]?.rating ?? ""} error={errors[g.id]} onChange={(val) => setRows((x) => ({ ...x, [g.id]: { ...x[g.id]!, rating: val } }))} />
          </div>
        ))}
        <Field label="Anything else you want your manager to know" htmlFor="self-comment">
          <Textarea id="self-comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
        {top && (
          <p role="alert" className="text-[13px] text-danger">
            {top}
          </p>
        )}
        <Button loading={send.isPending} disabled={review.goals.length === 0} onClick={() => send.mutate()}>
          Submit self review
        </Button>
      </CardContent>
    </Card>
  );
}

function ManagerReview({ review, onDone }: { review: PerformanceReviewDto; onDone: (r: PerformanceReviewDto) => void }) {
  const [rows, setRows] = useState<Record<string, { rating: string; comment: string }>>(() => Object.fromEntries(review.goals.map((g) => [g.id, { rating: g.managerRating ? String(g.managerRating) : "", comment: g.managerComment ?? "" }])));
  const [overall, setOverall] = useState(review.managerRating ? String(review.managerRating) : "");
  const [comment, setComment] = useState(review.managerComment ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const send = useMutation({
    mutationFn: () => {
      const found: Record<string, string> = {};
      for (const g of review.goals) if (!rows[g.id]?.rating) found[g.id] = "Choose a rating from 1 to 5";
      if (!overall) found.overall = "Choose an overall rating";
      if (!comment.trim()) found.comment = "Write a few words on the year";
      setErrors(found);
      if (Object.keys(found).length > 0) throw new Error("");
      return api.performance.submitManager(review.id, { goals: review.goals.map((g) => ({ id: g.id, managerRating: rows[g.id]!.rating, managerComment: rows[g.id]!.comment })), rating: overall, comment });
    },
    onSuccess: (r) => {
      toast.success("Review submitted");
      onDone(r);
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Your review of {review.employee.name}</CardTitle>
        <CardDescription>Rate each goal. The final rating is worked out from the goal ratings and their weights. The employee sees your side only after HR releases results.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {review.goals.map((g) => (
          <div key={g.id} className="grid gap-2 sm:grid-cols-[1fr_16rem]">
            <div>
              <p className="text-[13px] font-medium">
                {g.title} <span className="font-normal text-subtle">({g.weight}%)</span>
              </p>
              {g.selfRating !== null && (
                <p className="text-xs text-muted">
                  Self rating: <Rating value={g.selfRating} />
                  {g.selfComment ? ` · ${g.selfComment}` : ""}
                </p>
              )}
              <Input aria-label={`Your comment on ${g.title}`} placeholder="Your comment (optional)" className="mt-1" value={rows[g.id]?.comment ?? ""} onChange={(e) => setRows((x) => ({ ...x, [g.id]: { ...x[g.id]!, comment: e.target.value } }))} />
            </div>
            <RatingSelect id={`mgr-${g.id}`} label={`Your rating for ${g.title}`} value={rows[g.id]?.rating ?? ""} error={errors[g.id]} onChange={(val) => setRows((x) => ({ ...x, [g.id]: { ...x[g.id]!, rating: val } }))} />
          </div>
        ))}
        <div className="grid gap-2 border-t border-border pt-4 sm:grid-cols-[1fr_16rem]">
          <Field label="Overall comment" htmlFor="mgr-comment" required error={errors.comment}>
            <Textarea id="mgr-comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Field>
          <Field label="Overall rating" htmlFor="mgr-overall" required>
            <RatingSelect id="mgr-overall" label="Overall rating" value={overall} error={errors.overall} onChange={setOverall} />
          </Field>
        </div>
        <Button loading={send.isPending} onClick={() => send.mutate()}>
          Submit review
        </Button>
      </CardContent>
    </Card>
  );
}

export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { can } = useAuth();
  const [editing, setEditing] = useState<PerformanceGoalDto | "new" | null>(null);
  const q = useQuery({ queryKey: ["performance", "review", id], queryFn: () => api.performance.review(id) });
  const r = q.data;
  const update = (next: PerformanceReviewDto) => {
    qc.setQueryData(["performance", "review", id], next);
    void qc.invalidateQueries({ queryKey: ["performance", "mine"] });
    void qc.invalidateQueries({ queryKey: ["performance", "team"] });
  };
  const remove = useMutation({ mutationFn: (goalId: string) => api.performance.deleteGoal(goalId), onSuccess: (next) => { update(next); toast.success("Goal removed"); }, onError: (e) => toast.error(errorMessage(e)) });
  const reopen = useMutation({ mutationFn: () => api.performance.reopen(id), onSuccess: (next) => { update(next); toast.success("Sent back to the manager"); }, onError: (e) => toast.error(errorMessage(e)) });
  const mineOnly = r && !r.can.submitManager;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={can("performance:review") ? "/performance/team" : "/performance"} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> Back
      </Link>
      {q.isError ? (
        <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !r ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <PageHeader
            title={`${r.employee.name}: ${r.cycle.name}`}
            description={`${[r.employee.employeeCode, r.employee.designation, r.employee.centre].filter(Boolean).join(" · ")}. Cycle runs ${longDate(r.cycle.startDate)} to ${longDate(r.cycle.endDate)}.${r.manager ? ` Reporting manager: ${r.manager.name}.` : " No reporting manager, so HR reviews this."}`}
            actions={
              <>
                <StatusBadge status={r.status} />
                {can("performance:manage") && r.status === "COMPLETED" && r.cycle.status === "ACTIVE" && (
                  <Button variant="secondary" loading={reopen.isPending} onClick={() => reopen.mutate()}>
                    <RotateCcw /> Reopen
                  </Button>
                )}
              </>
            }
          />

          {r.status === "COMPLETED" && (
            <Card className="p-5">
              <h2 className="text-[13px] font-medium text-muted">Result</h2>
              {r.managerSideVisible ? (
                <div className="mt-2 space-y-1.5">
                  <p className="text-lg">
                    <Rating value={r.finalRating} />
                  </p>
                  <p className="text-[13px]">
                    <span className="font-medium">Manager&apos;s overall rating: </span>
                    <Rating value={r.managerRating} />
                  </p>
                  {r.managerComment && <p className="whitespace-pre-line text-[13px] text-muted">{r.managerComment}</p>}
                  {r.managerSubmittedAt && <p className="text-xs text-subtle">Reviewed {formatDateTime(r.managerSubmittedAt)}</p>}
                </div>
              ) : (
                <p className="mt-2 text-[13px]">Your manager has finished the review. The result is shared once HR releases it.</p>
              )}
            </Card>
          )}

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Goals</CardTitle>
                  <CardDescription>Weights add up to {r.totalWeight}% of 100%.</CardDescription>
                </div>
                {r.can.editGoals && (
                  <Button variant="secondary" size="sm" onClick={() => setEditing("new")} disabled={r.totalWeight >= 100 || r.goals.length >= 10}>
                    <Plus /> Add a goal
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {r.goals.length === 0 ? (
                <p className="text-[13px] text-muted">{r.can.editGoals ? "No goals yet. Add the things you will be reviewed on." : "No goals were set."}</p>
              ) : (
                <ul className="space-y-3" aria-label="Goals">
                  {r.goals.map((g) => (
                    <GoalCard key={g.id} goal={g} review={r} onEdit={() => setEditing(g)} onRemove={() => remove.mutate(g.id)} />
                  ))}
                </ul>
              )}
              {r.selfComment && !r.can.submitSelf && (
                <p className="mt-4 text-[13px]">
                  <span className="font-medium">Self review comment: </span>
                  <span className="whitespace-pre-line text-muted">{r.selfComment}</span>
                </p>
              )}
            </CardContent>
          </Card>

          {r.can.submitSelf && <SelfReview key={`self-${r.goals.map((g) => g.id).join(",")}`} review={r} onDone={update} />}
          {r.can.submitManager && <ManagerReview key={`mgr-${r.id}`} review={r} onDone={update} />}
          {mineOnly && r.status === "MANAGER_PENDING" && !r.can.submitManager && <p className="text-[13px] text-muted">Your self review is with your manager.</p>}
          {editing && <GoalDialog review={r} goal={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={update} />}
        </>
      )}
    </div>
  );
}
