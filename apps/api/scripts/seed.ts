/**
 * First-run bootstrap: `pnpm db:seed`.
 * Creates the permission catalog, the organization, built-in roles and the first Super Admin
 * from SEED_* environment variables. Safe to re-run. Contains no demo or fake business data.
 */
import { createPrismaClient } from "@peopleos/database";
import { passwordSchema } from "@peopleos/validation";
import { loadEnv } from "../src/config/env";
import { bootstrapOrganization } from "../src/seed/bootstrap-org";

async function main() {
  const env = loadEnv();
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) throw new Error("Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env");
  const check = passwordSchema.safeParse(password);
  if (!check.success) throw new Error(`SEED_ADMIN_PASSWORD is too weak: ${check.error.issues.map((i) => i.message).join(", ")}`);

  const prisma = createPrismaClient({ connectionString: env.DATABASE_URL });
  try {
    const result = await bootstrapOrganization(prisma, {
      organizationName: process.env.SEED_ORG_NAME ?? "My Company",
      adminEmail: email,
      adminPassword: password,
    });
    // eslint-disable-next-line no-console
    console.log(
      `Organization ${result.createdOrganization ? "created" : "already existed"}; ` +
        `Super Admin ${result.createdAdmin ? `created (${email}); change the password at first sign-in` : "already existed (password untouched)"}.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
