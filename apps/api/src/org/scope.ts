import type { PermissionCode } from "@peopleos/shared-types";
import type { AccessService } from "../access/access.service";
import type { AuthContext } from "../common/auth-context";
import type { Db, Tx } from "../infra/infra.module";

type Filter = Record<string, unknown>;

/**
 * Database filter for the centres a caller may see under `permission`.
 * Organization scope sees everything; legal-entity scope sees that entity's centres;
 * centre scope sees only the granted centres. TEAM/SELF grants see no centres.
 */
export function centreVisibility(access: AccessService, auth: AuthContext, permission: PermissionCode): Filter {
  const s = access.scope(auth, permission);
  if (s.organization) return {};
  const or = [
    ...(s.legalEntityIds.length ? [{ legalEntityId: { $in: s.legalEntityIds } }] : []),
    ...(s.centreIds.length ? [{ id: { $in: s.centreIds } }] : []),
  ];
  // An empty $or is invalid in MongoDB: no grants means no visible centres.
  return or.length ? { $or: or } : { id: { $in: [] } };
}

/**
 * Ids of the centres a caller may see, or `null` when every centre is visible. Departments and
 * posts carry their centre id, so a restricted caller's query is simply `centreId: { $in: ids }`
 * and never loads another centre's rows.
 */
export async function visibleCentreIds(
  db: Db,
  access: AccessService,
  auth: AuthContext,
  permission: PermissionCode,
  tx?: Tx,
): Promise<string[] | null> {
  const s = access.scope(auth, permission);
  if (s.organization) return null;
  return db.centre.distinct("id", { organizationId: auth.organizationId, deletedAt: null, ...centreVisibility(access, auth, permission) }, tx);
}

/** `{ centreId: { $in: ids } }` for a restricted caller, `{}` for an unrestricted one. */
export const centreIdFilter = (ids: string[] | null): Filter => (ids === null ? {} : { centreId: { $in: ids } });
