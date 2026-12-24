import { Inject, Injectable } from "@nestjs/common";
import { WEIGHT_TOTAL, hasPermission, totalWeight, weightedRating } from "@peopleos/business-rules";
import type { EmployeeRow, PerformanceCycleRow, PerformanceGoalRow, PerformanceReviewRow } from "@peopleos/database";
import { contains } from "@peopleos/database";
import type { PerformanceCycleDto, PerformanceGoalDto, PerformanceReviewDto, PerformanceReviewListItemDto } from "@peopleos/shared-types";
import type { PerformanceCycleInput, PerformanceGoalInput, PerformanceManagerSubmit, PerformanceSelfSubmit } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";
import { NotificationsService } from "../notifications/notifications.service";
import { page } from "../org/list";

const ACTIVE_STATUSES = ["ACTIVE", "ON_NOTICE"];
const MAX_GOALS = 10;
const fullName = (e: Pick<EmployeeRow, "firstName" | "lastName">) => `${e.firstName} ${e.lastName}`;

/**
 * Performance reviews. HR starts a cycle, which gives every active person a review. The employee
 * sets weighted goals and rates themselves, the reporting manager rates each goal and the whole,
 * and the final rating is the goals' ratings counted by weight. Until HR releases results the
 * employee does not see the manager's side.
 */
