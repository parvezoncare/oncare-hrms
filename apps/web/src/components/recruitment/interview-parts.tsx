"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Star } from "lucide-react";
import { toast } from "sonner";
import type { InterviewDto } from "@peopleos/shared-types";
import { interviewFeedbackSchema } from "@peopleos/validation";
import { RatingSelect } from "@/components/performance/performance-meta";
import { MODES, RECOMMENDATIONS, dateTime } from "@/components/recruitment/recruitment-meta";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
export function FeedbackDialog({ interview, onClose }: { interview: InterviewDto; onClose: () => void }) {
  const [v, setV] = useState({ rating: "", recommendation: "", comment: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () => {
      const p = interviewFeedbackSchema.safeParse(v);
      const found: Record<string, string> = {};
      if (!p.success) for (const i of p.error.issues) found[String(i.path[0])] ??= i.message;
      setErrors(found);
      if (!p.success) throw new Error("");
      return api.recruitment.feedback(interview.id, v);
    },
    onSuccess: () => {
      toast.success("Feedback saved");
      void qc.invalidateQueries({ queryKey: ["recruitment"] });
      onClose();
    },
    onError: (e) => {
      const m = errorMessage(e);
      if (m) toast.error(m);
    },
  });  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <DialogHeader>
            <DialogTitle>Feedback: {interview.round}</DialogTitle>
            <DialogDescription>Give your own view. You see your colleagues&apos; feedback after you submit yours. You cannot change it afterwards.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field label="Rating" htmlFor="fb-rating" required>
              <RatingSelect id="fb-rating" label="Rating" value={v.rating} error={errors.rating} onChange={(val) => setV({ ...v, rating: val })} />
            </Field>
            <Field label="Recommendation" htmlFor="fb-rec" required error={errors.recommendation}>
              <Select id="fb-rec" value={v.recommendation} onChange={(e) => setV({ ...v, recommendation: e.target.value })}>
                <option value="">Choose…</option>
                {Object.entries(RECOMMENDATIONS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Comments" htmlFor="fb-comment" required error={errors.comment}>
              <Textarea id="fb-comment" rows={4} value={v.comment} onChange={(e) => setV({ ...v, comment: e.target.value })} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={save.isPending}>Submit feedback</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function InterviewCard({ i, onFeedback, onCancel, cancelling }: { i: InterviewDto; onFeedback: (i: InterviewDto) => void; onCancel?: (i: InterviewDto) => void; cancelling?: boolean }) {
  return (
    <div className="rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{i.round}</p>
          <p className="text-xs text-subtle">
            {dateTime(i.scheduledAt)} · {i.durationMinutes} min · {MODES[i.mode]}
            {i.location ? ` · ${i.location}` : ""}
          </p>
        </div>
        <Badge tone={i.status === "COMPLETED" ? "success" : i.status === "CANCELLED" ? "neutral" : "warning"}>{i.status === "COMPLETED" ? "Done" : i.status === "CANCELLED" ? "Cancelled" : "Scheduled"}</Badge>
      </div>
      <p className="mt-2 flex flex-wrap gap-1.5 text-xs">
        {i.interviewers.map((p) => (
          <Badge key={p.id} tone={p.submitted ? "success" : "neutral"}>
            {p.submitted && <Check className="size-3" aria-hidden />} {p.name}
          </Badge>
        ))}
      </p>
      {i.feedback.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label={`Feedback for ${i.round}`}>
          {i.feedback.map((f) => (
            <li key={f.interviewer.id} className="rounded-md bg-surface-muted/60 p-3 text-[13px]">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {f.interviewer.name}
                <span className="inline-flex items-center gap-0.5 text-xs text-muted">
                  <Star className="size-3 text-warning" aria-hidden /> {f.rating}/5
                </span>
                <Badge tone={f.recommendation === "HIRE" ? "success" : f.recommendation === "MAYBE" ? "warning" : "danger"}>{RECOMMENDATIONS[f.recommendation]}</Badge>
              </p>
              <p className="mt-1 whitespace-pre-line text-muted">{f.comment}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex gap-2">
        {i.can.feedback && (
          <Button size="sm" aria-label={`Give feedback on ${i.round}`} onClick={() => onFeedback(i)}>
            Give feedback
          </Button>
        )}
        {i.can.cancel && onCancel && (
          <Button size="sm" variant="secondary" loading={cancelling} aria-label={`Cancel ${i.round}`} onClick={() => onCancel(i)}>
            Cancel interview
          </Button>
        )}
      </div>
    </div>
  );
}

