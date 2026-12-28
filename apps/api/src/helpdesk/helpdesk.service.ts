import { Inject, Injectable } from "@nestjs/common";
import { hasPermission } from "@peopleos/business-rules";
import type { TicketRow } from "@peopleos/database";
import { contains, uuidv7 } from "@peopleos/database";
import type { HelpdeskSummaryDto, TicketDto, TicketListItemDto } from "@peopleos/shared-types";
import type { TicketInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";
import { NotificationsService } from "../notifications/notifications.service";
import { page } from "../org/list";

/** Hours to reply, by priority. These are clock hours, not working hours. */
const SLA_HOURS = { URGENT: 4, HIGH: 8, MEDIUM: 24, LOW: 72 } as const;
const OPEN_STATUSES = ["OPEN", "IN_PROGRESS", "WAITING"];
const DONE_STATUSES = ["RESOLVED", "CLOSED"];
const REOPEN_DAYS = 7;
const DAY = 86_400_000;

/**
 * The helpdesk. Anyone raises a ticket; people with the helpdesk permission take it, reply, add
 * internal notes nobody else sees, and resolve it. Each ticket has a reply-by time from its
 * priority, and shows as overdue when that passes without a reply.
 */
@Injectable()
export class HelpdeskService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private isAgent(auth: AuthContext) {
    return hasPermission(auth.grants, "helpdesk:manage");
  }
  private assertAgent(auth: AuthContext) {
    if (!this.isAgent(auth)) throw AppError.forbidden();
  }

  /** Users who hold the helpdesk permission through any role. */
  private async agentUsers(organizationId: string): Promise<{ id: string; name: string }[]> {
    const roles = await this.db.role.findMany({ where: { organizationId, permissions: "helpdesk:manage" } });
    if (!roles.length) return [];
    const assigns = await this.db.userRoleAssignment.findMany({ where: { roleId: { $in: roles.map((r) => r.id) } } });
    const users = await this.db.user.findMany({ where: { id: { $in: [...new Set(assigns.map((a) => a.userId))] }, status: "ACTIVE" } });
    return users.map((u) => ({ id: u.id, name: u.displayName })).sort((a, b) => a.name.localeCompare(b.name));
  }

  async agents(auth: AuthContext): Promise<{ items: { userId: string; name: string }[] }> {
    this.assertAgent(auth);
    return { items: (await this.agentUsers(auth.organizationId)).map((a) => ({ userId: a.id, name: a.name })) };
  }

  private overdue(t: TicketRow, now = Date.now()) {
    return !t.firstResponseAt && OPEN_STATUSES.includes(t.status) && t.dueAt.getTime() < now;
  }

  private async items(rows: TicketRow[]): Promise<TicketListItemDto[]> {
    const emps = new Map((await this.db.employee.findMany({ where: { id: { $in: rows.map((r) => r.requesterEmployeeId).filter((x): x is string => !!x) } } })).map((e) => [e.id, e]));
    const users = new Map((await this.db.user.findMany({ where: { id: { $in: rows.map((r) => r.requesterUserId) } } })).map((u) => [u.id, u]));
    const now = Date.now();
    return rows.map((t) => {
      const e = t.requesterEmployeeId ? emps.get(t.requesterEmployeeId) : null;
      return {
        id: t.id,
        number: t.number,
        subject: t.subject,
        category: t.category,
        priority: t.priority,
        status: t.status,
        requester: { name: e ? `${e.firstName} ${e.lastName}` : (users.get(t.requesterUserId)?.displayName ?? "Former user"), employeeCode: e?.employeeCode ?? null },
        assignee: t.assigneeUserId ? { userId: t.assigneeUserId, name: t.assigneeName ?? "" } : null,
        dueAt: t.dueAt.toISOString(),
        overdue: this.overdue(t, now),
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
        replies: t.comments.filter((c) => !c.internal).length,
      };
    });
  }

  private async nextNumber(organizationId: string): Promise<number> {
    const last = await this.db.ticket.findFirst({ where: { organizationId }, orderBy: [{ number: "desc" }] });
    return (last?.number ?? 1000) + 1;
  }

  async create(auth: AuthContext, input: TicketInput, meta: RequestMeta): Promise<TicketDto> {
    const dueAt = new Date(Date.now() + SLA_HOURS[input.priority] * 3_600_000);
    let row: TicketRow | null = null;
    for (let attempt = 0; attempt < 5 && !row; attempt++) {
      try {
        row = await this.db.ticket.create({ data: { organizationId: auth.organizationId, number: await this.nextNumber(auth.organizationId), subject: input.subject, description: input.description, category: input.category, priority: input.priority, status: "OPEN", requesterEmployeeId: auth.employeeId, requesterUserId: auth.userId, dueAt, comments: [] } });
      } catch (e) {
        if ((e as { code?: number })?.code !== 11000) throw e;
      }
    }
    if (!row) throw AppError.conflict("BUSY", "Could not number the ticket. Try again.");
    await this.audit.record({ action: "helpdesk.create", entityType: "Ticket", entityId: row.id, actor: auth, changes: { number: row.number, category: input.category, priority: input.priority }, meta });
    const agents = (await this.agentUsers(auth.organizationId)).map((a) => a.id).filter((id) => id !== auth.userId);
    await this.notifications.notify(agents, { organizationId: auth.organizationId, kind: "helpdesk.new", title: `New ticket #${row.number}: ${row.subject}`, body: `${input.priority} priority, ${input.category.replace(/_/g, " ").toLowerCase()}.`, link: `/helpdesk/${row.id}`, email: { buttonLabel: "Open the ticket" } });
    return this.present(auth, row);
  }

  async mine(auth: AuthContext, q: { page: number; pageSize: number; status?: string; group?: string }) {
    const where: Record<string, unknown> = { organizationId: auth.organizationId, requesterUserId: auth.userId, ...this.statusFilter(q) };
    const [total, rows] = await Promise.all([this.db.ticket.count({ where }), this.db.ticket.findMany({ where, orderBy: [{ updatedAt: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize })]);
    return page(await this.items(rows), total, q);
  }

  private statusFilter(q: { status?: string; group?: string }) {
    if (q.status) return { status: q.status };
    if (q.group === "open") return { status: { $in: OPEN_STATUSES } };
    if (q.group === "done") return { status: { $in: DONE_STATUSES } };
    return {};
  }

  async list(auth: AuthContext, q: { page: number; pageSize: number; status?: string; group?: string; priority?: string; category?: string; assignee?: string; overdue?: boolean; search?: string }) {
    this.assertAgent(auth);
    const where: Record<string, unknown> = { organizationId: auth.organizationId, ...this.statusFilter(q), ...(q.priority ? { priority: q.priority } : {}), ...(q.category ? { category: q.category } : {}) };
    if (q.assignee === "me") where.assigneeUserId = auth.userId;
    else if (q.assignee === "none") where.assigneeUserId = null;
    else if (q.assignee) where.assigneeUserId = q.assignee;
    if (q.overdue) Object.assign(where, { firstResponseAt: null, status: { $in: OPEN_STATUSES }, dueAt: { $lt: new Date() } });
    if (q.search) {
      const n = Number(q.search.replace(/^#/, ""));
      where.$or = [{ subject: contains(q.search) }, ...(Number.isInteger(n) ? [{ number: n }] : [])];
    }
    const [total, rows] = await Promise.all([this.db.ticket.count({ where }), this.db.ticket.findMany({ where, orderBy: [{ dueAt: "asc" }, { number: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize })]);
    return page(await this.items(rows), total, q);
  }

  async summary(auth: AuthContext): Promise<HelpdeskSummaryDto> {
    this.assertAgent(auth);
    const org = auth.organizationId;
    const now = new Date();
    const [open, inProgress, waiting, unassigned, overdue, resolved, recent] = await Promise.all([
      this.db.ticket.count({ where: { organizationId: org, status: "OPEN" } }),
      this.db.ticket.count({ where: { organizationId: org, status: "IN_PROGRESS" } }),
      this.db.ticket.count({ where: { organizationId: org, status: "WAITING" } }),
      this.db.ticket.count({ where: { organizationId: org, assigneeUserId: null, status: { $in: OPEN_STATUSES } } }),
      this.db.ticket.count({ where: { organizationId: org, firstResponseAt: null, status: { $in: OPEN_STATUSES }, dueAt: { $lt: now } } }),
      this.db.ticket.count({ where: { organizationId: org, status: { $in: DONE_STATUSES }, resolvedAt: { $gte: new Date(now.getTime() - 7 * DAY) } } }),
      this.db.ticket.findMany({ where: { organizationId: org, createdAt: { $gte: new Date(now.getTime() - 30 * DAY) }, firstResponseAt: { $ne: null } } }),
    ]);
    const hours = recent.map((t) => (t.firstResponseAt!.getTime() - t.createdAt.getTime()) / 3_600_000);
    return { open, inProgress, waiting, unassigned, overdue, resolvedLast7Days: resolved, averageFirstResponseHours: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null };
  }

  private async load(auth: AuthContext, id: string) {
    const t = await this.db.ticket.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!t) throw AppError.notFound("Ticket");
    const own = t.requesterUserId === auth.userId;
    const agent = this.isAgent(auth);
    if (!own && !agent) throw AppError.notFound("Ticket");
    return { t, own, agent };
  }

  async get(auth: AuthContext, id: string): Promise<TicketDto> {
    const { t } = await this.load(auth, id);
    return this.present(auth, t);
  }

  private async present(auth: AuthContext, t: TicketRow): Promise<TicketDto> {
    const agent = this.isAgent(auth);
    const own = t.requesterUserId === auth.userId;
    const base = (await this.items([t]))[0]!;
    const rest: Omit<TicketListItemDto, "replies"> & { replies?: number } = { ...base };
    delete rest.replies;
    const closedRecently = t.closedAt ? Date.now() - t.closedAt.getTime() < REOPEN_DAYS * DAY : true;
    return {
      ...rest,
      description: t.description,
      firstResponseAt: t.firstResponseAt?.toISOString() ?? null,
      resolvedAt: t.resolvedAt?.toISOString() ?? null,
      closedAt: t.closedAt?.toISOString() ?? null,
      comments: t.comments.filter((c) => agent || !c.internal).map((c) => ({ id: c.id, author: c.authorName, authorIsAgent: c.authorIsAgent, body: c.body, internal: c.internal, at: c.at.toISOString() })),
      can: {
        comment: t.status !== "CLOSED" && (own || agent),
        internalNote: agent && t.status !== "CLOSED",
        manage: agent,
        close: (own || agent) && t.status !== "CLOSED",
        reopen: (own || agent) && DONE_STATUSES.includes(t.status) && closedRecently,
      },
    };
  }

  async comment(auth: AuthContext, id: string, body: string, internal: boolean, meta: RequestMeta): Promise<TicketDto> {
    const { t, own, agent } = await this.load(auth, id);
    if (t.status === "CLOSED") throw AppError.conflict("CLOSED", "This ticket is closed. Reopen it to reply.");
    if (internal && !agent) throw AppError.forbidden("NOT_AGENT", "Only people who work on tickets can add internal notes.");
    const comment = { id: uuidv7(), authorUserId: auth.userId, authorName: auth.displayName, authorIsAgent: agent, body, internal, at: new Date() };
    const data: Record<string, unknown> = { comments: [...t.comments, comment] };
    if (agent && !internal && !own) {
      if (!t.firstResponseAt) data.firstResponseAt = comment.at;
      if (t.status === "OPEN") data.status = "IN_PROGRESS";
      if (!t.assigneeUserId) Object.assign(data, { assigneeUserId: auth.userId, assigneeName: auth.displayName });
    } else if (own && !internal) {
      // The requester answering moves a waiting ticket back to the agents; replying to a resolved one reopens it.
      if (t.status === "WAITING" || t.status === "RESOLVED") Object.assign(data, { status: "IN_PROGRESS", resolvedAt: null });
    }
    const row = await this.db.ticket.update({ where: { id }, data });
    await this.audit.record({ action: internal ? "helpdesk.note" : "helpdesk.reply", entityType: "Ticket", entityId: id, actor: auth, changes: { number: t.number }, meta });
    if (!internal) {
      if (agent && !own) await this.notifications.notify([t.requesterUserId], { organizationId: t.organizationId, kind: "helpdesk.reply", title: `Reply on ticket #${t.number}: ${t.subject}`, body: body.slice(0, 200), link: `/helpdesk/${t.id}`, email: { buttonLabel: "Open the ticket" } });
      else await this.notifications.notify(t.assigneeUserId ? [t.assigneeUserId] : (await this.agentUsers(t.organizationId)).map((a) => a.id), { organizationId: t.organizationId, kind: "helpdesk.requester_reply", title: `${auth.displayName} replied on ticket #${t.number}`, body: body.slice(0, 200), link: `/helpdesk/${t.id}`, email: { buttonLabel: "Open the ticket" } });
    }
    return this.present(auth, row);
  }

  async assign(auth: AuthContext, id: string, assigneeUserId: string | null, meta: RequestMeta): Promise<TicketDto> {
    this.assertAgent(auth);
    const { t } = await this.load(auth, id);
    let name: string | null = null;
    if (assigneeUserId) {
      const agent = (await this.agentUsers(auth.organizationId)).find((a) => a.id === assigneeUserId);
      if (!agent) throw AppError.badRequest("NOT_AN_AGENT", "Choose someone who works on helpdesk tickets.");
      name = agent.name;
    }
    const row = await this.db.ticket.update({ where: { id }, data: { assigneeUserId, assigneeName: name } });
    await this.audit.record({ action: "helpdesk.assign", entityType: "Ticket", entityId: id, actor: auth, changes: { number: t.number, assignee: name }, meta });
    if (assigneeUserId && assigneeUserId !== auth.userId) await this.notifications.notify([assigneeUserId], { organizationId: t.organizationId, kind: "helpdesk.assigned", title: `Ticket #${t.number} is assigned to you`, body: t.subject, link: `/helpdesk/${t.id}`, email: { buttonLabel: "Open the ticket" } });
    return this.present(auth, row);
  }

  async setStatus(auth: AuthContext, id: string, status: "IN_PROGRESS" | "WAITING" | "RESOLVED" | "CLOSED", meta: RequestMeta): Promise<TicketDto> {
    const { t, own, agent } = await this.load(auth, id);
    // The person who raised a ticket may close their own, nothing else.
    if (!agent && !(own && status === "CLOSED")) throw AppError.forbidden("NOT_AGENT", "Only people who work on tickets can change its status.");
    if (t.status === "CLOSED") throw AppError.conflict("CLOSED", "This ticket is closed. Reopen it first.");
    const now = new Date();
    const data: Record<string, unknown> = { status };
    if (status === "RESOLVED") data.resolvedAt = now;
    if (status === "CLOSED") Object.assign(data, { closedAt: now, resolvedAt: t.resolvedAt ?? now });
    if (agent && !t.assigneeUserId && status !== "WAITING") Object.assign(data, { assigneeUserId: auth.userId, assigneeName: auth.displayName });
    const row = await this.db.ticket.update({ where: { id }, data });
    await this.audit.record({ action: "helpdesk.status", entityType: "Ticket", entityId: id, actor: auth, changes: { number: t.number, from: t.status, to: status }, meta });
    if (own === false && (status === "RESOLVED" || status === "WAITING")) {
      await this.notifications.notify([t.requesterUserId], { organizationId: t.organizationId, kind: "helpdesk.status", title: status === "RESOLVED" ? `Ticket #${t.number} was resolved` : `Ticket #${t.number} needs your reply`, body: t.subject, link: `/helpdesk/${t.id}`, email: { buttonLabel: "Open the ticket" } });
    }
    return this.present(auth, row);
  }

  async reopen(auth: AuthContext, id: string, meta: RequestMeta): Promise<TicketDto> {
    const { t } = await this.load(auth, id);
    if (!DONE_STATUSES.includes(t.status)) throw AppError.conflict("NOT_DONE", "Only a resolved or closed ticket can be reopened.");
    if (t.closedAt && Date.now() - t.closedAt.getTime() > REOPEN_DAYS * DAY) throw AppError.conflict("TOO_OLD", `A ticket closed more than ${REOPEN_DAYS} days ago cannot be reopened. Raise a new one.`);
    const row = await this.db.ticket.update({ where: { id }, data: { status: "OPEN", resolvedAt: null, closedAt: null } });
    await this.audit.record({ action: "helpdesk.reopen", entityType: "Ticket", entityId: id, actor: auth, changes: { number: t.number }, meta });
    return this.present(auth, row);
  }
}
