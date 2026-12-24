import { Injectable } from "@nestjs/common";
import { hasPermission } from "@peopleos/business-rules";
import type { ApprovalsQuery } from "@peopleos/validation";
import type { ApprovalItemDto, ExpenseClaimDto, LeaveRequestDto, RegularizationDto, SeparationDto } from "@peopleos/shared-types";
import { RegularizationService } from "../attendance/regularization.service";
import { AppError } from "../common/app-error";
import type { AuthContext } from "../common/auth-context";
import { ExpensesService } from "../expenses/expenses.service";
import { LeaveService } from "../leave/leave.service";
import { SeparationsService } from "../lifecycle/separations.service";

const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
const fromLeave = (r: LeaveRequestDto): ApprovalItemDto => ({
  type: r.kind,
  id: r.id,
  employee: r.employee,
  title: r.kind === "COMP_OFF" ? `Comp-off claim, ${days(r.days)}` : r.kind === "ENCASHMENT" ? `Leave encashment: ${r.leaveType.name}, ${days(r.days)}` : `${r.leaveType.name}, ${days(r.days)}`,
  detail: r.kind === "COMP_OFF" ? `Worked on ${longDate(r.fromDate)}` : r.kind === "ENCASHMENT" ? `Requested on ${longDate(r.fromDate)}` : r.fromDate === r.toDate ? `${longDate(r.fromDate)}${r.halfDay ? (r.halfDay === "FIRST" ? " (first half)" : " (second half)") : ""}` : `${longDate(r.fromDate)} to ${longDate(r.toDate)}`,
  reason: r.reason,
  status: r.status,
  decidedBy: r.decidedBy,
  decidedAt: r.decidedAt,
  decisionNote: r.decisionNote,
  createdAt: r.createdAt,
  approval: r.approval,
  can: r.can,
});

const fromCorrection = (r: RegularizationDto): ApprovalItemDto => ({
  type: "REGULARIZATION",
  id: r.id,
  employee: r.employee,
  title: `Attendance correction: ${r.requestedStatus === "PRESENT" ? "present" : "half day"}`,
  detail: `${longDate(r.date)}${r.inTime ? `, in ${r.inTime}` : ""}${r.outTime ? `, out ${r.outTime}` : ""}`,
  reason: r.reason,
  status: r.status,
  decidedBy: r.decidedBy,
  decidedAt: r.decidedAt,
  decisionNote: r.decisionNote,
  createdAt: r.createdAt,
  approval: r.approval,
  can: r.can,
});

const fromSeparation = (r: SeparationDto): ApprovalItemDto => ({
  type: "SEPARATION",
  id: r.id,
  employee: { id: r.employee.id, employeeCode: r.employee.employeeCode, name: r.employee.name, centre: r.employee.centre },
  title: r.type === "RESIGNATION" ? "Resignation" : "Exit",
  detail: `Last working day ${longDate(r.lastWorkingDate)}`,
  reason: r.reason,
  status: r.status === "COMPLETED" ? "APPROVED" : r.status,
  decidedBy: r.decidedBy,
  decidedAt: r.decidedAt,
  decisionNote: r.decisionNote,
  createdAt: r.createdAt,
  approval: r.approval,
  can: { cancel: false, decide: r.can.decide },
});
const fromExpense = (r: ExpenseClaimDto): ApprovalItemDto => ({
  type: "EXPENSE",
  id: r.id,
  employee: r.employee,
  title: `Expense claim: ₹${r.amount.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(r.amount) ? 0 : 2, maximumFractionDigits: 2 })}`,
  detail: `${r.category.name}, ${longDate(r.expenseDate)}${r.hasReceipt ? ", receipt attached" : ""}`,
  reason: r.description,
  status: r.status === "PAID" ? "APPROVED" : r.status,
  decidedBy: r.decidedBy,
  decidedAt: r.decidedAt,
  decisionNote: r.decisionNote,
  createdAt: r.createdAt,
  approval: r.approval,
  can: { cancel: false, decide: r.can.decide },
});
/** One inbox for everything a manager or HR has to decide: leave requests and attendance corrections. */
@Injectable()
export class ApprovalsService {
  constructor(
    private readonly leave: LeaveService,
    private readonly regularizations: RegularizationService,
    private readonly separations: SeparationsService,
    private readonly expenses: ExpensesService,
  ) {}

  async list(auth: AuthContext, q: ApprovalsQuery) {
    const canLeave = hasPermission(auth.grants, "leave:approve") && (!q.type || q.type === "LEAVE");
    const canCorrect = hasPermission(auth.grants, "attendance:approve") && (!q.type || q.type === "REGULARIZATION");
    const canExit = hasPermission(auth.grants, "leave:approve") && (!q.type || q.type === "SEPARATION");
    const canSpend = hasPermission(auth.grants, "expense:approve") && (!q.type || q.type === "EXPENSE");
    if (!hasPermission(auth.grants, "leave:approve") && !hasPermission(auth.grants, "attendance:approve") && !hasPermission(auth.grants, "expense:approve")) throw AppError.forbidden();
    // Take enough from each source to fill the requested page after merging.
    const take = q.page * q.pageSize;
    const [leave, fixes, exits, spend] = await Promise.all([
      canLeave ? this.leave.listForApprover(auth, { page: 1, pageSize: take, status: q.status }) : { total: 0, rows: [] },
      canCorrect ? this.regularizations.listForApprover(auth, { page: 1, pageSize: take, status: q.status }) : { total: 0, rows: [] },
      canExit ? this.separations.listForApprover(auth, { page: 1, pageSize: take, status: q.status }) : { total: 0, rows: [] },
      canSpend ? this.expenses.listForApprover(auth, { page: 1, pageSize: take, status: q.status }) : { total: 0, rows: [] },
    ]);
    const [leaveDtos, fixDtos, exitDtos, spendDtos] = await Promise.all([this.leave.present(auth, leave.rows), this.regularizations.present(auth, fixes.rows), this.separations.present(auth, exits.rows), this.expenses.present(auth, spend.rows)]);
    const merged = [...leaveDtos.map(fromLeave), ...fixDtos.map(fromCorrection), ...exitDtos.map(fromSeparation), ...spendDtos.map(fromExpense)];
    // Oldest first while waiting (so nothing is forgotten); newest first once decided.
    merged.sort((a, b) => (q.status === "PENDING" ? a.createdAt.localeCompare(b.createdAt) : (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt)));
    const start = (q.page - 1) * q.pageSize;
    return { items: merged.slice(start, start + q.pageSize), total: leave.total + fixes.total + exits.total + spend.total, page: q.page, pageSize: q.pageSize };
  }

  /** How many requests are waiting for this person (for the badge in the menu). */
  async pendingCount(auth: AuthContext): Promise<{ pending: number }> {
    const canLeave = hasPermission(auth.grants, "leave:approve");
    const canCorrect = hasPermission(auth.grants, "attendance:approve");
    const [a, b, c, d] = await Promise.all([
      canLeave ? this.leave.listForApprover(auth, { page: 1, pageSize: 1, status: "PENDING" }) : { total: 0 },
      canCorrect ? this.regularizations.listForApprover(auth, { page: 1, pageSize: 1, status: "PENDING" }) : { total: 0 },
      canLeave ? this.separations.listForApprover(auth, { page: 1, pageSize: 1, status: "PENDING" }) : { total: 0 },
      hasPermission(auth.grants, "expense:approve") ? this.expenses.listForApprover(auth, { page: 1, pageSize: 1, status: "PENDING" }) : { total: 0 },
    ]);
    return { pending: a.total + b.total + c.total + d.total };
  }
}
