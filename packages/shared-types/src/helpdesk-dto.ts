export type TicketCategory = "HR_QUERY" | "PAYROLL" | "LEAVE_ATTENDANCE" | "IT_SUPPORT" | "ASSET" | "FACILITIES" | "OTHER";
export type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type TicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING" | "RESOLVED" | "CLOSED";

export interface TicketCommentDto {
  id: string;
  author: string;
  authorIsAgent: boolean;
  body: string;
  /** Only people who work on tickets ever see an internal note. */
  internal: boolean;
  at: string;
}

export interface TicketListItemDto {
  id: string;
  number: number;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  requester: { name: string; employeeCode: string | null };
  assignee: { userId: string; name: string } | null;
  dueAt: string;
  overdue: boolean;
  createdAt: string;
  updatedAt: string;
  replies: number;
}

export interface TicketDto extends Omit<TicketListItemDto, "replies"> {
  description: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  comments: TicketCommentDto[];
  can: { comment: boolean; internalNote: boolean; manage: boolean; close: boolean; reopen: boolean };
}

export interface HelpdeskSummaryDto {
  open: number;
  inProgress: number;
  waiting: number;
  unassigned: number;
  overdue: number;
  resolvedLast7Days: number;
  /** Hours from raising a ticket to the first reply, over tickets raised in the last 30 days. */
  averageFirstResponseHours: number | null;
}