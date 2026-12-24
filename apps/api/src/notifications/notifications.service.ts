import { Inject, Injectable, Logger } from "@nestjs/common";
import type { NotificationDto } from "@peopleos/shared-types";
import { ENV, type Env } from "../config/env";
import { EmailService } from "../email/email.service";
import { notificationEmail } from "../email/templates";
import { AppError } from "../common/app-error";
import type { AuthContext } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";
import { page } from "../org/list";

export interface Notice {
  organizationId: string;
  kind: string;
  title: string;
  body?: string | null;
  /** App path to open, for example /approvals. */
  link?: string | null;
  /** Also send an email (when the person has an address and email is set up). */
  email?: { buttonLabel: string };
}

/**
 * Tells people things: a row under their bell, and optionally an email. Never throws into the
 * request that caused it; a failed notification must not undo an approval.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger("Notifications");
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly mail: EmailService,
  ) {}

  async notify(userIds: string[], n: Notice): Promise<void> {
    const ids = [...new Set(userIds)];
    if (!ids.length) return;
    try {
      const users = await this.db.user.findMany({ where: { id: { $in: ids }, organizationId: n.organizationId, status: "ACTIVE" } });
      for (const u of users) {
        await this.db.notification.create({ data: { organizationId: n.organizationId, userId: u.id, kind: n.kind, title: n.title, body: n.body ?? null, link: n.link ?? null, readAt: null } });
        if (n.email) {
          // Fire and forget: the mail server being slow must not slow the request down.
          void this.mail.send(notificationEmail({ to: u.email, name: u.displayName, title: n.title, body: n.body ?? "", url: `${this.env.WEB_ORIGIN}${n.link ?? "/"}`, buttonLabel: n.email.buttonLabel }));
        }
      }
    } catch (err) {
      this.logger.error({ err }, "Could not create notifications");
    }
  }

  // ----------------------------------------------------------------------- the bell

  private dto(r: { id: string; kind: string; title: string; body: string | null; link: string | null; readAt: Date | null; createdAt: Date }): NotificationDto {
    return { id: r.id, kind: r.kind, title: r.title, body: r.body, link: r.link, read: !!r.readAt, createdAt: r.createdAt.toISOString() };
  }

  async list(auth: AuthContext, q: { page: number; pageSize: number; unread?: boolean }) {
    const where = { userId: auth.userId, ...(q.unread ? { readAt: null } : {}) };
    const [total, rows] = await Promise.all([
      this.db.notification.count({ where }),
      this.db.notification.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return page(rows.map((r) => this.dto(r)), total, q);
  }

  async unreadCount(auth: AuthContext) {
    return { unread: await this.db.notification.count({ where: { userId: auth.userId, readAt: null } }) };
  }

  async markRead(auth: AuthContext, id: string) {
    const row = await this.db.notification.findFirst({ where: { id, userId: auth.userId } });
    if (!row) throw AppError.notFound("Notification");
    if (!row.readAt) await this.db.notification.update({ where: { id }, data: { readAt: new Date() } });
    return { ok: true };
  }

  async markAllRead(auth: AuthContext) {
    await this.db.notification.updateMany({ where: { userId: auth.userId, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }
}