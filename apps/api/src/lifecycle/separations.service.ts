import { Inject, Injectable } from "@nestjs/common";
import { istDateKey } from "@peopleos/business-rules";
import type { SeparationRow } from "@peopleos/database";
import type { SeparationDto, SeparationSummaryDto } from "@peopleos/shared-types";
import type { DecisionInput, ResignationInput, SeparationCompleteInput, SeparationInitiateInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { ApprovalFlowService, type Flow } from "../approval-flow/approval-flow.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { DB, type Db } from "../infra/infra.module";
import { LeaveService } from "../leave/leave.service";
import { NotificationsService } from "../notifications/notifications.service";
import { page } from "../org/list";

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const flowOf = (r: SeparationRow): Flow => ({ steps: r.steps?.length ? r.steps : [{ approver: "MANAGER", roleKey: null }], step: r.step ?? 0, trail: r.trail ?? [] });
const WHAT: Record<SeparationRow["type"], string> = { RESIGNATION: "resignation", TERMINATION: "termination", RETIREMENT: "retirement", END_OF_CONTRACT: "end of contract", ABSCONDING: "absconding" };

/** What has to be done before someone's exit is closed. HR ticks these off. */
export const EXIT_CHECKLIST = [
  { key: "handover", label: "Handover of work is done" },
  { key: "assets", label: "Company assets returned (ID card, laptop, keys, uniform)" },
  { key: "access", label: "System and email access removed" },
  { key: "interview", label: "Exit interview held" },
  { key: "dues", label: "Dues, advances and loans cleared" },
  { key: "settlement", label: "Final settlement prepared" },
];

/**
 * Leaving the company. An employee gives notice (a resignation, approved like any request through
 * the approval flow) or HR records an exit directly. Once approved the person serves notice; on or
 * after the last working day HR works through the checklist and closes the exit, which ends their
 * post and turns off their sign-in.
 */
@Injectable()
export class SeparationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly flow: ApprovalFlowService,
    private readonly employees: EmployeesService,
    private readonly leave: LeaveService,
    private readonly notifications: NotificationsService,
  ) {}

  private async activeFor(employeeId: string) {
    return this.db.separation.findFirst({ where: { employeeId, status: { $in: ["PENDING", "APPROVED"] } } });
  }

  private async centreOf(employeeId: string) {
    const e = await this.db.employment.findFirst({ where: { employeeId, effectiveTo: null } });
    if (!e) throw AppError.conflict("NO_CURRENT_EMPLOYMENT", "This employee has no current centre.");
    return e.centreId;
  }

  // ------------------------------------------------------------------------ starting one

  /** An employee gives notice. It goes through the approval flow before it takes effect. */
  async resign(auth: AuthContext, input: ResignationInput, meta: RequestMeta): Promise<SeparationDto> {
    if (!auth.employeeId) throw AppError.conflict("NO_EMPLOYEE_PROFILE", "Your login is not linked to an employee record.");
    const employee = await this.db.employee.findFirst({ where: { id: auth.employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee || employee.status !== "ACTIVE") throw AppError.conflict("EMPLOYEE_INACTIVE", "Only an active employee can resign.");
    const today = istDateKey(new Date());
    if (input.lastWorkingDate < today) throw AppError.badRequest("DATE_IN_PAST", "The last working day cannot be in the past.");
    if (await this.activeFor(employee.id)) throw AppError.conflict("ALREADY_LEAVING", "You already have an exit in progress.");
    const centreId = await this.centreOf(employee.id);
    const days = Math.max(daysBetween(today, input.lastWorkingDate), 0);
    const steps = await this.flow.stepsFor(auth.organizationId, "SEPARATION", employee.id, days);
    const row = await this.db.transaction(async (tx) => {
      const created = await this.db.separation.create({
        data: { organizationId: auth.organizationId, employeeId: employee.id, centreId, type: "RESIGNATION", reason: input.reason, noticeDate: today, lastWorkingDate: input.lastWorkingDate, status: "PENDING", requestedById: auth.userId, steps, step: 0, trail: [], checklist: EXIT_CHECKLIST.map((c) => ({ ...c, done: false, doneAt: null, doneById: null, note: null })) },
        tx,
      });
      await this.audit.record({ action: "separation.resign", entityType: "Separation", entityId: created.id, actor: auth, changes: { lastWorkingDate: input.lastWorkingDate }, meta }, tx);
      return created;
    });
    await this.announceWaiting(row);
    return (await this.present(auth, [row]))[0]!;
  }

  /** HR ends someone's employment, or records a resignation given in writing. No approval step: HR's own decision. */
  async initiate(auth: AuthContext, input: SeparationInitiateInput, meta: RequestMeta): Promise<SeparationDto> {
    const employee = await this.db.employee.findFirst({ where: { id: input.employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee) throw AppError.notFound("Employee");
    const ctx = await this.employees.contextFor(employee.id);
    this.access.assertVisible(auth, "employee:read", ctx, "Employee");
    this.access.assert(auth, "employee:archive", ctx);
    if (employee.id === auth.employeeId) throw AppError.forbidden("SELF_EXIT", "Someone else must end your employment. To resign, use My resignation.");
    if (employee.status !== "ACTIVE" && employee.status !== "ON_NOTICE") throw AppError.conflict("EMPLOYEE_INACTIVE", "This person has already left.");
    if (await this.activeFor(employee.id)) throw AppError.conflict("ALREADY_LEAVING", "This person already has an exit in progress.");
    const today = istDateKey(new Date());
    const centreId = await this.centreOf(employee.id);
    const row = await this.db.transaction(async (tx) => {
      const created = await this.db.separation.create({
        data: {
          organizationId: auth.organizationId, employeeId: employee.id, centreId, type: input.type, reason: input.reason, noticeDate: today, lastWorkingDate: input.lastWorkingDate, status: "APPROVED", requestedById: auth.userId,
          decidedById: auth.userId, decidedAt: new Date(), decisionNote: null,
          steps: [], step: 0, trail: [{ userId: auth.userId, name: auth.displayName, step: 0, decision: "APPROVE", note: "Recorded by HR", at: new Date() }],
          checklist: EXIT_CHECKLIST.map((c) => ({ ...c, done: false, doneAt: null, doneById: null, note: null })),
        },
        tx,
      });
      await this.employees.setNoticeStatus(tx, auth, employee.id, "ON_NOTICE", meta);
      await this.audit.record({ action: "separation.initiate", entityType: "Separation", entityId: created.id, actor: auth, changes: { type: input.type, lastWorkingDate: input.lastWorkingDate }, meta }, tx);
      return created;
    });
    await this.announceApproved(row);
    return (await this.present(auth, [row]))[0]!;
  }

  // ----------------------------------------------------------------------- deciding

  async decide(auth: AuthContext, id: string, input: DecisionInput, meta: RequestMeta): Promise<SeparationDto> {
    let advanced = false;
    const decided = await this.db.transaction(async (tx) => {
      const req = await this.db.separation.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!req) throw AppError.notFound("Resignation");
      const flow = flowOf(req);
      if (!(await this.flow.canDecide(auth, "SEPARATION", req.employeeId, flow, tx))) throw AppError.notFound("Resignation");
      if (req.employeeId === auth.employeeId) throw AppError.forbidden("SELF_APPROVAL", "You cannot decide your own request. Someone else must.");
      if (req.status !== "PENDING") throw AppError.conflict("ALREADY_DECIDED", `This request is already ${req.status.toLowerCase()}.`);
      const trail = [...flow.trail, { userId: auth.userId, name: auth.displayName, step: flow.step, decision: input.decision, note: input.note ?? null, at: new Date() }];
      if (input.decision === "APPROVE" && flow.step + 1 < flow.steps.length) {
        advanced = true;
        const next = await this.db.separation.update({ where: { id }, data: { step: flow.step + 1, trail }, tx });
        await this.audit.record({ action: "separation.approve_step", entityType: "Separation", entityId: id, actor: auth, changes: { employeeId: req.employeeId, step: flow.step + 1, of: flow.steps.length }, meta }, tx);
        return next;
      }
      const approved = input.decision === "APPROVE";
      const row = await this.db.separation.update({ where: { id }, data: { status: approved ? "APPROVED" : "REJECTED", decidedById: auth.userId, decidedAt: new Date(), decisionNote: input.note, trail }, tx });
      // The employee's own status follows the separation, inside the same transaction.
      if (approved) await this.employees.setNoticeStatus(tx, auth, req.employeeId, "ON_NOTICE", meta);
      await this.audit.record({ action: approved ? "separation.approve" : "separation.reject", entityType: "Separation", entityId: id, actor: auth, changes: { employeeId: req.employeeId, note: input.note }, meta }, tx);
      return row;
    });
    if (advanced) await this.announceWaiting(decided);
    else if (decided.status === "APPROVED") await this.announceApproved(decided);
    else await this.announceRejected(decided, auth.displayName);
    return (await this.present(auth, [decided]))[0]!;
  }

  /** The employee takes back a request that is still waiting; HR may also call off an approved exit. */
  async cancel(auth: AuthContext, id: string, meta: RequestMeta): Promise<SeparationDto> {
    const row = await this.db.transaction(async (tx) => {
      const req = await this.db.separation.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!req) throw AppError.notFound("Exit");
      const own = req.employeeId === auth.employeeId && req.requestedById === auth.userId;
      const ctx = await this.employees.contextFor(req.employeeId, tx);
      const manages = this.access.allowed(auth, "employee:archive", ctx);
      if (!own && !manages) throw AppError.notFound("Exit");
      if (req.status === "PENDING") {
        // withdrawn by the owner, or called off by HR
      } else if (req.status === "APPROVED") {
        if (!manages) throw AppError.forbidden("HR_ONLY", "Ask HR to call off an approved exit.");
      } else throw AppError.conflict("NOT_CANCELLABLE", `A ${req.status.toLowerCase()} exit cannot be cancelled.`);
      const updated = await this.db.separation.update({ where: { id }, data: { status: "CANCELLED", decidedById: auth.userId, decidedAt: new Date() }, tx });
      if (req.status === "APPROVED") await this.employees.setNoticeStatus(tx, auth, req.employeeId, "ACTIVE", meta);
      await this.audit.record({ action: "separation.cancel", entityType: "Separation", entityId: id, actor: auth, changes: { was: req.status }, meta }, tx);
      return updated;
    });
    return (await this.present(auth, [row]))[0]!;
  }

  // ------------------------------------------------------------------ closing the exit

  async toggle(auth: AuthContext, id: string, key: string, input: { done: boolean; note?: string | null }, meta: RequestMeta): Promise<SeparationDto> {
    const req = await this.manageable(auth, id);
    if (req.status !== "APPROVED") throw AppError.conflict("NOT_OPEN", "The checklist can be changed while the exit is approved and not yet closed.");
    if (!req.checklist.some((c) => c.key === key)) throw AppError.notFound("Checklist item");
    const checklist = req.checklist.map((c) => (c.key === key ? { ...c, done: input.done, doneAt: input.done ? new Date() : null, doneById: input.done ? auth.userId : null, note: input.note ?? null } : c));
    const row = await this.db.transaction(async (tx) => {
      const updated = await this.db.separation.update({ where: { id }, data: { checklist }, tx });
      await this.audit.record({ action: "separation.checklist", entityType: "Separation", entityId: id, actor: auth, changes: { item: key, done: input.done }, meta }, tx);
      return updated;
    });
    return (await this.present(auth, [row]))[0]!;
  }

  /** What HR should look at before closing: leave balance to settle, requests still waiting, people still reporting to them. */
  async summary(auth: AuthContext, id: string): Promise<SeparationSummaryDto> {
    const req = await this.manageable(auth, id);
    const balances = await this.leave.balancesOf(req.employeeId);
    const [pending, reporterIds] = await Promise.all([
      this.db.leaveRequest.count({ where: { employeeId: req.employeeId, status: "PENDING" } }),
      this.db.employment.distinct("employeeId", { reportingManagerId: req.employeeId, effectiveTo: null }),
    ]);
    const reports = reporterIds.length ? await this.db.employee.count({ where: { id: { $in: reporterIds }, status: { $in: ["ACTIVE", "ON_NOTICE"] }, deletedAt: null } }) : 0;
    return {
      separation: (await this.present(auth, [req]))[0]!,
      leaveBalances: balances.items.filter((b) => !b.leaveType.unlimited && (b.balance ?? 0) > 0).map((b) => ({ leaveType: b.leaveType.name, balance: b.balance ?? 0, encashable: b.leaveType.encashable })),
      pendingRequests: pending,
      activeReports: reports,
    };
  }

  /** Closes the exit: the person becomes exited, their post ends on the last working day and their sign-in is turned off. */
  async complete(auth: AuthContext, id: string, input: SeparationCompleteInput, meta: RequestMeta): Promise<SeparationDto> {
    const req = await this.manageable(auth, id);
    if (req.status !== "APPROVED") throw AppError.conflict("NOT_OPEN", "Only an approved exit can be closed.");
    const open = req.checklist.filter((c) => !c.done);
    if (open.length && !input.force) throw AppError.conflict("CHECKLIST_OPEN", `${open.length} checklist item(s) are still open: ${open.map((c) => c.label).join("; ")}.`, { open: open.map((c) => c.key) });
    if (req.lastWorkingDate > istDateKey(new Date()) && !input.force) throw AppError.conflict("BEFORE_LAST_DAY", `The last working day is ${req.lastWorkingDate}. Close it then, or confirm that you want to close it early.`);
    let revokeUserId: string | null = null;
    const row = await this.db.transaction(async (tx) => {
      revokeUserId = await this.employees.exitInTx(tx, auth, req.employeeId, req.lastWorkingDate, meta);
      // Requests that were still waiting can no longer be decided for someone who has left.
      await this.db.leaveRequest.updateMany({ where: { employeeId: req.employeeId, status: "PENDING" }, data: { status: "CANCELLED", decidedAt: new Date(), decisionNote: "The employee has left" }, tx });
      const closed = await this.db.separation.update({ where: { id }, data: { status: "COMPLETED", completedAt: new Date(), completedById: auth.userId, settlementNote: input.settlementNote ?? null }, tx });
      await this.audit.record({ action: "separation.complete", entityType: "Separation", entityId: id, actor: auth, changes: { employeeId: req.employeeId, forced: input.force && (open.length > 0 || req.lastWorkingDate > istDateKey(new Date())) }, meta }, tx);
      return closed;
    });
    if (revokeUserId) await this.employees.endSessions(revokeUserId);
    return (await this.present(auth, [row]))[0]!;
  }

  private async manageable(auth: AuthContext, id: string): Promise<SeparationRow> {
    const req = await this.db.separation.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!req) throw AppError.notFound("Exit");
    const ctx = await this.employees.contextFor(req.employeeId);
    this.access.assertVisible(auth, "employee:archive", ctx, "Exit");
    return req;
  }

  // ----------------------------------------------------------------------- listings

  async mine(auth: AuthContext) {
    if (!auth.employeeId) return { items: [] as SeparationDto[] };
    const rows = await this.db.separation.findMany({ where: { employeeId: auth.employeeId }, orderBy: [{ createdAt: "desc" }] });
    return { items: await this.present(auth, rows) };
  }

  /** Everyone's exits that the caller manages (HR). */
  async list(auth: AuthContext, q: { page: number; pageSize: number; status?: string }) {
    const visible = await this.employees.visibility(auth, "employee:archive");
    const ids = (await this.db.employee.findMany({ where: { $and: [{ organizationId: auth.organizationId }, visible] } })).map((e) => e.id);
    const where = { organizationId: auth.organizationId, employeeId: { $in: ids }, ...(q.status ? { status: q.status } : {}) };
    const [total, rows] = await Promise.all([
      this.db.separation.count({ where }),
      this.db.separation.findMany({ where, orderBy: [{ lastWorkingDate: "asc" }, { id: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return page(await this.present(auth, rows), total, q);
  }

  /** Resignations waiting at a step the caller decides (pending) or that the caller's access covers (decided). */
  async listForApprover(auth: AuthContext, q: { page: number; pageSize: number; status: string }) {
    if (q.status === "PENDING") {
      const pending = await this.db.separation.findMany({ where: { organizationId: auth.organizationId, status: "PENDING" }, orderBy: [{ createdAt: "asc" }], take: 500 });
      const mine: SeparationRow[] = [];
      for (const r of pending) if (r.employeeId !== auth.employeeId && (await this.flow.canDecide(auth, "SEPARATION", r.employeeId, flowOf(r)))) mine.push(r);
      return { total: mine.length, rows: mine.slice((q.page - 1) * q.pageSize, q.page * q.pageSize) };
    }
    const visible = await this.employees.visibility(auth, "leave:approve");
    const ids = (await this.db.employee.findMany({ where: { $and: [{ organizationId: auth.organizationId, deletedAt: null }, visible] } })).map((e) => e.id).filter((id) => id !== auth.employeeId);
    // Everything that is no longer waiting counts as decided, whichever way it ended.
    const status = q.status === "APPROVED" ? { $in: ["APPROVED", "COMPLETED"] } : q.status;
    const where = { organizationId: auth.organizationId, employeeId: { $in: ids }, status };
    const [total, rows] = await Promise.all([this.db.separation.count({ where }), this.db.separation.findMany({ where, orderBy: [{ updatedAt: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize })]);
    return { total, rows };
  }

  async present(auth: AuthContext, rows: SeparationRow[]): Promise<SeparationDto[]> {
    if (!rows.length) return [];
    const ids = [...new Set(rows.map((r) => r.employeeId))];
    const [employees, employments, users, roleNames] = await Promise.all([
      this.db.employee.findMany({ where: { id: { $in: ids } } }),
      this.db.employment.findMany({ where: { employeeId: { $in: ids }, effectiveTo: null } }),
      this.db.user.findMany({ where: { id: { $in: [...new Set(rows.flatMap((r) => [r.requestedById, r.decidedById]).filter((x): x is string => !!x))] } } }),
      this.flow.roleNames(auth.organizationId),
    ]);
    // A person who has left has no current post; their last one is the most recent employment.
    const last = new Map<string, string>();
    for (const r of rows) if (!employments.some((e) => e.employeeId === r.employeeId)) last.set(r.employeeId, r.employeeId);
    const former = last.size ? await this.db.employment.findMany({ where: { employeeId: { $in: [...last.keys()] } }, orderBy: [{ effectiveFrom: "desc" }] }) : [];
    const post = new Map([...former.reverse(), ...employments].map((e) => [e.employeeId, e]));
    const [centres, designations] = await Promise.all([
      this.db.centre.findMany({ where: { id: { $in: [...new Set([...post.values()].map((e) => e.centreId))] } } }),
      this.db.designation.findMany({ where: { id: { $in: [...new Set([...post.values()].map((e) => e.designationId))] } } }),
    ]);
    const emp = new Map(employees.map((e) => [e.id, e]));
    const centre = new Map(centres.map((c) => [c.id, c.name]));
    const desig = new Map(designations.map((d) => [d.id, d.name]));
    const user = new Map(users.map((u) => [u.id, u.displayName]));
    const today = istDateKey(new Date());
    const out: SeparationDto[] = [];
    for (const r of rows) {
      const e = emp.get(r.employeeId)!;
      const p = post.get(r.employeeId);
      const ctx = await this.employees.contextFor(r.employeeId);
      const own = r.employeeId === auth.employeeId;
      const manage = this.access.allowed(auth, "employee:archive", ctx);
      out.push({
        id: r.id,
        employee: { id: e.id, employeeCode: e.employeeCode, name: `${e.firstName} ${e.lastName}`, centre: p ? (centre.get(p.centreId) ?? null) : null, designation: p ? (desig.get(p.designationId) ?? null) : null, hasPhoto: !!e.photoKey },
        type: r.type,
        reason: r.reason,
        noticeDate: r.noticeDate,
        lastWorkingDate: r.lastWorkingDate,
        daysLeft: daysBetween(today, r.lastWorkingDate),
        status: r.status,
        requestedBy: user.get(r.requestedById) ?? null,
        decidedBy: r.decidedById ? (user.get(r.decidedById) ?? null) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        createdAt: r.createdAt.toISOString(),
        completedAt: r.completedAt?.toISOString() ?? null,
        approval: this.flow.progress(flowOf(r), roleNames),
        checklist: r.checklist.map((c) => ({ key: c.key, label: c.label, done: c.done, doneAt: c.doneAt?.toISOString() ?? null, note: c.note })),
        settlementNote: r.settlementNote,
        can: {
          cancel: (own && r.status === "PENDING" && r.requestedById === auth.userId) || (manage && (r.status === "PENDING" || r.status === "APPROVED")),
          decide: r.status === "PENDING" && !own && (await this.flow.canDecide(auth, "SEPARATION", r.employeeId, flowOf(r))),
          manage: manage && r.status === "APPROVED",
        },
      });
    }
    return out;
  }

  // ------------------------------------------------------------------- notifications

  private async titleOf(r: SeparationRow) {
    const e = await this.db.employee.findFirst({ where: { id: r.employeeId } });
    return { who: e ? `${e.firstName} ${e.lastName}` : "An employee", what: WHAT[r.type] };
  }

  private async announceWaiting(r: SeparationRow): Promise<void> {
    const requester = await this.db.user.findFirst({ where: { employeeId: r.employeeId } });
    const ids = (await this.flow.approverUserIds(r.organizationId, "SEPARATION", r.employeeId, flowOf(r))).filter((u) => u !== requester?.id);
    const t = await this.titleOf(r);
    await this.notifications.notify(ids, { organizationId: r.organizationId, kind: "approval.waiting", title: `${t.who}: ${t.what} is waiting for you`, body: `Last working day ${r.lastWorkingDate}. ${r.reason}`, link: "/approvals", email: { buttonLabel: "Review request" } });
  }

  private async announceApproved(r: SeparationRow): Promise<void> {
    const employee = await this.db.user.findFirst({ where: { employeeId: r.employeeId } });
    const t = await this.titleOf(r);
    if (employee) await this.notifications.notify([employee.id], { organizationId: r.organizationId, kind: "approval.decided", title: `Your ${t.what} is accepted`, body: `Your last working day is ${r.lastWorkingDate}. HR will take you through the exit formalities.`, link: "/exit", email: { buttonLabel: "Open my exit" } });
  }

  private async announceRejected(r: SeparationRow, by: string): Promise<void> {
    const employee = await this.db.user.findFirst({ where: { employeeId: r.employeeId } });
    const t = await this.titleOf(r);
    if (employee) await this.notifications.notify([employee.id], { organizationId: r.organizationId, kind: "approval.decided", title: `Your ${t.what} was not accepted`, body: `${by} did not approve it.${r.decisionNote ? ` ${r.decisionNote}` : ""}`, link: "/exit", email: { buttonLabel: "Open my exit" } });
  }
}