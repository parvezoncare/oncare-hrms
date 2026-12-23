import { Inject, Injectable } from "@nestjs/common";
import { contains, type UserRow } from "@peopleos/database";
import { scopeKey } from "@peopleos/business-rules";
import type { CreateUserInput, GrantInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { hashPassword } from "../crypto/password";
import { generateTemporaryPassword } from "../crypto/tokens";
import { DB, type Db, type Tx } from "../infra/infra.module";
import { PasswordResetService } from "../auth/password-reset.service";
import { SessionService } from "../auth/session.service";
import { page, skipTake } from "../org/list";
import { RolesService } from "./roles.service";

@Injectable()
export class UsersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly roles: RolesService,
    private readonly sessions: SessionService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  /** The public shape of a user: no password hash, MFA secret or failed-login counters. */
  private async present(users: UserRow[], tx?: Tx) {
    const ids = users.map((u) => u.id);
    const assignments = ids.length ? await this.db.userRoleAssignment.findMany({ where: { userId: { $in: ids } }, orderBy: { createdAt: "asc" }, tx }) : [];
    const roleIds = [...new Set(assignments.map((g) => g.roleId))];
    const centreIds = [...new Set(assignments.map((g) => g.centreId).filter((c): c is string => !!c))];
    const roles = roleIds.length ? await this.db.role.findMany({ where: { id: { $in: roleIds } }, tx }) : [];
    const centres = centreIds.length ? await this.db.centre.findMany({ where: { id: { $in: centreIds } }, tx }) : [];
    const roleById = new Map(roles.map((r) => [r.id, r]));
    const centreById = new Map(centres.map((c) => [c.id, c]));
    return users.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      status: u.status,
      mfaEnabled: u.mfaEnabled,
      mustChangePassword: u.mustChangePassword,
      employeeId: u.employeeId,
      lastLoginAt: u.lastLoginAt,
      lockedUntil: u.lockedUntil,
      createdAt: u.createdAt,
      grants: assignments
        .filter((g) => g.userId === u.id)
        .map((g) => {
          const role = roleById.get(g.roleId);
          const centre = g.centreId ? centreById.get(g.centreId) : undefined;
          return {
            id: g.id,
            scopeType: g.scopeType,
            legalEntityId: g.legalEntityId,
            centreId: g.centreId,
            role: role ? { id: role.id, key: role.key, name: role.name } : null,
            centre: centre ? { id: centre.id, name: centre.name, code: centre.code } : null,
          };
        }),
    }));
  }

  private async presentOne(id: string, tx?: Tx) {
    const user = await this.db.user.findByIdOrThrow(id, tx);
    return (await this.present([user], tx))[0]!;
  }

  async list(auth: AuthContext, q: { page: number; pageSize: number; search?: string; status?: "ACTIVE" | "DISABLED" | "LOCKED" }) {
    this.access.assertOrganizationWide(auth, "user:read");
    const now = new Date();
    const where = {
      organizationId: auth.organizationId,
      deletedAt: null,
      ...(q.status === "LOCKED" ? { lockedUntil: { $gt: now } } : q.status ? { status: q.status } : {}),
      ...(q.search ? { $or: [{ email: contains(q.search) }, { displayName: contains(q.search) }] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.user.count({ where }),
      this.db.user.findMany({ where, orderBy: { displayName: "asc" }, ...skipTake(q) }),
    ]);
    return page(await this.present(rows), total, q);
  }

  async get(auth: AuthContext, id: string) {
    this.access.assertOrganizationWide(auth, "user:read");
    const user = await this.db.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!user) throw AppError.notFound("User");
    return (await this.present([user]))[0]!;
  }

  /** Validates every grant (existence, org membership, escalation) before anything is written. */
  private async validateGrants(auth: AuthContext, grants: GrantInput[]) {
    const seen = new Set<string>();
    for (const g of grants) {
      const key = `${g.roleId}|${scopeKey(g)}`;
      if (seen.has(key)) throw AppError.badRequest("DUPLICATE_GRANT", "The same role and scope appears twice");
      seen.add(key);
      await this.roles.assertCanGrant(auth, g.roleId, g);
    }
  }

  private grantRows(userId: string, createdById: string, grants: GrantInput[]) {
    return grants.map((g) => ({
      userId,
      roleId: g.roleId,
      scopeType: g.scopeType,
      scopeKey: scopeKey(g),
      legalEntityId: g.legalEntityId,
      centreId: g.centreId,
      createdById,
    }));
  }

  async create(auth: AuthContext, input: CreateUserInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "user:manage");
    if (input.grants.length) this.access.assertOrganizationWide(auth, "role:manage");
    await this.validateGrants(auth, input.grants);

    if (input.employeeId) {
      const emp = await this.db.employee.findFirst({ where: { id: input.employeeId, organizationId: auth.organizationId, deletedAt: null } });
      if (!emp) throw AppError.badRequest("EMPLOYEE_NOT_FOUND", "Employee does not exist");
      if (await this.db.user.findFirst({ where: { employeeId: emp.id } })) throw AppError.conflict("EMPLOYEE_ALREADY_LINKED", "That employee already has a user account");
    }
    if (await this.db.user.findFirst({ where: { email: input.email } })) {
      throw AppError.conflict("EMAIL_IN_USE", "A user with this email already exists");
    }

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    const user = await this.db.transaction(async (tx) => {
      const created = await this.db.user.create({
        data: {
          organizationId: auth.organizationId,
          email: input.email,
          displayName: input.displayName,
          employeeId: input.employeeId,
          passwordHash,
          mustChangePassword: true,
        },
        tx,
      });
      if (input.grants.length) await this.db.userRoleAssignment.createMany({ data: this.grantRows(created.id, auth.userId, input.grants), tx });
      await this.audit.record(
        { action: "user.create", entityType: "User", entityId: created.id, actor: auth, changes: { email: created.email, grants: input.grants.length }, meta },
        tx,
      );
      return this.presentOne(created.id, tx);
    });
    // The temporary password is returned exactly once and is never stored in clear text.
    let invite: { requested: boolean; delivered: boolean; reason?: string } = { requested: false, delivered: false };
    if (input.sendInvite) {
      const sent = await this.passwordReset.sendInvite({ id: user.id, email: user.email, displayName: user.displayName });
      invite = { requested: true, delivered: sent.delivered, reason: sent.reason };
    }
    return { user, temporaryPassword, invite };
  }

  /** The id of the organization's Super Admin role, if it exists. */
  private async superAdminRoleId(organizationId: string, tx?: Tx): Promise<string | null> {
    return (await this.db.role.findFirst({ where: { organizationId, key: "SUPER_ADMIN" }, tx }))?.id ?? null;
  }

  /** True if removing/disabling `userId` would leave the organization without an active Super Admin. */
  private async wouldRemoveLastSuperAdmin(auth: AuthContext, userId: string, tx?: Tx): Promise<boolean> {
    const roleId = await this.superAdminRoleId(auth.organizationId, tx);
    if (!roleId) return true;
    const holders = await this.db.userRoleAssignment.distinct("userId", { roleId, scopeType: "ORGANIZATION" }, tx);
    const others = await this.db.user.count({
      where: { organizationId: auth.organizationId, id: { $in: holders, $ne: userId }, status: "ACTIVE", deletedAt: null },
      tx,
    });
    return others === 0;
  }

  async setStatus(auth: AuthContext, id: string, status: "ACTIVE" | "DISABLED", meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "user:manage");
    const result = await this.db.transaction(async (tx) => {
      const user = await this.db.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, tx });
      if (!user) throw AppError.notFound("User");
      if (status === "DISABLED") {
        if (user.id === auth.userId) throw AppError.conflict("CANNOT_DISABLE_SELF", "You cannot disable your own account");
        const superId = await this.superAdminRoleId(auth.organizationId, tx);
        const isSuper = !!superId && (await this.db.userRoleAssignment.count({ where: { userId: id, roleId: superId, scopeType: "ORGANIZATION" }, tx })) > 0;
        if (isSuper && (await this.wouldRemoveLastSuperAdmin(auth, id, tx))) {
          throw AppError.conflict("LAST_SUPER_ADMIN", "At least one active Super Admin must remain");
        }
      }
      await this.db.user.update({
        where: { id },
        data: status === "ACTIVE" ? { status, failedLoginCount: 0, lockedUntil: null } : { status },
        tx,
      });
      await this.audit.record(
        { action: status === "ACTIVE" ? "user.enable" : "user.disable", entityType: "User", entityId: id, actor: auth, changes: { from: user.status, to: status }, meta },
        tx,
      );
      return this.presentOne(id, tx);
    });
    if (status === "DISABLED") await this.sessions.revokeAllForUser(id, "USER_DISABLED");
    return result;
  }

  async replaceGrants(auth: AuthContext, id: string, grants: GrantInput[], meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "role:manage");
    await this.validateGrants(auth, grants);
    return this.db.transaction(async (tx) => {
      const user = await this.db.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, tx });
      if (!user) throw AppError.notFound("User");
      const before = await this.db.userRoleAssignment.findMany({ where: { userId: id }, tx });
      const superId = await this.superAdminRoleId(auth.organizationId, tx);
      const hadSuper = before.some((g) => g.roleId === superId && g.scopeType === "ORGANIZATION");
      const willHaveSuper = grants.some((g) => g.roleId === superId && g.scopeType === "ORGANIZATION");
      if (hadSuper && !willHaveSuper && (await this.wouldRemoveLastSuperAdmin(auth, id, tx))) {
        throw AppError.conflict("LAST_SUPER_ADMIN", "At least one active Super Admin must remain");
      }
      // Escalation was already checked for the new set; removing a weaker or equal role is fine.
      await this.db.userRoleAssignment.deleteMany({ where: { userId: id }, tx });
      if (grants.length) await this.db.userRoleAssignment.createMany({ data: this.grantRows(id, auth.userId, grants), tx });
      const roleKeyOf = new Map((await this.db.role.findMany({ where: { organizationId: auth.organizationId }, tx })).map((r) => [r.id, r.key]));
      await this.audit.record(
        {
          action: "user.grants_replaced",
          entityType: "User",
          entityId: id,
          actor: auth,
          changes: {
            before: before.map((g) => ({ role: roleKeyOf.get(g.roleId), scope: g.scopeKey })),
            after: grants.map((g) => ({ role: roleKeyOf.get(g.roleId), scope: scopeKey(g) })),
          },
          meta,
        },
        tx,
      );
      return this.presentOne(id, tx);
    });
  }

  /** Admin-initiated reset: new one-time password, forced change, all sessions revoked. */
  async resetPassword(auth: AuthContext, id: string, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "user:manage");
    const user = await this.db.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!user) throw AppError.notFound("User");
    if (user.id === auth.userId) throw AppError.conflict("USE_CHANGE_PASSWORD", "Use change password for your own account");
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    await this.db.transaction(async (tx) => {
      await this.db.user.update({ where: { id }, data: { passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null }, tx });
      await this.audit.record({ action: "user.password_reset", entityType: "User", entityId: id, actor: auth, meta }, tx);
    });
    await this.sessions.revokeAllForUser(id, "PASSWORD_RESET");
    return { temporaryPassword };
  }

  async resetMfa(auth: AuthContext, id: string, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "user:manage");
    const user = await this.db.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!user) throw AppError.notFound("User");
    await this.db.transaction(async (tx) => {
      await this.db.user.update({ where: { id }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaLastStep: null }, tx });
      await this.audit.record({ action: "user.mfa_reset", entityType: "User", entityId: id, actor: auth, meta }, tx);
    });
    await this.sessions.revokeAllForUser(id, "MFA_RESET");
  }

  async revokeSessions(auth: AuthContext, id: string, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "session:revoke_any");
    const user = await this.db.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!user) throw AppError.notFound("User");
    const revoked = await this.sessions.revokeAllForUser(id, "ADMIN_REVOKED");
    await this.audit.record({ action: "user.sessions_revoked", entityType: "User", entityId: id, actor: auth, changes: { revoked }, meta });
    return { revoked };
  }

  async loginHistory(auth: AuthContext, id: string) {
    this.access.assertOrganizationWide(auth, "user:read");
    const user = await this.db.user.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!user) throw AppError.notFound("User");
    const rows = await this.db.loginHistory.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 50 });
    return { items: rows.map((r) => ({ id: r.id, success: r.success, failureReason: r.failureReason, ipAddress: r.ipAddress, userAgent: r.userAgent, createdAt: r.createdAt })) };
  }
}
