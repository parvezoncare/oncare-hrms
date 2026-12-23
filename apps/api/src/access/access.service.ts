import { Injectable } from "@nestjs/common";
import {
  can,
  summarizeScope,
  type ResourceContext,
  type ScopeSummary,
} from "@peopleos/business-rules";
import type { PermissionCode } from "@peopleos/shared-types";
import { AppError } from "../common/app-error";
import { toActor, type AuthContext } from "../common/auth-context";

/**
 * The only place services ask "may this caller do X to that resource?". Wraps the pure rules in
 * @peopleos/business-rules and converts denials into HTTP errors. Every protected service method
 * must go through here; the frontend's idea of permissions is never consulted.
 */
@Injectable()
export class AccessService {
  /** Throws 403 unless a grant of `permission` covers `resource`. */
  assert(auth: AuthContext, permission: PermissionCode, resource: ResourceContext): void {
    if (!can(toActor(auth), auth.grants, permission, resource)) throw AppError.forbidden();
  }

  /**
   * Like `assert`, but answers 404 for resources outside the caller's scope on read paths, so a
   * restricted user cannot probe which ids exist in other centres.
   */
  assertVisible(auth: AuthContext, permission: PermissionCode, resource: ResourceContext, what: string): void {
    if (!can(toActor(auth), auth.grants, permission, resource)) throw AppError.notFound(what);
  }

  allowed(auth: AuthContext, permission: PermissionCode, resource: ResourceContext): boolean {
    return can(toActor(auth), auth.grants, permission, resource);
  }

  /** Org-wide permissions (no centre/entity scoping) must be held in ORGANIZATION scope. */
  assertOrganizationWide(auth: AuthContext, permission: PermissionCode): void {
    this.assert(auth, permission, {});
  }

  scope(auth: AuthContext, permission: PermissionCode): ScopeSummary {
    return summarizeScope(auth.grants, permission);
  }

  /** Permission codes held in at least one scope (sent to the UI as a hint only). */
  permissionHints(auth: AuthContext): PermissionCode[] {
    const out = new Set<string>();
    for (const g of auth.grants) for (const p of g.permissions) out.add(p);
    return [...out].sort() as PermissionCode[];
  }
}
