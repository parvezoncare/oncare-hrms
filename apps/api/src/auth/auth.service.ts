import { Inject, Injectable } from "@nestjs/common";
import type { ClientType, LoginFailureReason } from "@peopleos/database";
import type { LoginResponse, SessionUserDto } from "@peopleos/shared-types";
import type { ChangePasswordInput, LoginInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { ENV, type Env } from "../config/env";
import { FieldEncryption } from "../crypto/field-encryption";
import { burnPasswordCheck, hashPassword, verifyPassword } from "../crypto/password";
import { generateSecret, otpauthUrl, verifyTotp } from "../crypto/totp";
import { EmailService } from "../email/email.service";
import { formatIst } from "../email/format";
import { passwordChangedEmail } from "../email/templates";
import { DB, type Db } from "../infra/infra.module";
import { SessionService, type IssuedTokens } from "./session.service";
import { TokenService } from "./token.service";

export interface LoginOutcome {
  response: LoginResponse;
  issued?: IssuedTokens;
  clientType?: ClientType;
}

const mfaContext = (userId: string) => `User.mfaSecret:${userId}`;

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    private readonly crypto: FieldEncryption,
    private readonly email: EmailService,
  ) {}

  // ---------------------------------------------------------------- login

  async login(input: LoginInput, meta: RequestMeta): Promise<LoginOutcome> {
    const user = await this.db.user.findFirst({ where: { email: input.email, deletedAt: null } });

    if (!user) {
      await burnPasswordCheck(input.password);
      await this.recordLogin(null, input.email, false, "UNKNOWN_USER", meta);
      throw this.invalidCredentials();
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      await this.recordLogin(user.id, input.email, false, "ACCOUNT_LOCKED", meta);
      throw AppError.locked("Account is temporarily locked after repeated failed sign-ins. Try again later.", {
        retryAfter: user.lockedUntil.toISOString(),
      });
    }

    const ok = await verifyPassword(input.password, user.passwordHash);
    if (!ok) {
      await this.registerFailure(user.id, user.organizationId, input.email, "BAD_PASSWORD", meta);
      throw this.invalidCredentials();
    }
    if (user.status !== "ACTIVE") {
      await this.recordLogin(user.id, input.email, false, "ACCOUNT_DISABLED", meta);
      throw this.invalidCredentials();
    }

    if (user.mfaEnabled) {
      // Password step passed; counters are only reset once the second factor also passes.
      return { response: { status: "MFA_REQUIRED", mfaToken: await this.tokens.signMfa(user.id) } };
    }
    return this.completeLogin(user.id, input.clientType, meta);
  }

  async loginWithMfa(mfaToken: string, code: string, clientType: ClientType, meta: RequestMeta): Promise<LoginOutcome> {
    const userId = await this.tokens.verifyMfa(mfaToken);
    const user = await this.db.user.findFirst({ where: { id: userId, deletedAt: null } });
    if (!user || user.status !== "ACTIVE" || !user.mfaEnabled || !user.mfaSecretEnc) {
      throw AppError.unauthorized("INVALID_MFA_TOKEN", "MFA challenge expired. Sign in again.");
    }
    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      throw AppError.locked("Account is temporarily locked after repeated failed attempts. Try again later.", {
        retryAfter: user.lockedUntil.toISOString(),
      });
    }

    const secret = this.crypto.decrypt(user.mfaSecretEnc, mfaContext(user.id));
    const check = verifyTotp(secret, code, now.getTime(), user.mfaLastStep == null ? null : Number(user.mfaLastStep));
    if (!check.valid) {
      await this.registerFailure(user.id, user.organizationId, user.email, "BAD_MFA_CODE", meta);
      throw AppError.unauthorized("INVALID_MFA_CODE", "The code is incorrect or has expired");
    }
    // Conditional update: only one request can consume a given time step (replay protection).
    const consumed = await this.db.user.updateMany({
      where: { id: user.id, $or: [{ mfaLastStep: null }, { mfaLastStep: { $lt: check.step! } }] },
      data: { mfaLastStep: check.step! },
    });
    if (consumed.count !== 1) throw AppError.unauthorized("INVALID_MFA_CODE", "The code is incorrect or has expired");
    return this.completeLogin(user.id, clientType, meta);
  }

  private async completeLogin(userId: string, clientType: ClientType, meta: RequestMeta): Promise<LoginOutcome> {
    await this.db.user.update({ where: { id: userId }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
    const issued = await this.sessions.create(userId, clientType, meta);
    const user = await this.currentUser(userId, issued.sessionId);
    const u = await this.db.user.findByIdOrThrow(userId);
    await this.recordLogin(userId, u.email, true, null, meta);
    return { response: { status: "AUTHENTICATED", user }, issued, clientType };
  }

  private invalidCredentials(): AppError {
    return AppError.unauthorized("INVALID_CREDENTIALS", "Email or password is incorrect");
  }

  private async registerFailure(userId: string, organizationId: string, email: string, reason: LoginFailureReason, meta: RequestMeta) {
    await this.recordLogin(userId, email, false, reason, meta);
    const updated = await this.db.user.update({ where: { id: userId }, inc: { failedLoginCount: 1 } });
    if (updated.failedLoginCount >= this.env.MAX_FAILED_LOGINS) {
      const until = new Date(Date.now() + this.env.LOCKOUT_MINUTES * 60_000);
      await this.db.user.update({ where: { id: userId }, data: { lockedUntil: until, failedLoginCount: 0 } });
      await this.sessions.revokeAllForUser(userId, "ACCOUNT_LOCKED");
      await this.audit.record({
        action: "auth.account_locked",
        entityType: "User",
        entityId: userId,
        organizationId,
        actorEmail: email,
        changes: { lockedUntil: until.toISOString(), reason },
        meta,
      });
    }
  }

  private recordLogin(userId: string | null, email: string, success: boolean, reason: LoginFailureReason | null, meta: RequestMeta) {
    return this.db.loginHistory.create({
      data: { userId, emailAttempted: email, success, failureReason: reason, ipAddress: meta.ipAddress, userAgent: meta.userAgent },
    });
  }

  // ------------------------------------------------------------- current user

  async currentUser(userId: string, sessionId: string): Promise<SessionUserDto> {
    const ctx = await this.sessions.loadContext(userId, sessionId);
    if (!ctx) throw AppError.unauthorized("SESSION_REVOKED", "Session is no longer valid");
    return this.toDto(ctx);
  }

  /** Anyone with at least one active person reporting to them counts as a manager. */
  async hasReports(employeeId: string | null): Promise<boolean> {
    if (!employeeId) return false;
    const mine = await this.db.employment.findMany({ where: { reportingManagerId: employeeId, effectiveTo: null }, take: 50 });
    if (!mine.length) return false;
    return (await this.db.employee.count({ where: { id: { $in: mine.map((m) => m.employeeId) }, deletedAt: null, status: { $in: ["ACTIVE", "ON_NOTICE", "PRE_JOINING"] } } })) > 0;
  }
  async toDto(ctx: Omit<AuthContext, "viaCookie"> & { viaCookie?: boolean }): Promise<SessionUserDto> {
    const permissions = this.access.permissionHints(ctx as AuthContext);
    // Managers (anyone with a team) can ask for a hire, whatever their role. The API checks the team again on every request.
    if (!permissions.includes("recruitment:request") && (await this.hasReports(ctx.employeeId))) permissions.push("recruitment:request");
    return {
      id: ctx.userId,
      email: ctx.email,
      displayName: ctx.displayName,
      employeeId: ctx.employeeId,
      mfaEnabled: ctx.mfaEnabled,
      mustChangePassword: ctx.mustChangePassword,
      grants: ctx.grants.map((g) => ({
        roleKey: g.roleKey,
        scopeType: g.scopeType,
        legalEntityId: g.legalEntityId ?? null,
        centreId: g.centreId ?? null,
      })),
      permissions,
    };
  }

  // ------------------------------------------------------------- password

  async changePassword(auth: AuthContext, input: ChangePasswordInput, meta: RequestMeta): Promise<void> {
    const user = await this.db.user.findByIdOrThrow(auth.userId);
    if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
      await this.registerFailure(user.id, user.organizationId, user.email, "BAD_PASSWORD", meta);
      throw AppError.badRequest("CURRENT_PASSWORD_INCORRECT", "Current password is incorrect");
    }
    await this.db.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(input.newPassword), mustChangePassword: false, passwordChangedAt: new Date() },
    });
    // Sign out everywhere else: a changed password must invalidate any stolen session.
    const revoked = await this.sessions.revokeAllForUser(user.id, "PASSWORD_CHANGED", auth.sessionId);
    await this.audit.record({
      action: "auth.password_changed",
      entityType: "User",
      entityId: user.id,
      actor: auth,
      changes: { otherSessionsRevoked: revoked },
      meta,
    });
    void this.email.send(passwordChangedEmail({ to: user.email, name: user.displayName, when: formatIst(new Date()), how: "CHANGE" }));
  }

  // ------------------------------------------------------------------ MFA

  async beginMfaSetup(auth: AuthContext) {
    const user = await this.db.user.findByIdOrThrow(auth.userId);
    if (user.mfaEnabled) throw AppError.conflict("MFA_ALREADY_ENABLED", "Two-factor authentication is already enabled");
    const secret = generateSecret();
    await this.db.user.update({ where: { id: user.id }, data: { mfaSecretEnc: this.crypto.encrypt(secret, mfaContext(user.id)), mfaLastStep: null } });
    return { secret, otpauthUrl: otpauthUrl({ secret, account: user.email, issuer: "Oncare" }) };
  }

  async enableMfa(auth: AuthContext, code: string, meta: RequestMeta): Promise<void> {
    const user = await this.db.user.findByIdOrThrow(auth.userId);
    if (user.mfaEnabled) throw AppError.conflict("MFA_ALREADY_ENABLED", "Two-factor authentication is already enabled");
    if (!user.mfaSecretEnc) throw AppError.badRequest("MFA_SETUP_NOT_STARTED", "Start MFA setup first");
    const secret = this.crypto.decrypt(user.mfaSecretEnc, mfaContext(user.id));
    const check = verifyTotp(secret, code, Date.now());
    if (!check.valid) throw AppError.badRequest("INVALID_MFA_CODE", "The code is incorrect or has expired");
    await this.db.user.update({ where: { id: user.id }, data: { mfaEnabled: true, mfaLastStep: check.step! } });
    await this.audit.record({ action: "auth.mfa_enabled", entityType: "User", entityId: user.id, actor: auth, meta });
  }

  async disableMfa(auth: AuthContext, password: string, code: string, meta: RequestMeta): Promise<void> {
    const user = await this.db.user.findByIdOrThrow(auth.userId);
    if (!user.mfaEnabled || !user.mfaSecretEnc) throw AppError.conflict("MFA_NOT_ENABLED", "Two-factor authentication is not enabled");
    if (!(await verifyPassword(password, user.passwordHash))) throw AppError.badRequest("CURRENT_PASSWORD_INCORRECT", "Password is incorrect");
    const secret = this.crypto.decrypt(user.mfaSecretEnc, mfaContext(user.id));
    const check = verifyTotp(secret, code, Date.now(), user.mfaLastStep == null ? null : Number(user.mfaLastStep));
    if (!check.valid) throw AppError.badRequest("INVALID_MFA_CODE", "The code is incorrect or has expired");
    await this.db.user.update({ where: { id: user.id }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaLastStep: null } });
    await this.audit.record({ action: "auth.mfa_disabled", entityType: "User", entityId: user.id, actor: auth, meta });
  }

  // ------------------------------------------------------------- sessions

  async logout(auth: AuthContext, meta: RequestMeta): Promise<void> {
    await this.sessions.revoke(auth.sessionId, "LOGOUT");
    await this.audit.record({ action: "auth.logout", entityType: "Session", entityId: auth.sessionId, actor: auth, meta });
  }

  async revokeOwnSession(auth: AuthContext, sessionId: string, meta: RequestMeta): Promise<void> {
    const s = await this.db.session.findFirst({ where: { id: sessionId, userId: auth.userId, revokedAt: null } });
    if (!s) throw AppError.notFound("Session");
    await this.sessions.revoke(s.id, "USER_REVOKED");
    await this.audit.record({ action: "auth.session_revoked", entityType: "Session", entityId: s.id, actor: auth, meta });
  }

  async revokeOtherSessions(auth: AuthContext, meta: RequestMeta): Promise<number> {
    const count = await this.sessions.revokeAllForUser(auth.userId, "USER_REVOKED_OTHERS", auth.sessionId);
    await this.audit.record({ action: "auth.other_sessions_revoked", entityType: "User", entityId: auth.userId, actor: auth, changes: { count }, meta });
    return count;
  }

  async loginHistory(userId: string, take = 20) {
    const rows = await this.db.loginHistory.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take });
    return rows.map((r) => ({ id: r.id, success: r.success, failureReason: r.failureReason, ipAddress: r.ipAddress, userAgent: r.userAgent, createdAt: r.createdAt }));
  }
}
