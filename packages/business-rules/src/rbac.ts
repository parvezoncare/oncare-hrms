import type { PermissionCode, ScopeType } from "@peopleos/shared-types";

/**
 * Authorization scope evaluation. Pure functions, no I/O, so the rules can be tested
 * exhaustively and reused by API services (the only place they are enforced).
 *
 * Semantics are deny-by-default:
 *  - A grant only counts if its role contains the permission.
 *  - A scoped grant only matches a resource whose relevant identifier matches.
 *  - A resource that carries no identifier for a scope cannot be matched by that scope
 *    (for example an organization-level setting is not reachable from a CENTRE grant).
 */

export interface Grant {
  roleKey: string;
  permissions: ReadonlySet<string>;
  scopeType: ScopeType;
  legalEntityId?: string | null;
  centreId?: string | null;
}

export interface Actor {
  userId: string;
  /** The employee record linked to the user, if any. */
  employeeId?: string | null;
}

export interface ResourceContext {
  legalEntityId?: string | null;
  centreId?: string | null;
  /** Employee the resource belongs to (for SELF scope). */
  ownerEmployeeId?: string | null;
  /**
   * Ids of every manager above the owner in the reporting hierarchy. The service
   * resolves this from the database; TEAM scope matches when the actor is in it.
   */
  managerChainIds?: readonly string[];
}

function grantMatchesResource(grant: Grant, actor: Actor, resource: ResourceContext): boolean {
  switch (grant.scopeType) {
    case "ORGANIZATION":
      return true;
    case "LEGAL_ENTITY":
      return !!grant.legalEntityId && grant.legalEntityId === resource.legalEntityId;
    case "CENTRE":
      return !!grant.centreId && grant.centreId === resource.centreId;
    case "TEAM":
      return !!actor.employeeId && (resource.managerChainIds ?? []).includes(actor.employeeId);
    case "SELF":
      return !!actor.employeeId && actor.employeeId === resource.ownerEmployeeId;
    default:
      return false;
  }
}

/** True if the actor holds `permission` in some scope (a capability check, no resource). */
export function hasPermission(grants: readonly Grant[], permission: PermissionCode): boolean {
  return grants.some((g) => g.permissions.has(permission));
}

/** True if the actor holds `permission` in a scope that covers `resource`. */
export function can(
  actor: Actor,
  grants: readonly Grant[],
  permission: PermissionCode,
  resource: ResourceContext,
): boolean {
  return grants.some((g) => g.permissions.has(permission) && grantMatchesResource(g, actor, resource));
}

/**
 * Summarises where a permission applies, for building list queries. Services translate
 * this into a database filter, so a CENTRE-scoped user never even fetches other centres.
 */
export interface ScopeSummary {
  organization: boolean;
  legalEntityIds: string[];
  centreIds: string[];
  team: boolean;
  self: boolean;
  /** True when the permission is held in no scope at all. */
  none: boolean;
}

export function summarizeScope(grants: readonly Grant[], permission: PermissionCode): ScopeSummary {
  const summary: ScopeSummary = {
    organization: false,
    legalEntityIds: [],
    centreIds: [],
    team: false,
    self: false,
    none: true,
  };
  for (const g of grants) {
    if (!g.permissions.has(permission)) continue;
    summary.none = false;
    switch (g.scopeType) {
      case "ORGANIZATION":
        summary.organization = true;
        break;
      case "LEGAL_ENTITY":
        if (g.legalEntityId && !summary.legalEntityIds.includes(g.legalEntityId)) {
          summary.legalEntityIds.push(g.legalEntityId);
        }
        break;
      case "CENTRE":
        if (g.centreId && !summary.centreIds.includes(g.centreId)) summary.centreIds.push(g.centreId);
        break;
      case "TEAM":
        summary.team = true;
        break;
      case "SELF":
        summary.self = true;
        break;
    }
  }
  return summary;
}

/** Validates that a grant's scope identifiers are consistent with its scope type. */
export function validateGrantShape(input: {
  scopeType: ScopeType;
  legalEntityId?: string | null;
  centreId?: string | null;
}): string | null {
  switch (input.scopeType) {
    case "LEGAL_ENTITY":
      if (!input.legalEntityId) return "LEGAL_ENTITY scope requires legalEntityId";
      if (input.centreId) return "LEGAL_ENTITY scope must not carry centreId";
      return null;
    case "CENTRE":
      if (!input.centreId) return "CENTRE scope requires centreId";
      if (input.legalEntityId) return "CENTRE scope must not carry legalEntityId";
      return null;
    default:
      if (input.legalEntityId || input.centreId) return `${input.scopeType} scope must not carry scope identifiers`;
      return null;
  }
}

/** Stable key used for the (user, role, scope) uniqueness constraint. */
export function scopeKey(input: {
  scopeType: ScopeType;
  legalEntityId?: string | null;
  centreId?: string | null;
}): string {
  switch (input.scopeType) {
    case "LEGAL_ENTITY":
      return `LEGAL_ENTITY:${input.legalEntityId}`;
    case "CENTRE":
      return `CENTRE:${input.centreId}`;
    default:
      return input.scopeType;
  }
}
