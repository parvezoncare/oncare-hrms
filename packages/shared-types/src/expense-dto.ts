import type { ApprovalProgressDto } from "./leave-dto";

export interface ExpenseCategoryDto {
  id: string;
  code: string;
  name: string;
  /** Rupees; null when there is no ceiling. */
  maxPerClaim: number | null;
  requiresReceipt: boolean;
  isActive: boolean;
}

export type ExpenseStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "PAID";

export interface ExpenseClaimDto {
  id: string;
  employee: { id: string; employeeCode: string; name: string; centre: string | null };
  category: { id: string; name: string };
  expenseDate: string;
  /** Rupees, with paise as decimals. */
  amount: number;
  description: string;
  hasReceipt: boolean;
  receiptName: string | null;
  status: ExpenseStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  paidAt: string | null;
  paymentReference: string | null;
  approval: ApprovalProgressDto;
  can: { cancel: boolean; decide: boolean; pay: boolean };
}