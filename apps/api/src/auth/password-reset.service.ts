import { Inject, Injectable } from "@nestjs/common";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { RequestMeta } from "../common/auth-context";
import { ENV, type Env } from "../config/env";
import { hashPassword } from "../crypto/password";
import { randomSecret, sha256Hex } from "../crypto/tokens";
import { EmailService, type SendResult } from "../email/email.service";
import { inviteEmail, passwordChangedEmail, resetEmail } from "../email/templates";
import { formatIst } from "../email/format";
import { PRISMA, type Db, type Tx } from "../infra/infra.module";
import { SessionService } from "./session.service";

const RESET_MINUTES = 30;
const INVITE_HOURS = 72;

/**
 * One-time links for "forgot password" and for inviting a new user to set their first password.
 * Only a SHA-256 of the token is stored. Using a link revokes every session of that user.
 */
@Injectable()
export class PasswordResetService {
  constructor(
    @Inject(PRISMA) private readonly prisma: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly email: EmailService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
  ) {}

  private linkFor(token: string): string {
    return `${this.env.WEB_ORIGIN}/reset-password?token=${encodeURIComponent(token)}`;
  }

  /** Creates a token, invalidating any earlier unused one for the same user. */
  private async issue(db: Db | Tx, userId: string, purpose: "RESET" | "INVITE", ttlMs: number): Promise<string> {
    await db.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
    const token = randomSecret(32);
    await db.passwordResetToken.create({ data: { userId, tokenHash: sha256Hex(token), purpose, expiresAt: new Date(Date.now() + ttlMs) } });
    return token;
  }

  /** Emails a first-time "set your password" link. Returns whether SMTP accepted it. */
  async sendInvite(user: { id: string; email: string; displayName: string }): Promise<SendResult> {
    const token = await this.issue(this.prisma, user.id, "INVITE", INVITE_HOURS * 3_600_000);
    return this.email.send(inviteEmail({ to: user.email, name: user.displayName, link: this.linkFor(token), hours: INVITE_HOURS }));
  }

  /**
   * Always succeeds from the caller's point of view, so the response never reveals whether an
   * email is registered. The mail is sent without being awaited for the same reason (timing).
   */
  async requestReset(emailAddress: string, meta: RequestMeta): Promise<void> {
    const user = await this.prisma.user.findFirst({ where: { email: emailAddress, deletedAt: null, status: "ACTIVE" } });
    if (!user) return;
    const token = await this.issue(this.prisma, user.id, "RESET", RESET_MINUTES * 60_000);
    void this.email.send(resetEmail({ to: user.email, name: user.displayName, link: this.linkFor(token), minutes: RESET_MINUTES }));
    await this.audit.record({ action: "auth.password_reset_requested", entityType: "User", entityId: user.id, organizationId: user.organizationId, actorEmail: user.email, meta });
  }

  async reset(token: string, newPassword: string, meta: RequestMeta): Promise<void> {
    const row = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256Hex(token) }, include: { user: true } });
    const invalid = AppError.badRequest("INVALID_RESET_TOKEN", "This link is invalid or has expired. Request a new one.");
    if (!row || row.usedAt || row.expiresAt <= new Date()) throw invalid;
    const user = row.user;
    if (user.deletedAt || user.status !== "ACTIVE") throw invalid;

    const passwordHash = await hashPassword(newPassword);
    const claimed = await this.prisma.$transaction(async (tx) => {
      // Single use: the first request to flip usedAt wins, even if two arrive together.
      const c = await tx.passwordResetToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
      if (c.count !== 1) return false;
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, mustChangePassword: false, passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null },
      });
      await this.audit.record({ action: "auth.password_reset", entityType: "User", entityId: user.id, organizationId: user.organizationId, actorEmail: user.email, changes: { purpose: row.purpose }, meta }, tx);
      return true;
    });
    if (!claimed) throw invalid;
    await this.sessions.revokeAllForUser(user.id, "PASSWORD_RESET");
    void this.email.send(passwordChangedEmail({ to: user.email, name: user.displayName, when: formatIst(new Date()), how: "RESET" }));
  }
}
