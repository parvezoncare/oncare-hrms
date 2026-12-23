import { PERMISSIONS, SYSTEM_ROLES } from "@peopleos/shared-types";
import type { PrismaClient } from "./generated/client/client";

type Db = Pick<PrismaClient, "permission" | "role" | "rolePermission" | "$transaction">;

/**
 * Upserts every permission in the shared catalog. Safe to run on every deploy: it only adds
 * or refreshes descriptions and never removes permissions that roles may still reference.
 */
export async function syncPermissionCatalog(db: Db): Promise<number> {
  for (const p of PERMISSIONS) {
    await db.permission.upsert({
      where: { code: p.code },
      create: { code: p.code, module: p.module, description: p.description },
      update: { module: p.module, description: p.description },
    });
  }
  return PERMISSIONS.length;
}

/**
 * Creates the built-in roles for an organization with their default permission sets.
 *
 * Existing roles are left untouched except for the permissions they are missing relative to the
 * catalog *at creation time*: after the first seed, the database is authoritative so that
 * administrators' edits are never silently reverted by a deploy. New roles are created fully.
 */
export async function ensureSystemRoles(db: Db, organizationId: string): Promise<void> {
  const permissions = await db.permission.findMany({ select: { id: true, code: true } });
  const idByCode = new Map(permissions.map((p) => [p.code, p.id]));

  for (const def of SYSTEM_ROLES) {
    const existing = await db.role.findUnique({
      where: { organizationId_key: { organizationId, key: def.key } },
      select: { id: true },
    });
    if (existing) continue;

    const role = await db.role.create({
      data: {
        organizationId,
        key: def.key,
        name: def.name,
        description: def.description,
        isSystem: true,
      },
    });
    const rows = def.permissions.map((code) => {
      const permissionId = idByCode.get(code);
      if (!permissionId) throw new Error(`Permission ${code} missing from database; run syncPermissionCatalog first`);
      return { roleId: role.id, permissionId };
    });
    await db.rolePermission.createMany({ data: rows, skipDuplicates: true });
  }
}
