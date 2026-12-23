import { ensureSystemRoles, type Database } from "@peopleos/database";
import { hashPassword } from "../crypto/password";
import { ensureDefaultDocumentTypes } from "../documents/default-document-types";
import { ensureDefaultLeaveTypes } from "../leave/default-leave-types";
import { ensureCompanyEntity } from "../org/company";

export interface BootstrapInput {
  organizationName: string;
  adminEmail: string;
  adminDisplayName?: string;
  adminPassword: string;
}

export interface BootstrapResult {
  organizationId: string;
  createdOrganization: boolean;
  createdAdmin: boolean;
}

/**
 * Idempotent first-run setup: the organization record, built-in roles and the first Super Admin.
 * Re-running never overwrites an existing admin's password, and never creates a second
 * organization (single organization per deployment).
 */
export async function bootstrapOrganization(db: Database, input: BootstrapInput): Promise<BootstrapResult> {
  let org = await db.organization.findFirst({ orderBy: { createdAt: "asc" } });
  const createdOrganization = !org;
  org ??= await db.organization.create({ data: { name: input.organizationName } });
  await ensureSystemRoles(db, org.id);
  await ensureCompanyEntity(db, org.id);
  await ensureDefaultLeaveTypes(db, org.id);
  await ensureDefaultDocumentTypes(db, org.id);

  const email = input.adminEmail.trim().toLowerCase();
  let createdAdmin = false;
  const existing = await db.user.findFirst({ where: { email } });
  if (!existing) {
    const superAdmin = await db.role.findFirstOrThrow({ where: { organizationId: org.id, key: "SUPER_ADMIN" } });
    const user = await db.user.create({
      data: {
        organizationId: org.id,
        email,
        displayName: input.adminDisplayName ?? "Super Admin",
        passwordHash: await hashPassword(input.adminPassword),
        mustChangePassword: true,
      },
    });
    await db.userRoleAssignment.create({ data: { userId: user.id, roleId: superAdmin.id, scopeType: "ORGANIZATION", scopeKey: "ORGANIZATION" } });
    createdAdmin = true;
  }
  return { organizationId: org.id, createdOrganization, createdAdmin };
}
