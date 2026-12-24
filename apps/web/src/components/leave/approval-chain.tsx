import { Check, X } from "lucide-react";
import type { ApprovalProgressDto, RequestStatus } from "@peopleos/shared-types";
import { cn } from "@/lib/utils";

/** The steps a request has to pass, with the ones already approved ticked. Shown only for requests with more than one step. */
export function ApprovalChain({ approval, status, className }: { approval: ApprovalProgressDto; status: RequestStatus; className?: string }) {
  if (approval.steps.length < 2) return null;
  return (
    <ol className={cn("flex flex-wrap items-center gap-1 text-[11px]", className)} aria-label="Approval steps">
      {approval.steps.map((s, i) => {
        const approvedBy = approval.trail.find((t) => t.step === i && t.decision === "APPROVE");
        const rejectedBy = approval.trail.find((t) => t.step === i && t.decision === "REJECT");
        const current = status === "PENDING" && i === approval.step;
        return (
          <li
            key={i}
            title={approvedBy ? `Approved by ${approvedBy.name}` : rejectedBy ? `Rejected by ${rejectedBy.name}` : current ? "Waiting here" : "Not reached yet"}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5",
              approvedBy ? "border-success/30 bg-success-soft text-success" : rejectedBy ? "border-danger/30 bg-danger-soft text-danger" : current ? "border-primary bg-primary-soft font-medium text-primary" : "border-border text-subtle",
            )}
          >
            {approvedBy && <Check className="size-3" aria-hidden />}
            {rejectedBy && <X className="size-3" aria-hidden />}
            {i + 1}. {s.label}
          </li>
        );
      })}
    </ol>
  );
}