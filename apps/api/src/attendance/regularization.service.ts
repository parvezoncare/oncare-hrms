import { Inject, Injectable } from "@nestjs/common";
import type { RegularizationRow } from "@peopleos/database";
import { istDateKey } from "@peopleos/business-rules";
import type { DecisionInput, RegularizationInput } from "@peopleos/validation";
import type { RegularizationDto } from "@peopleos/shared-types";
import { ApprovalFlowService, type Flow } from "../approval-flow/approval-flow.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { DB, type Db } from "../infra/infra.module";
import { NotificationsService } from "../notifications/notifications.service";
import { page } from "../org/list";
import { AttendanceService } from "./attendance.service";

/** How far back an employee may ask for a correction. Older days need HR to mark them directly. */
const WINDOW_DAYS = 30;
/** A request made before approval chains existed has one step: the reporting manager. */
const flowOf = (r: RegularizationRow): Flow => ({ steps: r.steps?.length ? r.steps : [{ approver: "MANAGER", roleKey: null }], step: r.step ?? 0, trail: r.trail ?? [] });
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * "I forgot to punch" and similar: the employee asks for one day to be counted as present or half
 * day, and a manager or HR approves. Approval writes the same manual entry HR could have made,
 * with the request's reason and the approver's name in the audit log.
 */
