import { Download } from "lucide-react";
import type { ExpenseClaimDto, ExpenseStatus } from "@peopleos/shared-types";

export const API = process.env.NEXT_PUBLIC_API_BASE ?? "/api/v1";

export const EXPENSE_STATUS: Record<ExpenseStatus, { label: string; tone: "warning" | "success" | "danger" | "neutral" | "info" }> = {
  PENDING: { label: "Waiting", tone: "warning" },
  APPROVED: { label: "Approved, to be paid", tone: "info" },
  PAID: { label: "Paid", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

/** Rupees in the Indian grouping, with paise only when there are any. */
export function inr(n: number): string {
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function ReceiptLink({ claim }: { claim: Pick<ExpenseClaimDto, "id" | "hasReceipt" | "receiptName"> }) {
  if (!claim.hasReceipt) return <span className="text-xs text-subtle">No receipt</span>;
  return (
    <a href={`${API}/expenses/${claim.id}/receipt`} download className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline" aria-label={`Download receipt ${claim.receiptName ?? ""}`}>
      <Download className="size-3.5" aria-hidden /> {claim.receiptName ?? "Receipt"}
    </a>
  );
}