@Injectable()
export class PerformanceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private assertManage(auth: AuthContext) {
    this.access.assertOrganizationWide(auth, "performance:manage");
  }
  private canManage(auth: AuthContext) {
    return hasPermission(auth.grants, "performance:manage");
  }

  // ---------------------------------------------------------------------- cycles
  private async cycleDto(c: PerformanceCycleRow): Promise<PerformanceCycleDto> {
    const reviews = await this.db.performanceReview.findMany({ where: { cycleId: c.id } });
    return {
      id: c.id,
      name: c.name,
      startDate: c.startDate,
      endDate: c.endDate,
      status: c.status,
      resultsReleased: c.resultsReleased,
      launchedAt: c.launchedAt?.toISOString() ?? null,
      counts: { total: reviews.length, selfPending: reviews.filter((r) => r.status === "SELF_PENDING").length, managerPending: reviews.filter((r) => r.status === "MANAGER_PENDING").length, completed: reviews.filter((r) => r.status === "COMPLETED").length },
    };
  }

  private async cycleOrThrow(auth: AuthContext, id: string): Promise<PerformanceCycleRow> {
    const c = await this.db.performanceCycle.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!c) throw AppError.notFound("Review cycle");
    return c;
  }

  async listCycles(auth: AuthContext): Promise<{ items: PerformanceCycleDto[] }> {
    this.assertManage(auth);
    const rows = await this.db.performanceCycle.findMany({ where: { organizationId: auth.organizationId }, orderBy: [{ startDate: "desc" }, { createdAt: "desc" }], take: 50 });
    return { items: await Promise.all(rows.map((c) => this.cycleDto(c))) };
  }

  async createCycle(auth: AuthContext, input: PerformanceCycleInput, meta: RequestMeta): Promise<PerformanceCycleDto> {
    this.assertManage(auth);
    const row = await this.db.performanceCycle.create({ data: { organizationId: auth.organizationId, name: input.name, startDate: input.startDate, endDate: input.endDate, status: "DRAFT", createdById: auth.userId } });
    await this.audit.record({ action: "performance.cycle_create", entityType: "PerformanceCycle", entityId: row.id, actor: auth, changes: { name: input.name }, meta });
    return this.cycleDto(row);
  }

  async updateCycle(auth: AuthContext, id: string, input: PerformanceCycleInput, meta: RequestMeta): Promise<PerformanceCycleDto> {
    this.assertManage(auth);
    const c = await this.cycleOrThrow(auth, id);
    if (c.status !== "DRAFT") throw AppError.conflict("CYCLE_STARTED", "A cycle that has started can no longer be edited.");
    const row = await this.db.performanceCycle.update({ where: { id }, data: { name: input.name, startDate: input.startDate, endDate: input.endDate } });
    await this.audit.record({ action: "performance.cycle_update", entityType: "PerformanceCycle", entityId: id, actor: auth, changes: { name: input.name }, meta });
    return this.cycleDto(row);
  }

  async deleteCycle(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    this.assertManage(auth);
    const c = await this.cycleOrThrow(auth, id);
    if (c.status !== "DRAFT") throw AppError.conflict("CYCLE_STARTED", "Only a cycle that has not started can be deleted.");
    await this.db.performanceCycle.delete({ where: { id } });
    await this.audit.record({ action: "performance.cycle_delete", entityType: "PerformanceCycle", entityId: id, actor: auth, changes: { name: c.name }, meta });
  }

  /** Gives every active person a review and tells them to set goals. */
  async launch(auth: AuthContext, id: string, meta: RequestMeta): Promise<PerformanceCycleDto> {
    this.assertManage(auth);
    const c = await this.cycleOrThrow(auth, id);
    if (c.status !== "DRAFT") throw AppError.conflict("CYCLE_STARTED", "This cycle has already started.");
    const employees = (await this.db.employee.findMany({ where: { organizationId: auth.organizationId, deletedAt: null, status: { $in: ACTIVE_STATUSES } } })).filter((e) => !e.dateOfJoining || e.dateOfJoining.toISOString().slice(0, 10) <= c.endDate);
    if (employees.length === 0) throw AppError.conflict("NOBODY_TO_REVIEW", "There is nobody to review in this cycle.");
    const employments = await this.db.employment.findMany({ where: { employeeId: { $in: employees.map((e) => e.id) }, effectiveTo: null } });
    const manager = new Map(employments.map((m) => [m.employeeId, m.reportingManagerId]));
    await this.db.transaction(async (tx) => {
      await this.db.performanceReview.createMany({ data: employees.map((e) => ({ organizationId: auth.organizationId, cycleId: id, employeeId: e.id, managerEmployeeId: manager.get(e.id) ?? null, status: "SELF_PENDING" })), tx });
      await this.db.performanceCycle.update({ where: { id }, data: { status: "ACTIVE", launchedAt: new Date() }, tx });
      await this.audit.record({ action: "performance.cycle_launch", entityType: "PerformanceCycle", entityId: id, actor: auth, changes: { name: c.name, reviews: employees.length }, meta }, tx);
    });
    await this.tellEmployees(auth.organizationId, employees.map((e) => e.id), { kind: "performance.started", title: `${c.name}: set your goals`, body: `Add your goals and rate yourself by ${c.endDate}.`, link: "/performance", email: { buttonLabel: "Open my review" } });
    return this.cycleDto(await this.db.performanceCycle.findByIdOrThrow(id));
  }

  async release(auth: AuthContext, id: string, meta: RequestMeta): Promise<PerformanceCycleDto> {
    this.assertManage(auth);
    const c = await this.cycleOrThrow(auth, id);
    if (c.status === "DRAFT") throw AppError.conflict("CYCLE_NOT_STARTED", "Start the cycle first.");
    if (c.resultsReleased) throw AppError.conflict("ALREADY_RELEASED", "Results are already released.");
    const done = await this.db.performanceReview.findMany({ where: { cycleId: id, status: "COMPLETED" } });
    await this.db.performanceCycle.update({ where: { id }, data: { resultsReleased: true } });
    await this.audit.record({ action: "performance.cycle_release", entityType: "PerformanceCycle", entityId: id, actor: auth, changes: { name: c.name, completed: done.length }, meta });
    await this.tellEmployees(auth.organizationId, done.map((r) => r.employeeId), { kind: "performance.released", title: `Your ${c.name} review result is ready`, link: "/performance", email: { buttonLabel: "Open my review" } });
    return this.cycleDto(await this.db.performanceCycle.findByIdOrThrow(id));
  }

  async close(auth: AuthContext, id: string, meta: RequestMeta): Promise<PerformanceCycleDto> {
    this.assertManage(auth);
    const c = await this.cycleOrThrow(auth, id);
    if (c.status !== "ACTIVE") throw AppError.conflict("CYCLE_NOT_ACTIVE", "Only a running cycle can be closed.");
    await this.db.performanceCycle.update({ where: { id }, data: { status: "CLOSED" } });
    await this.audit.record({ action: "performance.cycle_close", entityType: "PerformanceCycle", entityId: id, actor: auth, changes: { name: c.name }, meta });
    return this.cycleDto(await this.db.performanceCycle.findByIdOrThrow(id));
  }

  async cycleReviews(auth: AuthContext, id: string, q: { page: number; pageSize: number; status?: string; search?: string }) {
    this.assertManage(auth);
    await this.cycleOrThrow(auth, id);
    const where: Record<string, unknown> = { cycleId: id, ...(q.status ? { status: q.status } : {}) };
    if (q.search) {
      const people = await this.db.employee.findMany({ where: { organizationId: auth.organizationId, $or: [{ firstName: contains(q.search) }, { lastName: contains(q.search) }, { employeeCode: contains(q.search) }] } });
      where.employeeId = { $in: people.map((p) => p.id) };
    }
    const [total, rows] = await Promise.all([
      this.db.performanceReview.count({ where }),
      this.db.performanceReview.findMany({ where, orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return page(await this.listItems(rows), total, q);
  }

  // --------------------------------------------------------------------- reviews
  private async listItems(rows: PerformanceReviewRow[], hideManagerSide = false): Promise<PerformanceReviewListItemDto[]> {
    if (!rows.length) return [];
    const [employees, cycles, goals] = await Promise.all([
      this.db.employee.findMany({ where: { id: { $in: [...new Set([...rows.map((r) => r.employeeId), ...rows.map((r) => r.managerEmployeeId).filter((x): x is string => !!x)])] } } }),
      this.db.performanceCycle.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.cycleId))] } } }),
      this.db.performanceGoal.findMany({ where: { reviewId: { $in: rows.map((r) => r.id) } } }),
    ]);
    const employments = await this.db.employment.findMany({ where: { employeeId: { $in: rows.map((r) => r.employeeId) }, effectiveTo: null } });
    const centres = new Map((await this.db.centre.findMany({ where: { id: { $in: [...new Set(employments.map((m) => m.centreId))] } } })).map((c) => [c.id, c.name]));
    const emp = new Map(employees.map((e) => [e.id, e]));
    const cyc = new Map(cycles.map((c) => [c.id, c]));
    return rows.map((r) => {
      const e = emp.get(r.employeeId)!;
      const c = cyc.get(r.cycleId)!;
      const m = r.managerEmployeeId ? emp.get(r.managerEmployeeId) : null;
      const centre = employments.find((x) => x.employeeId === r.employeeId);
      const hide = hideManagerSide && !c.resultsReleased;
      return {
        id: r.id,
        cycle: { id: c.id, name: c.name, status: c.status },
        employee: { id: e.id, employeeCode: e.employeeCode, name: fullName(e), centre: centre ? (centres.get(centre.centreId) ?? null) : null },
        manager: m ? fullName(m) : null,
        status: r.status,
        goals: goals.filter((g) => g.reviewId === r.id).length,
        managerRating: hide ? null : r.managerRating,
        finalRating: hide ? null : r.finalRating,
      };
    });
  }

  async myReviews(auth: AuthContext): Promise<{ items: PerformanceReviewListItemDto[] }> {
    if (!auth.employeeId) return { items: [] };
    const rows = await this.db.performanceReview.findMany({ where: { employeeId: auth.employeeId }, orderBy: [{ createdAt: "desc" }], take: 30 });
    return { items: await this.listItems(rows, true) };
  }

  async teamReviews(auth: AuthContext): Promise<{ items: PerformanceReviewListItemDto[] }> {
    if (!auth.employeeId) return { items: [] };
    const rows = await this.db.performanceReview.findMany({ where: { managerEmployeeId: auth.employeeId }, orderBy: [{ createdAt: "desc" }], take: 200 });
    const items = await this.listItems(rows);
    const order = { MANAGER_PENDING: 0, SELF_PENDING: 1, COMPLETED: 2 } as const;
    items.sort((a, b) => order[a.status] - order[b.status] || a.employee.name.localeCompare(b.employee.name));
    return { items };
  }

  /** What the caller is to this review: the person reviewed, their manager, or HR. */
  private roleIn(auth: AuthContext, r: PerformanceReviewRow) {
    return { own: r.employeeId === auth.employeeId, manager: !!auth.employeeId && r.managerEmployeeId === auth.employeeId, hr: this.canManage(auth) };
  }

  private async load(auth: AuthContext, id: string) {
    const review = await this.db.performanceReview.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!review) throw AppError.notFound("Review");
    const who = this.roleIn(auth, review);
    if (!who.own && !who.manager && !who.hr) throw AppError.notFound("Review");
    const cycle = await this.db.performanceCycle.findByIdOrThrow(review.cycleId);
    if (cycle.status === "DRAFT") throw AppError.notFound("Review");
    return { review, cycle, who };
  }

  async review(auth: AuthContext, id: string): Promise<PerformanceReviewDto> {
    const { review, cycle, who } = await this.load(auth, id);
    return this.present(review, cycle, who, await this.db.performanceGoal.findMany({ where: { reviewId: id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }));
  }

  private async present(r: PerformanceReviewRow, c: PerformanceCycleRow, who: { own: boolean; manager: boolean; hr: boolean }, goals: PerformanceGoalRow[]): Promise<PerformanceReviewDto> {
    const e = await this.db.employee.findByIdOrThrow(r.employeeId);
    const m = r.managerEmployeeId ? await this.db.employee.findById(r.managerEmployeeId) : null;
    const employment = await this.db.employment.findFirst({ where: { employeeId: e.id, effectiveTo: null } });
    const [centre, designation] = employment ? await Promise.all([this.db.centre.findById(employment.centreId), this.db.designation.findById(employment.designationId)]) : [null, null];
    // The person being reviewed sees the manager's side only after HR releases results; HR and the manager always do.
    const hideManager = who.own && !who.manager && !who.hr && !c.resultsReleased;
    const active = c.status === "ACTIVE";
    const privileged = who.manager || who.hr;
    const reviewingSelf = who.own && !who.manager;
    const dto: PerformanceGoalDto[] = goals.map((g) => ({
      id: g.id,
      title: g.title,
      description: g.description,
      weight: g.weight,
      progress: g.progress,
      selfRating: g.selfRating,
      selfComment: g.selfComment,
      managerRating: hideManager ? null : g.managerRating,
      managerComment: hideManager ? null : g.managerComment,
    }));
    return {
      id: r.id,
      cycle: { id: c.id, name: c.name, status: c.status, startDate: c.startDate, endDate: c.endDate, resultsReleased: c.resultsReleased },
      employee: { id: e.id, employeeCode: e.employeeCode, name: fullName(e), centre: centre?.name ?? null, designation: designation?.name ?? null },
      manager: m ? { id: m.id, name: fullName(m) } : null,
      status: r.status,
      goals: dto,
      totalWeight: totalWeight(goals),
      selfComment: r.selfComment,
      selfSubmittedAt: r.selfSubmittedAt?.toISOString() ?? null,
      managerComment: hideManager ? null : r.managerComment,
      managerRating: hideManager ? null : r.managerRating,
      managerSubmittedAt: hideManager ? null : (r.managerSubmittedAt?.toISOString() ?? null),
      finalRating: hideManager ? null : r.finalRating,
      managerSideVisible: !hideManager,
      can: {
        editGoals: active && r.status === "SELF_PENDING" && (who.own || privileged),
        submitSelf: active && r.status === "SELF_PENDING" && who.own,
        submitManager: active && r.status === "MANAGER_PENDING" && privileged && !reviewingSelf,
      },
    };
  }

  // ----------------------------------------------------------------------- goals
  private async editable(auth: AuthContext, reviewId: string) {
    const { review, cycle, who } = await this.load(auth, reviewId);
    if (!(who.own || who.manager || who.hr)) throw AppError.notFound("Review");
    if (cycle.status !== "ACTIVE") throw AppError.conflict("CYCLE_NOT_ACTIVE", "This review cycle is not running.");
    if (review.status !== "SELF_PENDING") throw AppError.conflict("GOALS_LOCKED", "Goals cannot be changed once the self review is submitted.");
    return { review, cycle, who };
  }

  async addGoal(auth: AuthContext, reviewId: string, input: PerformanceGoalInput, meta: RequestMeta): Promise<PerformanceReviewDto> {
    const { review, cycle, who } = await this.editable(auth, reviewId);
    const goals = await this.db.performanceGoal.findMany({ where: { reviewId } });
    if (goals.length >= MAX_GOALS) throw AppError.conflict("TOO_MANY_GOALS", `A review can have at most ${MAX_GOALS} goals.`);
    if (totalWeight(goals) + input.weight > WEIGHT_TOTAL) throw AppError.conflict("WEIGHT_OVER", `The weights would add up to more than ${WEIGHT_TOTAL}%. ${WEIGHT_TOTAL - totalWeight(goals)}% is left.`);
    const g = await this.db.performanceGoal.create({ data: { organizationId: auth.organizationId, reviewId, employeeId: review.employeeId, title: input.title, description: input.description ?? null, weight: input.weight, progress: input.progress } });
    await this.audit.record({ action: "performance.goal_add", entityType: "PerformanceGoal", entityId: g.id, actor: auth, changes: { weight: input.weight }, meta });
    return this.present(review, cycle, who, await this.db.performanceGoal.findMany({ where: { reviewId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }));
  }

  private async goalOrThrow(auth: AuthContext, goalId: string) {
    const g = await this.db.performanceGoal.findFirst({ where: { id: goalId, organizationId: auth.organizationId } });
    if (!g) throw AppError.notFound("Goal");
    return g;
  }

  async updateGoal(auth: AuthContext, goalId: string, input: PerformanceGoalInput, meta: RequestMeta): Promise<PerformanceReviewDto> {
    const g = await this.goalOrThrow(auth, goalId);
    const { review, cycle, who } = await this.editable(auth, g.reviewId);
    const goals = await this.db.performanceGoal.findMany({ where: { reviewId: g.reviewId } });
    const others = totalWeight(goals.filter((x) => x.id !== goalId));
    if (others + input.weight > WEIGHT_TOTAL) throw AppError.conflict("WEIGHT_OVER", `The weights would add up to more than ${WEIGHT_TOTAL}%. ${WEIGHT_TOTAL - others}% is left for this goal.`);
    await this.db.performanceGoal.update({ where: { id: goalId }, data: { title: input.title, description: input.description ?? null, weight: input.weight, progress: input.progress } });
    await this.audit.record({ action: "performance.goal_update", entityType: "PerformanceGoal", entityId: goalId, actor: auth, changes: { weight: input.weight }, meta });
    return this.present(review, cycle, who, await this.db.performanceGoal.findMany({ where: { reviewId: g.reviewId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }));
  }

  async deleteGoal(auth: AuthContext, goalId: string, meta: RequestMeta): Promise<PerformanceReviewDto> {
    const g = await this.goalOrThrow(auth, goalId);
    const { review, cycle, who } = await this.editable(auth, g.reviewId);
    await this.db.performanceGoal.delete({ where: { id: goalId } });
    await this.audit.record({ action: "performance.goal_delete", entityType: "PerformanceGoal", entityId: goalId, actor: auth, changes: {}, meta });
    return this.present(review, cycle, who, await this.db.performanceGoal.findMany({ where: { reviewId: g.reviewId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }));
  }

  // ---------------------------------------------------------------------- submit
  private sameGoals(goals: PerformanceGoalRow[], given: { id: string }[]) {
    const ids = new Set(given.map((x) => x.id));
    return ids.size === given.length && ids.size === goals.length && goals.every((g) => ids.has(g.id));
  }

  async submitSelf(auth: AuthContext, reviewId: string, input: PerformanceSelfSubmit, meta: RequestMeta): Promise<PerformanceReviewDto> {
    const { review, cycle, who } = await this.load(auth, reviewId);
    if (!who.own) throw AppError.forbidden("NOT_YOUR_REVIEW", "Only the person being reviewed can submit their self review.");
    if (cycle.status !== "ACTIVE") throw AppError.conflict("CYCLE_NOT_ACTIVE", "This review cycle is not running.");
    if (review.status !== "SELF_PENDING") throw AppError.conflict("ALREADY_SUBMITTED", "You have already submitted your self review.");
    const goals = await this.db.performanceGoal.findMany({ where: { reviewId } });
    if (goals.length === 0) throw AppError.conflict("NO_GOALS", "Add at least one goal before you submit.");
    if (totalWeight(goals) !== WEIGHT_TOTAL) throw AppError.conflict("WEIGHT_NOT_100", `Goal weights must add up to ${WEIGHT_TOTAL}%. They add up to ${totalWeight(goals)}%.`);
    if (!this.sameGoals(goals, input.goals)) throw AppError.badRequest("GOALS_CHANGED", "Rate every goal on the page. Reload and try again.");
    await this.db.transaction(async (tx) => {
      for (const g of input.goals) await this.db.performanceGoal.update({ where: { id: g.id }, data: { selfRating: g.selfRating, selfComment: g.selfComment ?? null }, tx });
      await this.db.performanceReview.update({ where: { id: reviewId }, data: { status: "MANAGER_PENDING", selfComment: input.comment ?? null, selfSubmittedAt: new Date() }, tx });
      await this.audit.record({ action: "performance.self_submit", entityType: "PerformanceReview", entityId: reviewId, actor: auth, changes: { cycle: cycle.name }, meta }, tx);
    });
    const e = await this.db.employee.findByIdOrThrow(review.employeeId);
    if (review.managerEmployeeId) await this.tellEmployees(auth.organizationId, [review.managerEmployeeId], { kind: "performance.waiting", title: `${fullName(e)} has submitted their self review`, body: `${cycle.name}. Rate their goals.`, link: "/performance/team", email: { buttonLabel: "Review now" } });
    return this.review(auth, reviewId);
  }

  async submitManager(auth: AuthContext, reviewId: string, input: PerformanceManagerSubmit, meta: RequestMeta): Promise<PerformanceReviewDto> {
    const { review, cycle, who } = await this.load(auth, reviewId);
    if (!(who.manager || who.hr) || (who.own && !who.manager)) throw AppError.forbidden("NOT_REVIEWER", "Only the reporting manager or HR can review this, and nobody reviews themselves.");
    if (cycle.status !== "ACTIVE") throw AppError.conflict("CYCLE_NOT_ACTIVE", "This review cycle is not running.");
    if (review.status !== "MANAGER_PENDING") throw AppError.conflict("NOT_READY", review.status === "COMPLETED" ? "This review is already completed." : "The employee has not submitted their self review yet.");
    const goals = await this.db.performanceGoal.findMany({ where: { reviewId } });
    if (!this.sameGoals(goals, input.goals)) throw AppError.badRequest("GOALS_CHANGED", "Rate every goal on the page. Reload and try again.");
    const byId = new Map(input.goals.map((g) => [g.id, g]));
    const final = weightedRating(goals.map((g) => ({ weight: g.weight, rating: byId.get(g.id)!.managerRating })));
    await this.db.transaction(async (tx) => {
      for (const g of input.goals) await this.db.performanceGoal.update({ where: { id: g.id }, data: { managerRating: g.managerRating, managerComment: g.managerComment ?? null }, tx });
      await this.db.performanceReview.update({ where: { id: reviewId }, data: { status: "COMPLETED", managerRating: input.rating, managerComment: input.comment, managerSubmittedAt: new Date(), managerSubmittedById: auth.userId, finalRating: final }, tx });
      await this.audit.record({ action: "performance.manager_submit", entityType: "PerformanceReview", entityId: reviewId, actor: auth, changes: { cycle: cycle.name, rating: input.rating, final }, meta }, tx);
    });
    if (cycle.resultsReleased) await this.tellEmployees(auth.organizationId, [review.employeeId], { kind: "performance.released", title: `Your ${cycle.name} review result is ready`, link: "/performance", email: { buttonLabel: "Open my review" } });
    return this.review(auth, reviewId);
  }

  /** HR sends a completed review back to the manager, for example after a mistake. */
  async reopen(auth: AuthContext, reviewId: string, meta: RequestMeta): Promise<PerformanceReviewDto> {
    this.assertManage(auth);
    const { review, cycle } = await this.load(auth, reviewId);
    if (cycle.status !== "ACTIVE") throw AppError.conflict("CYCLE_NOT_ACTIVE", "This review cycle is not running.");
    if (review.status !== "COMPLETED") throw AppError.conflict("NOT_COMPLETED", "Only a completed review can be reopened.");
    await this.db.performanceReview.update({ where: { id: reviewId }, data: { status: "MANAGER_PENDING", finalRating: null, managerSubmittedAt: null } });
    await this.audit.record({ action: "performance.reopen", entityType: "PerformanceReview", entityId: reviewId, actor: auth, changes: { cycle: cycle.name }, meta });
    return this.review(auth, reviewId);
  }

  private async tellEmployees(organizationId: string, employeeIds: string[], n: { kind: string; title: string; body?: string; link: string; email: { buttonLabel: string } }) {
    if (!employeeIds.length) return;
    const users = await this.db.user.findMany({ where: { employeeId: { $in: employeeIds } } });
    await this.notifications.notify(
      users.map((u) => u.id),
      { organizationId, ...n },
    );
  }
}
