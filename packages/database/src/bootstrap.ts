import { SYSTEM_ROLES } from "@peopleos/shared-types";
import type { Database } from "./database";

/**
 * Creates the built-in roles for an organization with their default permission sets, and keeps
 * them current as the permission catalog grows.
 *
 * After the first seed the database is authoritative: an administrator's edits are never
 * reverted. A role remembers which permissions the catalog had already offered it
 * (`seededPermissions`), so a later release that adds a permission to a role's defaults adds
 * exactly that permission and nothing the administrator removed. Super Admin always holds everything.
 */
export async function ensureSystemRoles(db: Database, organizationId: string): Promise<void> {
  for (const def of SYSTEM_ROLES) {
    const existing = await db.role.findFirst({ where: { organizationId, key: def.key } });
    if (!existing) {
      await db.role.create({
        data: {
          organizationId,
          key: def.key,
          name: def.name,
          description: def.description,
          isSystem: true,
          permissions: [...def.permissions],
          seededPermissions: [...def.permissions],
        },
      });
      continue;
    }
    if (def.key === "SUPER_ADMIN") {
      if (existing.permissions.length !== def.permissions.length) {
        await db.role.update({ where: { id: existing.id }, data: { permissions: [...def.permissions], seededPermissions: [...def.permissions] } });
      }
      continue;
    }
    // A role from before this tracking existed counts everything it has now as already offered.
    const offered = new Set(existing.seededPermissions ?? existing.permissions);
    const fresh = def.permissions.filter((p) => !offered.has(p));
    if (fresh.length || !existing.seededPermissions) {
      await db.role.update({
        where: { id: existing.id },
        data: { permissions: [...new Set([...existing.permissions, ...fresh])], seededPermissions: [...new Set([...offered, ...def.permissions])] },
      });
    }
  }
}
/** The attendance settings every centre must have. Centres created before attendance existed lack them. */
const CENTRE_ATTENDANCE_DEFAULTS: Record<string, unknown> = {
  latitude: null,
  longitude: null,
  geofenceRadiusM: 100,
  workStart: "09:00",
  workEnd: "18:00",
  graceMinutes: 15,
  fullDayMinutes: 480,
  halfDayMinutes: 240,
  weeklyOffs: [0],
  requireSelfie: false,
};

/**
 * Fills in attendance settings that a centre record does not have at all (not "set to empty").
 * Without this a centre made before attendance existed reads as having a geofence with no centre
 * point, and shift times of "NaN". Safe to run on every start: it only touches missing fields.
 */
export async function ensureCentreDefaults(db: Database): Promise<number> {
  const col = db.centre.model.collection;
  let touched = 0;
  for (const [field, value] of Object.entries(CENTRE_ATTENDANCE_DEFAULTS)) {
    const r = await col.updateMany({ [field]: { $exists: false } } as never, { $set: { [field]: value } } as never);
    touched += r.modifiedCount;
  }
  return touched;
}