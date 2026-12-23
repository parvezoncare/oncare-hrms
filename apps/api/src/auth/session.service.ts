import { Inject, Injectable } from "@nestjs/common";
import type { ClientType, UserRow } from "@peopleos/database";
import type { Grant } from "@peopleos/business-rules";
import type { ScopeType } from "@peopleos/shared-types";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { ENV, type Env } from "../config/env";
import { randomSecret, sha256Hex } from "../crypto/tokens";
import { DB, type Db } from "../infra/infra.module";
import { AuditService } from "../audit/audit.service";
import { REFRESH_GRACE_MS } from "./auth.constants";
import { TokenService } from "./token.service";

export interface IssuedTokens {
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
}

@Injectable()
export class SessionService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  private lifetimeMs(client: ClientType): number {
    return client === "WEB" ? this.env.WEB_SESSION_HOURS * 3_600_000 : this.env.MOBILE_SESSION_DAYS * 86_400_000;
  }

  async create(userId: string, clientType: ClientType, meta: RequestMeta): Promise<IssuedTokens> {
    const secret = randomSecret();
    const expiresAt = new Date(Date.now() + this.lifetimeMs(clientType));
    const session = await this.db.session.create({
      data: {
        userId,
        clientType,
        refreshHash: sha256Hex(secret),
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
        expiresAt,
      },
    });
    return {
      sessionId: session.id,
      accessToken: await this.tokens.signAccess(userId, session.id),
      refreshToken: `${session.id}.${secret}`,
      expiresAt,
    };
  }

  /**
   * Rotates the refresh token. Re-use of a retired token outside the grace window means the token
   * was copied, so the whole session is revoked.
   */
  async refresh(presented: string, meta: RequestMeta): Promise<IssuedTokens & { userId: string; clientType: ClientType }> {
    const dot = presented.indexOf(".");
    const sid = dot > 0 ? presented.slice(0, dot) : "";
    const secret = dot > 0 ? presented.slice(dot + 1) : "";
    if (!/^[0-9a-f-]{36}$/i.test(sid) || !secret) throw AppError.unauthorized("INVALID_REFRESH_TOKEN", "Please sign in again");

    const session = await this.db.session.findById(sid);
    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt <= now) {
      throw AppError.unauthorized("INVALID_REFRESH_TOKEN", "Please sign in again");
    }
    const u = await this.db.user.findById(session.userId);
    if (!u || u.deletedAt || u.status !== "ACTIVE" || (u.lockedUntil && u.lockedUntil > now)) {
      throw AppError.unauthorized("INVALID_REFRESH_TOKEN", "Please sign in again");
    }

    const hash = sha256Hex(secret);
    if (hash !== session.refreshHash) {
      const justRotated =
        session.previousRefreshHash === hash && session.rotatedAt && now.getTime() - session.rotatedAt.getTime() < REFRESH_GRACE_MS;
      if (justRotated) throw AppError.unauthorized("REFRESH_IN_PROGRESS", "Token was just refreshed. Retry with the latest credentials.");
      await this.revoke(session.id, "REFRESH_TOKEN_REUSE");
      await this.audit.record({
        action: "auth.refresh_reuse_detected",
        entityType: "Session",
        entityId: session.id,
        organizationId: u.organizationId,
        actorEmail: u.email,
        meta,
      });
      throw AppError.unauthorized("INVALID_REFRESH_TOKEN", "Please sign in again");
    }

    const next = randomSecret();
    // Compare-and-swap so two concurrent refreshes cannot both succeed with the same secret.
    const swapped = await this.db.session.updateMany({
      where: { id: session.id, refreshHash: hash, revokedAt: null },
      data: {
        refreshHash: sha256Hex(next),
        previousRefreshHash: hash,
        rotatedAt: now,
        lastUsedAt: now,
        ipAddress: meta.ipAddress ?? session.ipAddress,
        userAgent: meta.userAgent ?? session.userAgent,
      },
    });
    if (swapped.count !== 1) throw AppError.unauthorized("REFRESH_IN_PROGRESS", "Token was just refreshed. Retry with the latest credentials.");

    return {
      sessionId: session.id,
      userId: session.userId,
      clientType: session.clientType,
      accessToken: await this.tokens.signAccess(session.userId, session.id),
      refreshToken: `${session.id}.${next}`,
      expiresAt: session.expiresAt,
    };
  }

  async revoke(sessionId: string, reason: string): Promise<void> {
    await this.db.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
  }

  /** Revokes every active session of a user, optionally keeping one (the caller's own). */
  async revokeAllForUser(userId: string, reason: string, exceptSessionId?: string): Promise<number> {
    const r = await this.db.session.updateMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { $ne: exceptSessionId } } : {}) },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return r.count;
  }

  async listActive(userId: string) {
    const rows = await this.db.session.findMany({ where: { userId, revokedAt: null, expiresAt: { $gt: new Date() } }, orderBy: { lastUsedAt: "desc" } });
    return rows.map((s) => ({ id: s.id, clientType: s.clientType, userAgent: s.userAgent, ipAddress: s.ipAddress, createdAt: s.createdAt, lastUsedAt: s.lastUsedAt, expiresAt: s.expiresAt }));
  }

  /** Builds the request-scoped AuthContext from a session id, or null if the session is not usable. */
  async loadContext(userId: string, sessionId: string): Promise<Omit<AuthContext, "viaCookie"> | null> {
    const session = await this.db.session.findById(sessionId);
    const now = new Date();
    if (!session || session.userId !== userId || session.revokedAt || session.expiresAt <= now) return null;
    const u = await this.db.user.findById(session.userId);
    if (!u || u.deletedAt || u.status !== "ACTIVE" || (u.lockedUntil && u.lockedUntil > now)) return null;
    return this.buildContext(u, session.id);
  }

  /** Context for a command-line task (imports, maintenance) acting as an active user. Never used for HTTP requests. */
  async contextForCli(email: string): Promise<Omit<AuthContext, "viaCookie">> {
    const u = await this.db.user.findFirst({ where: { email: email.toLowerCase(), deletedAt: null, status: "ACTIVE" } });
    if (!u) throw new Error(`No active user with email ${email}`);
    return this.buildContext(u, "cli");
  }

  private async buildContext(u: UserRow, sessionId: string): Promise<Omit<AuthContext, "viaCookie">> {
    const assignments = await this.db.userRoleAssignment.findMany({ where: { userId: u.id } });
    const roles = assignments.length ? await this.db.role.findMany({ where: { id: { $in: [...new Set(assignments.map((g) => g.roleId))] } } }) : [];
    const roleById = new Map(roles.map((r) => [r.id, r]));
    const grants: Grant[] = assignments.flatMap((g) => {
      const role = roleById.get(g.roleId);
      if (!role) return [];
      return [{
        roleKey: role.key,
        permissions: new Set(role.permissions),
        scopeType: g.scopeType as ScopeType,
        legalEntityId: g.legalEntityId,
        centreId: g.centreId,
      }];
    });
    return {
      userId: u.id,
      organizationId: u.organizationId,
      email: u.email,
      displayName: u.displayName,
      employeeId: u.employeeId,
      sessionId,
      mfaEnabled: u.mfaEnabled,
      mustChangePassword: u.mustChangePassword,
      grants,
    };
  }
}