@Injectable()
export class RegularizationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly flow: ApprovalFlowService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly attendance: AttendanceService,
  ) {}

  async request(auth: AuthContext, input: RegularizationInput, meta: RequestMeta): Promise<RegularizationDto> {
    if (!auth.employeeId) throw AppError.conflict("NO_EMPLOYEE_PROFILE", "Your login is not linked to an employee record.");
    const employee = await this.db.employee.findFirst({ where: { id: auth.employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee) throw AppError.notFound("Employee");
    const today = istDateKey(new Date());
    if (input.date > today) throw AppError.badRequest("DATE_IN_FUTURE", "You cannot correct a day that has not happened yet.");
    if (input.date < addDays(today, -WINDOW_DAYS)) throw AppError.badRequest("TOO_OLD", `Corrections can be requested for the last ${WINDOW_DAYS} days. Ask HR to mark older days.`);
    if (input.date < (employee.dateOfJoining ? istDateKey(employee.dateOfJoining) : "1970-01-01")) throw AppError.badRequest("BEFORE_JOINING", "That date is before you joined.");
    const employment = await this.db.employment.findFirst({ where: { employeeId: employee.id, effectiveTo: null } });
    if (!employment) throw AppError.conflict("NO_CURRENT_EMPLOYMENT", "You have no current centre.");

    const steps = await this.flow.stepsFor(auth.organizationId, "REGULARIZATION", employee.id, 1);
    const created = await this.db.transaction(async (tx) => {
      const row = await this.db.regularization.create({
        data: { organizationId: auth.organizationId, employeeId: employee.id, centreId: employment.centreId, date: input.date, requestedStatus: input.status, inTime: input.inTime, outTime: input.outTime, reason: input.reason, status: "PENDING", steps, step: 0, trail: [] },
        tx,
      });
      await this.audit.record({ action: "regularization.request", entityType: "Regularization", entityId: row.id, actor: auth, changes: { date: row.date, status: row.requestedStatus }, meta }, tx);
      return row;
    }).catch((e: { code?: number }) => {
      if (e?.code === 11000) throw AppError.conflict("ALREADY_REQUESTED", "You already have a correction waiting for that day.");
      throw e;
    });
    await this.announceWaiting(created);
    return (await this.present(auth, [created]))[0]!;
  }

  async decide(auth: AuthContext, id: string, input: DecisionInput, meta: RequestMeta): Promise<RegularizationDto> {
    let advanced = false;
    const decided = await this.db.transaction(async (tx) => {
      const req = await this.db.regularization.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!req) throw AppError.notFound("Correction request");
      const flow = flowOf(req);
      if (!(await this.flow.canDecide(auth, "REGULARIZATION", req.employeeId, flow, tx))) throw AppError.notFound("Correction request");
      if (req.employeeId === auth.employeeId) throw AppError.forbidden("SELF_APPROVAL", "You cannot decide your own request. Someone else must.");
      if (req.status !== "PENDING") throw AppError.conflict("ALREADY_DECIDED", `This request is already ${req.status.toLowerCase()}.`);
      const trail = [...flow.trail, { userId: auth.userId, name: auth.displayName, step: flow.step, decision: input.decision, note: input.note ?? null, at: new Date() }];
      // A step that is not the last one passes the request on instead of settling it.
      if (input.decision === "APPROVE" && flow.step + 1 < flow.steps.length) {
        advanced = true;
        const next = await this.db.regularization.update({ where: { id }, data: { step: flow.step + 1, trail }, tx });
        await this.audit.record({ action: "regularization.approve_step", entityType: "Regularization", entityId: id, actor: auth, changes: { employeeId: req.employeeId, date: req.date, step: flow.step + 1, of: flow.steps.length, note: input.note }, meta }, tx);
        return next;
      }
      if (input.decision === "APPROVE") {
        await this.attendance.manualWithin(tx, auth, req.employeeId, req.date, { status: req.requestedStatus, inTime: req.inTime, outTime: req.outTime, reason: `Correction approved: ${req.reason}` }, meta, "attendance:approve");
      }
      const row = await this.db.regularization.update({ where: { id }, data: { status: input.decision === "APPROVE" ? "APPROVED" : "REJECTED", decidedById: auth.userId, decidedAt: new Date(), decisionNote: input.note, trail }, tx });
      await this.audit.record({ action: input.decision === "APPROVE" ? "regularization.approve" : "regularization.reject", entityType: "Regularization", entityId: id, actor: auth, changes: { employeeId: req.employeeId, date: req.date, note: input.note }, meta }, tx);
      return row;
    });
    await (advanced ? this.announceWaiting(decided) : this.announceDecided(decided, auth.displayName));
    return (await this.present(auth, [decided]))[0]!;
  }

  /** Tells the people who decide the request's current step that it is waiting. */
  private async announceWaiting(req: RegularizationRow): Promise<void> {
    const employee = await this.db.employee.findFirst({ where: { id: req.employeeId } });
    const requester = await this.db.user.findFirst({ where: { employeeId: req.employeeId } });
    const who = employee ? `${employee.firstName} ${employee.lastName}` : "An employee";
    const ids = (await this.flow.approverUserIds(req.organizationId, "REGULARIZATION", req.employeeId, flowOf(req))).filter((u) => u !== requester?.id);
    await this.notifications.notify(ids, { organizationId: req.organizationId, kind: "approval.waiting", title: `${who} asked for an attendance correction`, body: `${req.date}: ${req.requestedStatus === "PRESENT" ? "present" : "half day"}. ${req.reason}`, link: "/approvals", email: { buttonLabel: "Review request" } });
  }

  /** Tells the person who asked how it went. */
  private async announceDecided(req: RegularizationRow, by: string): Promise<void> {
    const requester = await this.db.user.findFirst({ where: { employeeId: req.employeeId } });
    if (!requester) return;
    const approved = req.status === "APPROVED";
    await this.notifications.notify([requester.id], { organizationId: req.organizationId, kind: "approval.decided", title: `Your attendance correction for ${req.date} was ${approved ? "approved" : "rejected"}`, body: `${approved ? "Approved" : "Rejected"} by ${by}.${req.decisionNote ? ` ${req.decisionNote}` : ""}`, link: "/attendance", email: { buttonLabel: "Open attendance" } });
  }
  async cancel(auth: AuthContext, id: string, meta: RequestMeta): Promise<RegularizationDto> {
    const row = await this.db.transaction(async (tx) => {
      const req = await this.db.regularization.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!req || req.employeeId !== auth.employeeId) throw AppError.notFound("Correction request");
      if (req.status !== "PENDING") throw AppError.conflict("NOT_CANCELLABLE", `A ${req.status.toLowerCase()} request cannot be withdrawn.`);
      const updated = await this.db.regularization.update({ where: { id }, data: { status: "CANCELLED", decidedById: auth.userId, decidedAt: new Date() }, tx });
      await this.audit.record({ action: "regularization.cancel", entityType: "Regularization", entityId: id, actor: auth, changes: { date: req.date }, meta }, tx);
      return updated;
    });
    return (await this.present(auth, [row]))[0]!;
  }

  async present(auth: AuthContext, rows: RegularizationRow[]): Promise<RegularizationDto[]> {
    if (!rows.length) return [];
    const [employees, centres, users, roleNames] = await Promise.all([
      this.db.employee.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.employeeId))] } } }),
      this.db.centre.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.centreId))] } } }),
      this.db.user.findMany({ where: { id: { $in: [...new Set(rows.map((r) => r.decidedById).filter((x): x is string => !!x))] } } }),
      this.flow.roleNames(auth.organizationId),
    ]);
    const decidable = new Set<string>();
    for (const r of rows) if (r.status === "PENDING" && r.employeeId !== auth.employeeId && (await this.flow.canDecide(auth, "REGULARIZATION", r.employeeId, flowOf(r)))) decidable.add(r.id);
    const emp = new Map(employees.map((e) => [e.id, e]));
    const centre = new Map(centres.map((c) => [c.id, c]));
    const user = new Map(users.map((u) => [u.id, u]));
    return rows.map((r) => {
      const e = emp.get(r.employeeId)!;
      const own = r.employeeId === auth.employeeId;
      return {
        id: r.id,
        employee: { id: e.id, employeeCode: e.employeeCode, name: `${e.firstName} ${e.lastName}`, centre: centre.get(r.centreId)?.name ?? null },
        date: r.date,
        requestedStatus: r.requestedStatus,
        inTime: r.inTime,
        outTime: r.outTime,
        reason: r.reason,
        status: r.status,
        decidedBy: r.decidedById ? (user.get(r.decidedById)?.displayName ?? null) : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        createdAt: r.createdAt.toISOString(),
        approval: this.flow.progress(flowOf(r), roleNames),
        can: { cancel: own && r.status === "PENDING", decide: decidable.has(r.id) },
      };
    });
  }

  async myRequests(auth: AuthContext, q: { page: number; pageSize: number; status?: string }) {
    if (!auth.employeeId) return page([], 0, q);
    const where = { employeeId: auth.employeeId, ...(q.status ? { status: q.status } : {}) };
    const [total, rows] = await Promise.all([
      this.db.regularization.count({ where }),
      this.db.regularization.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return page(await this.present(auth, rows), total, q);
  }

  async listForApprover(auth: AuthContext, q: { page: number; pageSize: number; status: string }) {
    if (q.status === "PENDING") {
      // Only what is waiting at a step this person decides.
      const pending = await this.db.regularization.findMany({ where: { organizationId: auth.organizationId, status: "PENDING" }, orderBy: [{ date: "asc" }], take: 1000 });
      const mine: RegularizationRow[] = [];
      for (const r of pending) if (r.employeeId !== auth.employeeId && (await this.flow.canDecide(auth, "REGULARIZATION", r.employeeId, flowOf(r)))) mine.push(r);
      return { total: mine.length, rows: mine.slice((q.page - 1) * q.pageSize, q.page * q.pageSize) };
    }
    const visible = await this.employees.visibility(auth, "attendance:approve");
    const ids = (await this.db.employee.findMany({ where: { $and: [{ organizationId: auth.organizationId, deletedAt: null }, visible] } })).map((e) => e.id).filter((id) => id !== auth.employeeId);
    const where = { organizationId: auth.organizationId, employeeId: { $in: ids }, status: q.status };
    const [total, rows] = await Promise.all([
      this.db.regularization.count({ where }),
      this.db.regularization.findMany({ where, orderBy: [{ updatedAt: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return { total, rows };
  }
}