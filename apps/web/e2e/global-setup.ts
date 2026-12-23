import { execSync } from "node:child_process";
import path from "node:path";
import { Database } from "@peopleos/database";
import { E2E_ADMIN } from "./support";

/** Wipes the test database and creates the first Super Admin exactly as a real deployment would. */
export default async function globalSetup() {
  const uri = process.env.TEST_MONGODB_URI!;
  const db = await new Database({ uri }).connect();
  try {
    await db.resetForTests();
  } finally {
    await db.disconnect();
  }
  execSync("pnpm --filter @peopleos/api seed", {
    cwd: path.resolve(__dirname, "../../.."),
    stdio: "inherit",
    env: {
      ...process.env,
      MONGODB_URI: uri,
      SEED_ADMIN_EMAIL: E2E_ADMIN.email,
      SEED_ADMIN_PASSWORD: E2E_ADMIN.initialPassword,
      SEED_ORG_NAME: "E2E Org",
    },
  });
}
