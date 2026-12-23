import type { Prisma } from "@peopleos/database";
import type { PermissionCode } from "@peopleos/shared-types";
import type { AccessService } from "../access/access.service";
import type { AuthContext } from "../common/auth-context";

/**
 * Database filter for the centres a caller may see under `permission`.
 * Organization scope sees everything; legal-entity scope sees that entity's centres;
 * centre scope sees only the granted centres. TEAM/SELF grants see no centres.
 * Used directly for centres, and nested for departments and designations, so a restricted
 * caller never loads another centre's rows.
 */
export function centreVisibility(access: AccessService, auth: AuthContext, permission: PermissionCode): Prisma.CentreWhereInput {
  const s = access.scope(auth, permission);
  if (s.organization) return {};
  return {
    OR: [
      ...(s.legalEntityIds.length ? [{ legalEntityId: { in: s.legalEntityIds } }] : []),
      ...(s.centreIds.length ? [{ id: { in: s.centreIds } }] : []),
    ],
  };
}
