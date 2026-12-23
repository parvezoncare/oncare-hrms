import { SYSTEM_ROLES } from "@peopleos/shared-types";
import type { Database } from "./database";

/**
 * Creates the built-in roles for an organization with their default permission sets.
 *
 * Existing roles are left untouched: after the first seed the database is authoritative, so
 * administrators' edits are never silently reverted by a deploy. Missing roles are created.
 */
export async function ensureSystemRoles(db: Database, organizationId: string): Promise<void> {
  for (const def of SYSTEM_ROLES) {
    const existing = await db.role.findFirst({ where: { organizationId, key: def.key } });
    if (existing) continue;
    await db.role.create({
      data: {
        organizationId,
        key: def.key,
        name: def.name,
        description: def.description,
        isSystem: true,
        permissions: [...def.permissions],
      },
    });
  }
}
