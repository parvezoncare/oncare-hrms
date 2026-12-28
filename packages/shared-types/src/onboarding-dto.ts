export type OnboardingAssignee = "HR" | "MANAGER" | "EMPLOYEE" | "IT" | "FINANCE";

export interface OnboardingTemplateDto {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  tasks: { key: string; title: string; description: string | null; assignee: OnboardingAssignee; dueDays: number }[];
}

export interface OnboardingTaskDto {
  key: string;
  title: string;
  description: string | null;
  assignee: OnboardingAssignee;
  dueDate: string;
  done: boolean;
  doneAt: string | null;
  doneBy: string | null;
  note: string | null;
  overdue: boolean;
  /** Whether the caller may tick or untick this task. */
  canToggle: boolean;
}

export interface OnboardingDto {
  id: string;
  employee: { id: string; employeeCode: string; name: string; centre: string | null; designation: string | null };
  templateName: string;
  joiningDate: string;
  status: "IN_PROGRESS" | "COMPLETED";
  tasks: OnboardingTaskDto[];
  progress: { done: number; total: number; overdue: number };
  completedAt: string | null;
  canManage: boolean;
}

export interface OnboardingListItemDto {
  id: string;
  employee: { id: string; employeeCode: string; name: string; centre: string | null };
  templateName: string;
  joiningDate: string;
  status: "IN_PROGRESS" | "COMPLETED";
  progress: { done: number; total: number; overdue: number };
}

export interface OnboardingCandidateDto {
  id: string;
  employeeCode: string;
  name: string;
  centre: string | null;
  joiningDate: string | null;
}