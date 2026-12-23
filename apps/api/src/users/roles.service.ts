import { Inject, Injectable } from "@nestjs/common";
import { can, hasPermission, type ResourceContext } from "@peopleos/business-rules";
import { PERMISSIONS, isPermissionCode, type PermissionCode } from "@peopleos/shared-types";
import type { CreateRoleInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import { toActor, type AuthContext, type RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";

export interface GrantTarget {
  scopeType: "ORGANIZATION" | "LEGAL_ENTITY" | "CENTRE" | "TEAM" | "SELF";
  legalEntityId: string | null;
  centreId: string | null;
}

@Injectable()
export class RolesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  permissionCatalog(auth: AuthContext) {
    this.access.assertOrganizationWide(auth, "role:read");
    return { items: PERMISSIONS };
  }

  async list(auth: AuthContext) {
    this.access.assertOrganizationWide(auth, "role:read");
    const roles = await this.db.role.findMany({ where: { organizationId: auth.organizationId }, orderBy: [{ isSystem: "desc" }, { name: "asc" }] });
    const items = [];
    for (const r of roles) {
      items.push({
        id: r.id,
        key: r.key,
        name: r.name,
        description: r.description,
        isSystem: r.isSystem,
        assignmentCount: await this.db.userRoleAssignment.count({ where: { roleId: r.id } }),
        permissions: [...r.permissions].sort(),
      });
    }
    return { items };
  }

  /**
   * Privilege-escalation guard. A caller may only hand out a role if they themselves hold every
   * permission in it, in a scope that covers the grant being made. Without this, anyone with
   * `role:manage` could mint themselves (or an accomplice) a stronger role.
   */
  async assertCanGrant(auth: AuthContext, roleId: string, target: GrantTarget): Promise<void> {
    const role = await this.db.role.findFirst({ where: { id: roleId, organizationId: auth.organizationId } });
    if (!role) throw AppError.badRequest("ROLE_NOT_FOUND", "Role does not exist");

    let resource: ResourceContext | null = null;
    if (target.scopeType === "ORGANIZATION") resource = {};
    else if (target.scopeType === "LEGAL_ENTITY") resource = { legalEntityId: target.legalEntityId };
    else if (target.scopeType === "CENTRE") {
      const centre = await this.db.centre.findFirst({ where: { id: target.centreId!, organizationId: auth.organizationId, deletedAt: null } });
      if (!centre) throw AppError.badRequest("CENTRE_NOT_FOUND", "Centre does not exist");
      resource = { centreId: centre.id, legalEntityId: centre.legalEntityId };
    }
    if (target.scopeType === "LEGAL_ENTITY") {
      const le = await this.db.legalEntity.findFirst({ where: { id: target.legalEntityId!, organizationId: auth.organizationId, deletedAt: null } });
      if (!le) throw AppError.badRequest("LEGAL_ENTITY_NOT_FOUND", "Legal entity does not exist");
    }

    for (const permission of role.permissions) {
      const code = permission as PermissionCode;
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

  private assertKnown(codes: readonly string[]) {
    if (!codes.every((c) => isPermissionCode(c))) throw AppError.badRequest("UNKNOWN_PERMISSION", "One or more permission codes do not exist");
  }

  async create(auth: AuthContext, input: CreateRoleInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "role:manage");
    this.assertOrgWideHolds(auth, input.permissions);
    this.assertKnown(input.permissions);
    const permissions = [...new Set(input.permissions)].sort();
    return this.db.transaction(async (tx) => {
      const role = await this.db.role.create({
        data: { organizationId: auth.organizationId, key: input.key, name: input.name, description: input.description, isSystem: false, permissions },
        tx,
      });
      await this.audit.record({ action: "role.create", entityType: "Role", entityId: role.id, actor: auth, changes: { key: role.key, permissions: input.permissions }, meta }, tx);
      return { id: role.id, key: role.key, name: role.name, description: role.description, isSystem: false, permissions };
    });
  }

  async setPermissions(auth: AuthContext, roleId: string, codes: string[], meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "role:manage");
    const role = await this.db.role.findFirst({ where: { id: roleId, organizationId: auth.organizationId } });
    if (!role) throw AppError.notFound("Role");
    if (role.key === "SUPER_ADMIN") throw AppError.conflict("ROLE_PROTECTED", "The Super Admin role always has every permission and cannot be edited");

    const current = new Set(role.permissions);
    const next = new Set(codes);
    const added = [...next].filter((c) => !current.has(c));
    const removed = [...current].filter((c) => !next.has(c));
    // Only newly added permissions are an escalation concern; removing is always allowed.
    this.assertOrgWideHolds(auth, added);
    this.assertKnown(added);

    await this.db.transaction(async (tx) => {
      await this.db.role.update({ where: { id: roleId }, data: { permissions: [...next].sort() }, tx });
      await this.audit.record({ action: "role.permissions_changed", entityType: "Role", entityId: roleId, actor: auth, changes: { role: role.key, added, removed }, meta }, tx);
    });
    return { id: role.id, key: role.key, permissions: [...next].sort() };
  }

  async remove(auth: AuthContext, roleId: string, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "role:manage");
    const role = await this.db.role.findFirst({ where: { id: roleId, organizationId: auth.organizationId } });
    if (!role) throw AppError.notFound("Role");
    if (role.isSystem) throw AppError.conflict("ROLE_PROTECTED", "Built-in roles cannot be deleted");
    const assignments = await this.db.userRoleAssignment.count({ where: { roleId } });
    if (assignments > 0) throw AppError.conflict("ROLE_IN_USE", `${assignments} user assignment(s) use this role`);
    await this.db.transaction(async (tx) => {
      await this.db.role.delete({ where: { id: roleId }, tx });
      await this.audit.record({ action: "role.delete", entityType: "Role", entityId: roleId, actor: auth, changes: { key: role.key }, meta }, tx);
    });
  }
}
