import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";
import { istDateKey, scopeKey } from "@peopleos/business-rules";
import type { JoiningActivationResultDto } from "@peopleos/shared-types";
import { PasswordResetService } from "../auth/password-reset.service";
import { ENV, type Env } from "../config/env";
import { hashPassword } from "../crypto/password";
import { generateTemporaryPassword } from "../crypto/tokens";
import { AuditService } from "../audit/audit.service";
import { DB, type Db } from "../infra/infra.module";
import { NotificationsService } from "../notifications/notifications.service";

const EVERY_MS = 15 * 60_000;

/**
 * On a new joiner's joining day they become an active employee and their Oncare HRMS sign-in is
 * emailed to the official address HR entered. Runs every 15 minutes (and once at start-up, so a
 * server that was off on the joining day catches up). Not started in tests.
 */
@Injectable()
export class JoiningActivationService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger("JoiningActivation");
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly passwordReset: PasswordResetService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.env.NODE_ENV === "test") return;
    const run = () => void this.activateDue().catch((err) => this.logger.error({ err }, "Activating joiners failed"));
    setTimeout(run, 20_000).unref();
    this.timer = setInterval(run, EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Activates everyone whose joining day has come, in every organization (or one). */
  async activateDue(organizationId?: string): Promise<JoiningActivationResultDto> {
    const today = istDateKey(new Date());
    const where: Record<string, unknown> = { status: "PRE_JOINING", deletedAt: null, ...(organizationId ? { organizationId } : {}) };
    const people = await this.db.employee.findMany({ where, take: 500 });
    const result: JoiningActivationResultDto = { activated: 0, emailed: 0, notEmailed: [] };
    for (const p of people) {
      if (!p.dateOfJoining || istDateKey(p.dateOfJoining) > today) continue;
      const r = await this.activateOne(p.id);
      if (r.activated) result.activated++;
      if (r.emailed) result.emailed++;
      if (r.activated && !r.emailed) result.notEmailed.push({ employeeCode: p.employeeCode, reason: r.reason ?? "Not emailed" });
    }
    return result;
  }

  /** Makes one pre-joining employee active and emails their sign-in to the official address. */
  async activateOne(employeeId: string): Promise<{ activated: boolean; emailed: boolean; reason?: string }> {
    const e = await this.db.employee.findFirst({ where: { id: employeeId, status: "PRE_JOINING", deletedAt: null } });
    if (!e) return { activated: false, emailed: false };
    await this.db.employee.update({ where: { id: e.id }, data: { status: "ACTIVE" } });
    await this.audit.record({ action: "employee.joined", entityType: "Employee", entityId: e.id, organizationId: e.organizationId, changes: { employeeCode: e.employeeCode } });

    const email = e.workEmail?.toLowerCase();
    if (!email) return this.tell(e, "No official email is set, so no sign-in was sent.");
    let user = await this.db.user.findFirst({ where: { employeeId: e.id } });
    if (!user) {
      if (await this.db.user.findFirst({ where: { email } })) return this.tell(e, `The email ${email} is already used by another account.`);
      const role = await this.db.role.findFirst({ where: { organizationId: e.organizationId, key: "EMPLOYEE" } });
      if (!role) return this.tell(e, "The Employee role does not exist.");
      const form = await this.db.joiningForm.findFirst({ where: { employeeId: e.id } });
      const grantedBy = form?.createdById ?? (await this.db.user.findFirst({ where: { organizationId: e.organizationId } }))?.id;
      if (!grantedBy) return this.tell(e, "No user to record the access grant against.");
      user = await this.db.transaction(async (tx) => {
        const created = await this.db.user.create({ data: { organizationId: e.organizationId, email, displayName: `${e.firstName} ${e.lastName}`, employeeId: e.id, passwordHash: await hashPassword(generateTemporaryPassword()), mustChangePassword: true }, tx });
        const grant = { roleId: role.id, scopeType: "SELF" as const, legalEntityId: null, centreId: null };
        await this.db.userRoleAssignment.createMany({ data: [{ userId: created.id, roleId: role.id, scopeType: "SELF", scopeKey: scopeKey(grant), legalEntityId: null, centreId: null, createdById: grantedBy }], tx });
        await this.audit.record({ action: "user.create", entityType: "User", entityId: created.id, organizationId: e.organizationId, changes: { email, source: "joining day" } }, tx);
        return created;
      });
    }
    const sent = await this.passwordReset.sendInvite({ id: user.id, email: user.email, displayName: user.displayName });
    if (!sent.delivered) return this.tell(e, sent.reason === "SMTP_NOT_CONFIGURED" ? "Email is not set up on the server, so the sign-in could not be emailed." : "The email could not be sent.");
    return { activated: true, emailed: true };
  }

  /** Could not email: tell HR, so they can send the sign-in another way. */
  private async tell(e: { id: string; organizationId: string; employeeCode: string; firstName: string; lastName: string }, reason: string) {
    this.logger.warn(`${e.employeeCode}: ${reason}`);
    const roles = await this.db.role.findMany({ where: { organizationId: e.organizationId, permissions: "joining:manage" } });
    const assigns = roles.length ? await this.db.userRoleAssignment.findMany({ where: { roleId: { $in: roles.map((r) => r.id) } } }) : [];
    await this.notifications.notify([...new Set(assigns.map((a) => a.userId))], { organizationId: e.organizationId, kind: "joining.credentials_failed", title: `${e.firstName} ${e.lastName} (${e.employeeCode}) joined, sign-in not emailed`, body: reason, link: `/employees/${e.id}` });
    return { activated: true, emailed: false, reason };
  }
}
