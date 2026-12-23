import { ensureSystemRoles, syncPermissionCatalog, type PrismaClient } from "@peopleos/database";
import { hashPassword } from "../crypto/password";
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
 * Idempotent first-run setup: permission catalog, the organization record, built-in roles and
 * the first Super Admin. Re-running never overwrites an existing admin's password, and never
 * creates a second organization (single organization per deployment).
 */
export async function bootstrapOrganization(prisma: PrismaClient, input: BootstrapInput): Promise<BootstrapResult> {
  await syncPermissionCatalog(prisma);

  let org = await prisma.organization.findFirst({ orderBy: { createdAt: "asc" } });
  const createdOrganization = !org;
  org ??= await prisma.organization.create({ data: { name: input.organizationName } });

  await ensureSystemRoles(prisma, org.id);
  await ensureCompanyEntity(prisma, org.id);

  const email = input.adminEmail.trim().toLowerCase();
  let createdAdmin = false;
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) {
    const superAdmin = await prisma.role.findUniqueOrThrow({ where: { organizationId_key: { organizationId: org.id, key: "SUPER_ADMIN" } } });
    await prisma.user.create({
      data: {
        organizationId: org.id,
        email,
        displayName: input.adminDisplayName ?? "Super Admin",
        passwordHash: await hashPassword(input.adminPassword),
        mustChangePassword: true,
        grants: { create: { roleId: superAdmin.id, scopeType: "ORGANIZATION", scopeKey: "ORGANIZATION" } },
      },
    });
    createdAdmin = true;
  }
  return { organizationId: org.id, createdOrganization, createdAdmin };
}
