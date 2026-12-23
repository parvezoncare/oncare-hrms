/**
 * Bulk-import employees from a CSV file, from the command line.
 *
 *   pnpm --filter @peopleos/api import:employees <file.csv> [--apply] [--as admin@example.com]
 *
 * Without --apply it only checks the file and prints what would happen (nothing is saved).
 * With --apply it saves every valid row; rows with problems are listed and skipped.
 * The import runs as the given user (default: the first active Super Admin), so the same
 * permission, scope and audit rules apply as in the web app.
 * Get the template from the web app (Employees > Import) or `GET /api/v1/employees/import/template`.
 */
import "reflect-metadata";
import { readFileSync } from "node:fs";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../src/app.module";
import { SessionService } from "../src/auth/session.service";
import { DB, type Db } from "../src/infra/infra.module";
import { EmployeeImportService } from "../src/employees/employee-import.service";

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--as");
  const apply = args.includes("--apply");
  const asIdx = args.indexOf("--as");
  if (!file) throw new Error("Usage: import:employees <file.csv> [--apply] [--as email]");
  const csv = readFileSync(file, "utf8");

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error"] });
  try {
    const db = app.get<Db>(DB);
    let email = asIdx >= 0 ? args[asIdx + 1] : undefined;
    if (!email) {
      const role = await db.role.findFirstOrThrow({ where: { key: "SUPER_ADMIN" } });
      const grant = await db.userRoleAssignment.findFirstOrThrow({ where: { roleId: role.id, scopeType: "ORGANIZATION" } });
      email = (await db.user.findByIdOrThrow(grant.userId)).email;
    }
    const auth = { ...(await app.get(SessionService).contextForCli(email)), viaCookie: false };
    const result = await app.get(EmployeeImportService).run(auth, csv, !apply, { ipAddress: null, userAgent: "import-employees-cli", requestId: null });

    for (const r of result.rows) {
      if (r.status === "ERROR") {
        // eslint-disable-next-line no-console
        console.log(`line ${r.line} ${r.name}: ${r.errors.map((e) => `${e.column ? `${e.column}: ` : ""}${e.message}`).join("; ")}`);
      } else if (r.warnings.length) {
        // eslint-disable-next-line no-console
        console.log(`line ${r.line} ${r.name} (${r.status.toLowerCase()}): ${r.warnings.join("; ")}`);
      }
    }
    if (result.unknownColumns.length) {
      // eslint-disable-next-line no-console
      console.log(`Ignored columns: ${result.unknownColumns.join(", ")}`);
    }
    // eslint-disable-next-line no-console
    console.log(
      apply
        ? `As ${email}: ${result.imported} added, ${result.updated} completed, ${result.unchanged} unchanged, ${result.skipped} skipped on purpose, ${result.failed} failed (of ${result.total} rows).`
        : `Check only (nothing saved): ${result.valid} of ${result.total} rows are valid, ${result.skipped} would be skipped, ${result.failed} have problems. Add --apply to save.`,
    );
  } finally {
    await app.close();
  }
}
main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
