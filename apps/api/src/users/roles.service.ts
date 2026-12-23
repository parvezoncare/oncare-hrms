import { Inject, Injectable } from "@nestjs/common";
import { can, hasPermission, type ResourceContext } from "@peopleos/business-rules";
import { PERMISSIONS, type PermissionCode } from "@peopleos/shared-types";
import type { CreateRoleInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import { toActor, type AuthContext, type RequestMeta } from "../common/auth-context";
import { PRISMA, type Db } from "../infra/infra.module";

export interface GrantTarget {
  scopeType: "ORGANIZATION" | "LEGAL_ENTITY" | "CENTRE" | "TEAM" | "SELF";
  legalEntityId: string | null;
  centreId: string | null;
}

@Injectable()
export class RolesService {
  constructor(
    @Inject(PRISMA) private readonly prisma: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  permissionCatalog(auth: AuthContext) {
    this.access.assertOrganizationWide(auth, "role:read");
    return { items: PERMISSIONS };
  }

  async list(auth: AuthContext) {
    this.access.assertOrganizationWide(auth, "role:read");
    const roles = await this.prisma.role.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: [{ isSystem: "desc" }, { name: "asc" }],
      include: { permissions: { include: { permission: { select: { code: true } } } }, _count: { select: { assignments: true } } },
    });
    return {
      items: roles.map((r) => ({
        id: r.id,
        key: r.key,
        name: r.name,
        description: r.description,
        isSystem: r.isSystem,
        assignmentCount: r._count.assignments,
        permissions: r.permissions.map((p) => p.permission.code).sort(),
      })),
    };
  }

  /**
   * Privilege-escalation guard. A caller may only hand out a role if they themselves hold every
   * permission in it, in a scope that covers the grant being made. Without this, anyone with
   * `role:manage` could mint themselves (or an accomplice) a stronger role.
   */
  async assertCanGrant(auth: AuthContext, roleId: string, target: GrantTarget): Promise<void> {
    const role = await this.prisma.role.findFirst({
      where: { id: roleId, organizationId: auth.organizationId },
      include: { permissions: { include: { permission: { select: { code: true } } } } },
    });
    if (!role) throw AppError.badRequest("ROLE_NOT_FOUND", "Role does not exist");

    let resource: ResourceContext | null = null;
    if (target.scopeType === "ORGANIZATION") resource = {};
    else if (target.scopeType === "LEGAL_ENTITY") resource = { legalEntityId: target.legalEntityId };
    else if (target.scopeType === "CENTRE") {
      const centre = await this.prisma.centre.findFirst({
        where: { id: target.centreId!, organizationId: auth.organizationId, deletedAt: null },
        select: { id: true, legalEntityId: true },
      });
      if (!centre) throw AppError.badRequest("CENTRE_NOT_FOUND", "Centre does not exist");
      resource = { centreId: centre.id, legalEntityId: centre.legalEntityId };
    }
    if (target.scopeType === "LEGAL_ENTITY") {
      const le = await this.prisma.legalEntity.findFirst({ where: { id: target.legalEntityId!, organizationId: auth.organizationId, deletedAt: null } });
      if (!le) throw AppError.badRequest("LEGAL_ENTITY_NOT_FOUND", "Legal entity does not exist");
    }

    for (const { permission } of role.permissions) {
      const code = permission.code as PermissionCode;
      const ok = resource ? can(toActor(auth), auth.grants, code, resource) : hasPermission(auth.grants, code);
      if (!ok) throw AppError.forbidden("PRIVILEGE_ESCALATION", `You cannot grant "${role.name}" because it includes ${code}, which you do not hold in that scope`);
    }
  }

  private assertOrgWideHolds(auth: AuthContext, codes: readonly string[]) {
    for (const code of codes) {
      if (!can(toActor(auth), auth.grants, code as PermissionCode, {})) {
        throw AppError.forbidden("PRIVILEGE_ESCALATION", `You cannot assign ${code} because you do not hold it organization-wide`);
      }
    }
  }

  private async idsFor(codes: readonly string[]) {
    const perms = await this.prisma.permission.findMany({ where: { code: { in: [...codes] } }, select: { id: true, code: true } });
    if (perms.length !== new Set(codes).size) throw AppError.badRequest("UNKNOWN_PERMISSION", "One or more permission codes do not exist");
    return perms;
  }

  async create(auth: AuthContext, input: CreateRoleInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "role:manage");
    this.assertOrgWideHolds(auth, input.permissions);
    const perms = await this.idsFor(input.permissions);
    return this.prisma.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: { organizationId: auth.organizationId, key: input.key, name: input.name, description: input.description, isSystem: false },
      });
      await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
      await this.audit.record({ action: "role.create", entityType: "Role", entityId: role.id, actor: auth, changes: { key: role.key, permissions: input.permissions }, meta }, tx);
      return { id: role.id, key: role.key, name: role.name, description: role.description, isSystem: false, permissions: [...input.permissions].sort() };
    });
  }

  async setPermissions(auth: AuthContext, roleId: string, codes: string[], meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "role:manage");
    const role = await this.prisma.role.findFirst({
      where: { id: roleId, organizationId: auth.organizationId },
      include: { permissions: { include: { permission: { select: { id: true, code: true } } } } },
    });
    if (!role) throw AppError.notFound("Role");
    if (role.key === "SUPER_ADMIN") throw AppError.conflict("ROLE_PROTECTED", "The Super Admin role always has every permission and cannot be edited");

    const current = new Set(role.permissions.map((p) => p.permission.code));
    const next = new Set(codes);
    const added = [...next].filter((c) => !current.has(c));
    const removed = [...current].filter((c) => !next.has(c));
    // Only newly added permissions are an escalation concern; removing is always allowed.
    this.assertOrgWideHolds(auth, added);
    const addedPerms = await this.idsFor(added);

    await this.prisma.$transaction(async (tx) => {
      if (removed.length) {
        await tx.rolePermission.deleteMany({ where: { roleId, permission: { code: { in: removed } } } });
      }
      if (addedPerms.length) {
        await tx.rolePermission.createMany({ data: addedPerms.map((p) => ({ roleId, permissionId: p.id })) });
      }
      await this.audit.record({ action: "role.permissions_changed", entityType: "Role", entityId: roleId, actor: auth, changes: { role: role.key, added, removed }, meta }, tx);
    });
    return { id: role.id, key: role.key, permissions: [...next].sort() };
  }

  async remove(auth: AuthContext, roleId: string, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "role:manage");
    const role = await this.prisma.role.findFirst({ where: { id: roleId, organizationId: auth.organizationId }, include: { _count: { select: { assignments: true } } } });
    if (!role) throw AppError.notFound("Role");
    if (role.isSystem) throw AppError.conflict("ROLE_PROTECTED", "Built-in roles cannot be deleted");
    if (role._count.assignments > 0) throw AppError.conflict("ROLE_IN_USE", `${role._count.assignments} user assignment(s) use this role`);
    await this.prisma.$transaction(async (tx) => {
      await tx.role.delete({ where: { id: roleId } });
      await this.audit.record({ action: "role.delete", entityType: "Role", entityId: roleId, actor: auth, changes: { key: role.key }, meta }, tx);
    });
  }
}
