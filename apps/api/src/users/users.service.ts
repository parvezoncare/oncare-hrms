import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@peopleos/database";
import { scopeKey } from "@peopleos/business-rules";
import type { CreateUserInput, GrantInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { hashPassword } from "../crypto/password";
import { generateTemporaryPassword } from "../crypto/tokens";
import { PRISMA, type Db, type Tx } from "../infra/infra.module";
import { PasswordResetService } from "../auth/password-reset.service";
import { SessionService } from "../auth/session.service";
import { page, skipTake } from "../org/list";
import { RolesService } from "./roles.service";

const userSelect = {
  id: true,
  email: true,
  displayName: true,
  status: true,
  mfaEnabled: true,
  mustChangePassword: true,
  employeeId: true,
  lastLoginAt: true,
  lockedUntil: true,
  createdAt: true,
  grants: {
    select: {
      id: true,
      scopeType: true,
      legalEntityId: true,
      centreId: true,
      role: { select: { id: true, key: true, name: true } },
      centre: { select: { id: true, name: true, code: true } },
    },
  },
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(
    @Inject(PRISMA) private readonly prisma: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly roles: RolesService,
    private readonly sessions: SessionService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  async list(auth: AuthContext, q: { page: number; pageSize: number; search?: string; status?: "ACTIVE" | "DISABLED" | "LOCKED" }) {
    this.access.assertOrganizationWide(auth, "user:read");
    const now = new Date();
    const where: Prisma.UserWhereInput = {
      organizationId: auth.organizationId,
      deletedAt: null,
      ...(q.status === "LOCKED"
        ? { lockedUntil: { gt: now } }
        : q.status
          ? { status: q.status }
          : {}),
      ...(q.search ? { OR: [{ email: { contains: q.search, mode: "insensitive" } }, { displayName: { contains: q.search, mode: "insensitive" } }] } : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, orderBy: { displayName: "asc" }, ...skipTake(q), select: userSelect }),
    ]);
    return page(items, total, q);
  }

  async get(auth: AuthContext, id: string) {
    this.access.assertOrganizationWide(auth, "user:read");
    const user = await this.prisma.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, select: userSelect });
    if (!user) throw AppError.notFound("User");
    return user;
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
      const emp = await this.prisma.employee.findFirst({ where: { id: input.employeeId, organizationId: auth.organizationId, deletedAt: null }, include: { user: { select: { id: true } } } });
      if (!emp) throw AppError.badRequest("EMPLOYEE_NOT_FOUND", "Employee does not exist");
      if (emp.user) throw AppError.conflict("EMPLOYEE_ALREADY_LINKED", "That employee already has a user account");
    }
    if (await this.prisma.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
      throw AppError.conflict("EMAIL_IN_USE", "A user with this email already exists");
    }

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          organizationId: auth.organizationId,
          email: input.email,
          displayName: input.displayName,
          employeeId: input.employeeId,
          passwordHash,
          mustChangePassword: true,
        },
      });
      if (input.grants.length) await tx.userRoleAssignment.createMany({ data: this.grantRows(created.id, auth.userId, input.grants) });
      await this.audit.record(
        { action: "user.create", entityType: "User", entityId: created.id, actor: auth, changes: { email: created.email, grants: input.grants.length }, meta },
        tx,
      );
      return tx.user.findUniqueOrThrow({ where: { id: created.id }, select: userSelect });
    });
    // The temporary password is returned exactly once and is never stored in clear text.
    let invite: { requested: boolean; delivered: boolean; reason?: string } = { requested: false, delivered: false };
    if (input.sendInvite) {
      const sent = await this.passwordReset.sendInvite({ id: user.id, email: user.email, displayName: user.displayName });
      invite = { requested: true, delivered: sent.delivered, reason: sent.reason };
    }
    return { user, temporaryPassword, invite };
  }

  /** True if removing/disabling `userId` would leave the organization without an active Super Admin. */
  private async wouldRemoveLastSuperAdmin(tx: Tx | Db, auth: AuthContext, userId: string): Promise<boolean> {
    const others = await tx.user.count({
      where: {
        organizationId: auth.organizationId,
        id: { not: userId },
        status: "ACTIVE",
        deletedAt: null,
        grants: { some: { scopeType: "ORGANIZATION", role: { key: "SUPER_ADMIN" } } },
      },
    });
    return others === 0;
  }

  async setStatus(auth: AuthContext, id: string, status: "ACTIVE" | "DISABLED", meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "user:manage");
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, include: { grants: { include: { role: true } } } });
      if (!user) throw AppError.notFound("User");
      if (status === "DISABLED") {
        if (user.id === auth.userId) throw AppError.conflict("CANNOT_DISABLE_SELF", "You cannot disable your own account");
        const isSuper = user.grants.some((g) => g.role.key === "SUPER_ADMIN" && g.scopeType === "ORGANIZATION");
        if (isSuper && (await this.wouldRemoveLastSuperAdmin(tx, auth, id))) {
          throw AppError.conflict("LAST_SUPER_ADMIN", "At least one active Super Admin must remain");
        }
      }
      await tx.user.update({
        where: { id },
        data: status === "ACTIVE" ? { status, failedLoginCount: 0, lockedUntil: null } : { status },
      });
      await this.audit.record(
        { action: status === "ACTIVE" ? "user.enable" : "user.disable", entityType: "User", entityId: id, actor: auth, changes: { from: user.status, to: status }, meta },
        tx,
      );
      return tx.user.findUniqueOrThrow({ where: { id }, select: userSelect });
    }).then(async (u) => {
      if (status === "DISABLED") await this.sessions.revokeAllForUser(id, "USER_DISABLED");
      return u;
    });
  }

  async replaceGrants(auth: AuthContext, id: string, grants: GrantInput[], meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "role:manage");
    await this.validateGrants(auth, grants);
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, select: { id: true } });
      if (!user) throw AppError.notFound("User");
      const before = await tx.userRoleAssignment.findMany({ where: { userId: id }, include: { role: { select: { key: true } } } });
      const hadSuper = before.some((g) => g.role.key === "SUPER_ADMIN" && g.scopeType === "ORGANIZATION");
      const superRole = await tx.role.findFirst({ where: { organizationId: auth.organizationId, key: "SUPER_ADMIN" }, select: { id: true } });
      const willHaveSuper = grants.some((g) => g.roleId === superRole?.id && g.scopeType === "ORGANIZATION");
      if (hadSuper && !willHaveSuper && (await this.wouldRemoveLastSuperAdmin(tx, auth, id))) {
        throw AppError.conflict("LAST_SUPER_ADMIN", "At least one active Super Admin must remain");
      }
      // A caller may not strip another admin's access with a role they could not have granted;
      // but removal of a weaker or equal role is fine. Escalation was already checked for the new set.
      await tx.userRoleAssignment.deleteMany({ where: { userId: id } });
      if (grants.length) await tx.userRoleAssignment.createMany({ data: this.grantRows(id, auth.userId, grants) });
      const roleKeyOf = new Map((await tx.role.findMany({ where: { organizationId: auth.organizationId }, select: { id: true, key: true } })).map((r) => [r.id, r.key]));
      await this.audit.record(
        {
          action: "user.grants_replaced",
          entityType: "User",
          entityId: id,
          actor: auth,
          changes: {
            before: before.map((g) => ({ role: g.role.key, scope: g.scopeKey })),
            after: grants.map((g) => ({ role: roleKeyOf.get(g.roleId), scope: scopeKey(g) })),
          },
          meta,
        },
        tx,
      );
      return tx.user.findUniqueOrThrow({ where: { id }, select: userSelect });
    });
  }

  /** Admin-initiated reset: new one-time password, forced change, all sessions revoked. */
  async resetPassword(auth: AuthContext, id: string, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "user:manage");
    const user = await this.prisma.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!user) throw AppError.notFound("User");
    if (user.id === auth.userId) throw AppError.conflict("USE_CHANGE_PASSWORD", "Use change password for your own account");
    const temporaryPassword = generateTemporaryPassword();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { passwordHash: await hashPassword(temporaryPassword), mustChangePassword: true, failedLoginCount: 0, lockedUntil: null },
      });
      await this.audit.record({ action: "user.password_reset", entityType: "User", entityId: id, actor: auth, meta }, tx);
    });
    await this.sessions.revokeAllForUser(id, "PASSWORD_RESET");
    return { temporaryPassword };
  }

  async resetMfa(auth: AuthContext, id: string, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "user:manage");
    const user = await this.prisma.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!user) throw AppError.notFound("User");
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaLastStep: null } });
      await this.audit.record({ action: "user.mfa_reset", entityType: "User", entityId: id, actor: auth, meta }, tx);
    });
    await this.sessions.revokeAllForUser(id, "MFA_RESET");
  }

  async revokeSessions(auth: AuthContext, id: string, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "session:revoke_any");
    const user = await this.prisma.user.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, select: { id: true } });
    if (!user) throw AppError.notFound("User");
    const revoked = await this.sessions.revokeAllForUser(id, "ADMIN_REVOKED");
    await this.audit.record({ action: "user.sessions_revoked", entityType: "User", entityId: id, actor: auth, changes: { revoked }, meta });
    return { revoked };
  }

  async loginHistory(auth: AuthContext, id: string) {
    this.access.assertOrganizationWide(auth, "user:read");
    const user = await this.prisma.user.findFirst({ where: { id, organizationId: auth.organizationId }, select: { id: true } });
    if (!user) throw AppError.notFound("User");
    const items = await this.prisma.loginHistory.findMany({
      where: { userId: id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, success: true, failureReason: true, ipAddress: true, userAgent: true, createdAt: true },
    });
    return { items };
  }
}
