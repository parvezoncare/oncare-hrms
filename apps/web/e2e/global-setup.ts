import { execSync } from "node:child_process";
import path from "node:path";
import { createPrismaClient } from "@peopleos/database";
import { E2E_ADMIN } from "./support";

/** Wipes the test database and creates the first Super Admin exactly as a real deployment would. */
export default async function globalSetup() {
  const url = process.env.TEST_DATABASE_URL!;
  const prisma = createPrismaClient({ connectionString: url });
  try {
    const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  } finally {
    await prisma.$disconnect();
  }
  execSync("pnpm --filter @peopleos/api seed", {
    cwd: path.resolve(__dirname, "../../.."),
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: url,
      SEED_ADMIN_EMAIL: E2E_ADMIN.email,
      SEED_ADMIN_PASSWORD: E2E_ADMIN.initialPassword,
      SEED_ORG_NAME: "E2E Org",
    },
  });
}
