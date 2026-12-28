import { Inject, Injectable } from "@nestjs/common";
import { hasPermission, istDateKey } from "@peopleos/business-rules";
import type { EmployeeRow, OnboardingAssignee, OnboardingRow, OnboardingTemplateRow } from "@peopleos/database";
import { contains, uuidv7 } from "@peopleos/database";
import type { OnboardingCandidateDto, OnboardingDto, OnboardingListItemDto, OnboardingTemplateDto } from "@peopleos/shared-types";
import type { OnboardingTemplateInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";
import { NotificationsService } from "../notifications/notifications.service";
import { page } from "../org/list";

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const fullName = (e: Pick<EmployeeRow, "firstName" | "lastName">) => `${e.firstName} ${e.lastName}`;

const DEFAULT_TASKS: { title: string; description: string; assignee: OnboardingAssignee; dueDays: number }[] = [
  { title: "Submit identity and bank documents", description: "Upload your PAN, Aadhaar, bank details and educational certificates under Documents.", assignee: "EMPLOYEE", dueDays: 3 },
  { title: "Fill in your profile", description: "Check your contact details and add your emergency contact.", assignee: "EMPLOYEE", dueDays: 5 },
  { title: "Verify the documents received", description: "Check each uploaded document against the original.", assignee: "HR", dueDays: 7 },
  { title: "Set up email and system access", description: "Create the work email and any system logins needed for the role.", assignee: "IT", dueDays: 0 },
  { title: "Hand over uniform, ID card and equipment", description: "Record it in Assets so it is returned when the person leaves.", assignee: "HR", dueDays: 1 },
  { title: "Add to payroll", description: "Set the salary structure and check PAN, UAN and bank details.", assignee: "FINANCE", dueDays: 5 },
  { title: "Introduce to the team and show the workplace", description: "Walk them through the centre, safety and who to ask for what.", assignee: "MANAGER", dueDays: 1 },
  { title: "Agree the first month's goals", description: "Set clear expectations and a first check-in date.", assignee: "MANAGER", dueDays: 7 },
  { title: "Read and accept company policies", description: "Leave, attendance, code of conduct and confidentiality.", assignee: "EMPLOYEE", dueDays: 7 },
  { title: "Orientation session", description: "Company, values, benefits and how HR works.", assignee: "HR", dueDays: 14 },
];

/**
 * Onboarding checklists. HR keeps templates, starts one for a new joiner, and every task goes to
 * the person who can do it: the employee, their reporting manager, or HR, IT and finance (any
 * person who manages onboarding can tick those).
 */
@Injectable()
export class OnboardingService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private assertManage(auth: AuthContext) {
    if (!this.canManage(auth)) throw AppError.forbidden();
  }
  private canManage(auth: AuthContext) {
    return hasPermission(auth.grants, "onboarding:manage");
  }

  // ----------------------------------------------------------------- templates
  private templateDto(t: OnboardingTemplateRow): OnboardingTemplateDto {
    return { id: t.id, name: t.name, description: t.description, isActive: t.isActive, tasks: t.tasks.map((x) => ({ key: x.key, title: x.title, description: x.description, assignee: x.assignee, dueDays: x.dueDays })) };
  }

  async templates(auth: AuthContext): Promise<{ items: OnboardingTemplateDto[] }> {
    this.assertManage(auth);
    if ((await this.db.onboardingTemplate.count({ where: { organizationId: auth.organizationId } })) === 0) {
      await this.db.onboardingTemplate
        .create({ data: { organizationId: auth.organizationId, name: "Standard onboarding", description: "For anyone joining the organisation.", tasks: DEFAULT_TASKS.map((t) => ({ key: uuidv7(), ...t })), isActive: true } })
        .catch((e: { code?: number }) => {
          if (e?.code !== 11000) throw e;
        });
    }
    const rows = await this.db.onboardingTemplate.findMany({ where: { organizationId: auth.organizationId }, orderBy: [{ isActive: "desc" }, { name: "asc" }] });
    return { items: rows.map((r) => this.templateDto(r)) };
  }

  private taskData(input: OnboardingTemplateInput, existing: OnboardingTemplateRow | null) {
    // Tasks keep their key when their title is unchanged, so edits do not look like new tasks.
    return input.tasks.map((t) => ({ key: existing?.tasks.find((x) => x.title === t.title)?.key ?? uuidv7(), title: t.title, description: t.description ?? null, assignee: t.assignee, dueDays: t.dueDays }));
  }

  async createTemplate(auth: AuthContext, input: OnboardingTemplateInput, meta: RequestMeta): Promise<OnboardingTemplateDto> {
    this.assertManage(auth);
    try {
      const row = await this.db.onboardingTemplate.create({ data: { organizationId: auth.organizationId, name: input.name, description: input.description ?? null, tasks: this.taskData(input, null), isActive: true } });
      await this.audit.record({ action: "onboarding.template_create", entityType: "OnboardingTemplate", entityId: row.id, actor: auth, changes: { name: input.name, tasks: input.tasks.length }, meta });
      return this.templateDto(row);
    } catch (e) {
      if ((e as { code?: number })?.code === 11000) throw AppError.conflict("TEMPLATE_EXISTS", "A checklist with this name already exists.");
      throw e;
    }
  }

  async updateTemplate(auth: AuthContext, id: string, input: OnboardingTemplateInput, meta: RequestMeta): Promise<OnboardingTemplateDto> {
    this.assertManage(auth);
    const t = await this.db.onboardingTemplate.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!t) throw AppError.notFound("Checklist");
    try {
      const row = await this.db.onboardingTemplate.update({ where: { id }, data: { name: input.name, description: input.description ?? null, tasks: this.taskData(input, t) } });
      await this.audit.record({ action: "onboarding.template_update", entityType: "OnboardingTemplate", entityId: id, actor: auth, changes: { name: input.name, tasks: input.tasks.length }, meta });
      return this.templateDto(row);
    } catch (e) {
      if ((e as { code?: number })?.code === 11000) throw AppError.conflict("TEMPLATE_EXISTS", "A checklist with this name already exists.");
      throw e;
    }
  }

  async setTemplateActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta): Promise<OnboardingTemplateDto> {
    this.assertManage(auth);
    const t = await this.db.onboardingTemplate.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!t) throw AppError.notFound("Checklist");
    const row = await this.db.onboardingTemplate.update({ where: { id }, data: { isActive } });
    await this.audit.record({ action: "onboarding.template_active", entityType: "OnboardingTemplate", entityId: id, actor: auth, changes: { isActive }, meta });
    return this.templateDto(row);
  }

  // ------------------------------------------------------------------ instances
  /** People who joined recently or join soon and have no checklist yet. */
  async candidates(auth: AuthContext): Promise<{ items: OnboardingCandidateDto[] }> {
    this.assertManage(auth);
    const today = istDateKey(new Date());
    const people = await this.db.employee.findMany({ where: { organizationId: auth.organizationId, deletedAt: null, status: { $in: ["PRE_JOINING", "ACTIVE"] } }, orderBy: [{ dateOfJoining: "desc" }], take: 400 });
    const have = new Set((await this.db.onboarding.findMany({ where: { employeeId: { $in: people.map((p) => p.id) } } })).map((o) => o.employeeId));
    const recent = people.filter((p) => !have.has(p.id) && (p.status === "PRE_JOINING" || (p.dateOfJoining && istDateKey(p.dateOfJoining) >= addDays(today, -60))));
    const employments = await this.db.employment.findMany({ where: { employeeId: { $in: recent.map((p) => p.id) }, effectiveTo: null } });
    const centres = new Map((await this.db.centre.findMany({ where: { id: { $in: [...new Set(employments.map((m) => m.centreId))] } } })).map((c) => [c.id, c.name]));
    return { items: recent.map((p) => ({ id: p.id, employeeCode: p.employeeCode, name: fullName(p), centre: centres.get(employments.find((m) => m.employeeId === p.id)?.centreId ?? "") ?? null, joiningDate: p.dateOfJoining ? istDateKey(p.dateOfJoining) : null })) };
  }

  async start(auth: AuthContext, employeeId: string, templateId: string, meta: RequestMeta): Promise<OnboardingDto> {
    this.assertManage(auth);
    const e = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!e) throw AppError.notFound("Employee");
    const t = await this.db.onboardingTemplate.findFirst({ where: { id: templateId, organizationId: auth.organizationId } });
    if (!t || !t.isActive) throw AppError.badRequest("TEMPLATE_NOT_AVAILABLE", "That checklist is not available.");
    const joining = e.dateOfJoining ? istDateKey(e.dateOfJoining) : istDateKey(new Date());
    let row: OnboardingRow;
    try {
      row = await this.db.onboarding.create({
        data: { organizationId: auth.organizationId, employeeId, templateName: t.name, joiningDate: joining, status: "IN_PROGRESS", startedById: auth.userId, tasks: t.tasks.map((x) => ({ key: x.key, title: x.title, description: x.description, assignee: x.assignee, dueDate: addDays(joining, x.dueDays), done: false })) },
      });
    } catch (err) {
      if ((err as { code?: number })?.code === 11000) throw AppError.conflict("ALREADY_STARTED", "Onboarding has already been started for this person.");
      throw err;
    }
    await this.audit.record({ action: "onboarding.start", entityType: "Onboarding", entityId: row.id, actor: auth, changes: { employeeId, template: t.name }, meta });
    await this.announce(row);
    return this.present(auth, row);
  }

  private async userIdsOf(employeeIds: (string | null)[]): Promise<string[]> {
    const ids = employeeIds.filter((x): x is string => !!x);
    if (!ids.length) return [];
    return (await this.db.user.findMany({ where: { employeeId: { $in: ids } } })).map((u) => u.id);
  }

  private async managerOf(employeeId: string): Promise<string | null> {
    return (await this.db.employment.findFirst({ where: { employeeId, effectiveTo: null } }))?.reportingManagerId ?? null;
  }

  private async announce(o: OnboardingRow) {
    const e = await this.db.employee.findByIdOrThrow(o.employeeId);
    const own = await this.userIdsOf([o.employeeId]);
    await this.notifications.notify(own, { organizationId: o.organizationId, kind: "onboarding.started", title: "Welcome! Your onboarding checklist is ready", body: `${o.tasks.filter((t) => t.assignee === "EMPLOYEE").length} tasks are for you.`, link: "/onboarding", email: { buttonLabel: "Open my checklist" } });
    const boss = await this.userIdsOf([await this.managerOf(o.employeeId)]);
    if (o.tasks.some((t) => t.assignee === "MANAGER")) await this.notifications.notify(boss, { organizationId: o.organizationId, kind: "onboarding.manager", title: `${fullName(e)} is joining your team`, body: "There are onboarding tasks for you.", link: "/onboarding", email: { buttonLabel: "Open the checklist" } });
  }

  private progress(o: OnboardingRow) {
    const today = istDateKey(new Date());
    return { done: o.tasks.filter((t) => t.done).length, total: o.tasks.length, overdue: o.status === "COMPLETED" ? 0 : o.tasks.filter((t) => !t.done && t.dueDate < today).length };
  }

  private async listItems(rows: OnboardingRow[]): Promise<OnboardingListItemDto[]> {
    if (!rows.length) return [];
    const emps = new Map((await this.db.employee.findMany({ where: { id: { $in: rows.map((r) => r.employeeId) } } })).map((e) => [e.id, e]));
    const employments = await this.db.employment.findMany({ where: { employeeId: { $in: rows.map((r) => r.employeeId) }, effectiveTo: null } });
    const centres = new Map((await this.db.centre.findMany({ where: { id: { $in: [...new Set(employments.map((m) => m.centreId))] } } })).map((c) => [c.id, c.name]));
    return rows.map((o) => {
      const e = emps.get(o.employeeId)!;
      return { id: o.id, employee: { id: e.id, employeeCode: e.employeeCode, name: fullName(e), centre: centres.get(employments.find((m) => m.employeeId === o.employeeId)?.centreId ?? "") ?? null }, templateName: o.templateName, joiningDate: o.joiningDate, status: o.status, progress: this.progress(o) };
    });
  }

  async list(auth: AuthContext, q: { page: number; pageSize: number; status?: string; search?: string }) {
    this.assertManage(auth);
    const where: Record<string, unknown> = { organizationId: auth.organizationId, ...(q.status ? { status: q.status } : {}) };
    if (q.search) {
      const people = await this.db.employee.findMany({ where: { organizationId: auth.organizationId, $or: [{ firstName: contains(q.search) }, { lastName: contains(q.search) }, { employeeCode: contains(q.search) }] } });
      where.employeeId = { $in: people.map((p) => p.id) };
    }
    const [total, rows] = await Promise.all([this.db.onboarding.count({ where }), this.db.onboarding.findMany({ where, orderBy: [{ status: "asc" }, { joiningDate: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize })]);
    return page(await this.listItems(rows), total, q);
  }

  async mine(auth: AuthContext): Promise<{ item: OnboardingDto | null }> {
    if (!auth.employeeId) return { item: null };
    const row = await this.db.onboarding.findFirst({ where: { employeeId: auth.employeeId } });
    return { item: row ? await this.present(auth, row) : null };
  }

  /** Checklists of the people who report to the caller. */
  async team(auth: AuthContext): Promise<{ items: OnboardingListItemDto[] }> {
    if (!auth.employeeId) return { items: [] };
    const reports = await this.db.employment.findMany({ where: { reportingManagerId: auth.employeeId, effectiveTo: null } });
    if (!reports.length) return { items: [] };
    const rows = await this.db.onboarding.findMany({ where: { employeeId: { $in: reports.map((r) => r.employeeId) } }, orderBy: [{ status: "asc" }, { joiningDate: "desc" }] });
    return { items: await this.listItems(rows) };
  }

  private async load(auth: AuthContext, id: string) {
    const row = await this.db.onboarding.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!row) throw AppError.notFound("Onboarding");
    const manager = await this.managerOf(row.employeeId);
    const who = { manage: this.canManage(auth), own: row.employeeId === auth.employeeId, boss: !!auth.employeeId && manager === auth.employeeId };
    if (!who.manage && !who.own && !who.boss) throw AppError.notFound("Onboarding");
    return { row, who };
  }

  private canTick(assignee: OnboardingAssignee, who: { manage: boolean; own: boolean; boss: boolean }) {
    if (who.manage) return true;
    if (assignee === "EMPLOYEE") return who.own;
    if (assignee === "MANAGER") return who.boss;
    return false;
  }

  async get(auth: AuthContext, id: string): Promise<OnboardingDto> {
    const { row } = await this.load(auth, id);
    return this.present(auth, row);
  }

  private async present(auth: AuthContext, o: OnboardingRow): Promise<OnboardingDto> {
    const e = await this.db.employee.findByIdOrThrow(o.employeeId);
    const m = await this.db.employment.findFirst({ where: { employeeId: e.id, effectiveTo: null } });
    const [centre, post] = m ? await Promise.all([this.db.centre.findById(m.centreId), this.db.designation.findById(m.designationId)]) : [null, null];
    const who = { manage: this.canManage(auth), own: o.employeeId === auth.employeeId, boss: !!auth.employeeId && m?.reportingManagerId === auth.employeeId };
    const today = istDateKey(new Date());
    return {
      id: o.id,
      employee: { id: e.id, employeeCode: e.employeeCode, name: fullName(e), centre: centre?.name ?? null, designation: post?.name ?? null },
      templateName: o.templateName,
      joiningDate: o.joiningDate,
      status: o.status,
      tasks: o.tasks.map((t) => ({ key: t.key, title: t.title, description: t.description, assignee: t.assignee, dueDate: t.dueDate, done: t.done, doneAt: t.doneAt?.toISOString() ?? null, doneBy: t.doneByName, note: t.note, overdue: !t.done && t.dueDate < today, canToggle: this.canTick(t.assignee, who) })),
      progress: this.progress(o),
      completedAt: o.completedAt?.toISOString() ?? null,
      canManage: who.manage,
    };
  }

  async setTask(auth: AuthContext, id: string, key: string, done: boolean, note: string | null, meta: RequestMeta): Promise<OnboardingDto> {
    const { row, who } = await this.load(auth, id);
    const task = row.tasks.find((t) => t.key === key);
    if (!task) throw AppError.notFound("Task");
    if (!this.canTick(task.assignee, who)) throw AppError.forbidden("NOT_YOUR_TASK", "This task is for someone else.");
    const tasks = row.tasks.map((t) => (t.key === key ? { ...t, done, doneAt: done ? new Date() : null, doneByName: done ? auth.displayName : null, note: note ?? t.note } : t));
    const complete = tasks.every((t) => t.done);
    const updated = await this.db.onboarding.update({ where: { id }, data: { tasks, status: complete ? "COMPLETED" : "IN_PROGRESS", completedAt: complete ? (row.completedAt ?? new Date()) : null } });
    await this.audit.record({ action: done ? "onboarding.task_done" : "onboarding.task_undone", entityType: "Onboarding", entityId: id, actor: auth, changes: { task: task.title }, meta });
    if (complete && row.status !== "COMPLETED") {
      const e = await this.db.employee.findByIdOrThrow(row.employeeId);
      const hr = await this.hrUserIds(row.organizationId);
      await this.notifications.notify(hr, { organizationId: row.organizationId, kind: "onboarding.completed", title: `Onboarding of ${fullName(e)} is complete`, link: "/onboarding/all", email: { buttonLabel: "Open onboarding" } });
    }
    return this.present(auth, updated);
  }

  private async hrUserIds(organizationId: string): Promise<string[]> {
    const roles = await this.db.role.findMany({ where: { organizationId, permissions: "onboarding:manage" } });
    if (!roles.length) return [];
    const assigns = await this.db.userRoleAssignment.findMany({ where: { roleId: { $in: roles.map((r) => r.id) } } });
    return [...new Set(assigns.map((a) => a.userId))];
  }

  async remove(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    this.assertManage(auth);
    const row = await this.db.onboarding.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!row) throw AppError.notFound("Onboarding");
    await this.db.onboarding.delete({ where: { id } });
    await this.audit.record({ action: "onboarding.delete", entityType: "Onboarding", entityId: id, actor: auth, changes: { employeeId: row.employeeId }, meta });
  }
}
