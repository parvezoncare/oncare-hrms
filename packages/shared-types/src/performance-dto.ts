export type PerformanceCycleStatus = "DRAFT" | "ACTIVE" | "CLOSED";
export type PerformanceReviewStatus = "SELF_PENDING" | "MANAGER_PENDING" | "COMPLETED";

export interface PerformanceCycleDto {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: PerformanceCycleStatus;
  resultsReleased: boolean;
  launchedAt: string | null;
  counts: { total: number; selfPending: number; managerPending: number; completed: number };
}

export interface PerformanceGoalDto {
  id: string;
  title: string;
  description: string | null;
  weight: number;
  progress: number;
  selfRating: number | null;
  selfComment: string | null;
  /** Hidden from the employee until HR releases results. */
  managerRating: number | null;
  managerComment: string | null;
}

export interface PerformanceReviewDto {
  id: string;
  cycle: { id: string; name: string; status: PerformanceCycleStatus; startDate: string; endDate: string; resultsReleased: boolean };
  employee: { id: string; employeeCode: string; name: string; centre: string | null; designation: string | null };
  manager: { id: string; name: string } | null;
  status: PerformanceReviewStatus;
  goals: PerformanceGoalDto[];
  totalWeight: number;
  selfComment: string | null;
  selfSubmittedAt: string | null;
  managerComment: string | null;
  managerRating: number | null;
  managerSubmittedAt: string | null;
  finalRating: number | null;
  /** False for the employee while the manager's side is held back. */
  managerSideVisible: boolean;
  can: { editGoals: boolean; submitSelf: boolean; submitManager: boolean };
}

export interface PerformanceReviewListItemDto {
  id: string;
  cycle: { id: string; name: string; status: PerformanceCycleStatus };
  employee: { id: string; employeeCode: string; name: string; centre: string | null };
  manager: string | null;
  status: PerformanceReviewStatus;
  goals: number;
  managerRating: number | null;
  finalRating: number | null;
}