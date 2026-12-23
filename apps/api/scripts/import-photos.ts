/**
 * Attaches profile photos to employees from a folder of pictures named after the employee code
 * (ONC020.jpg, ONC054.png ...).
 *
 *   pnpm --filter @peopleos/api import:photos <folder> [--as admin@example.com]
 *
 * Employees without a matching file, and files without a matching employee, are listed. Runs as
 * the given user (default: the first Super Admin), so the usual permission and audit rules apply.
 */
import "reflect-metadata";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../src/app.module";
import { SessionService } from "../src/auth/session.service";
import { DB, type Db } from "../src/infra/infra.module";
import { EmployeesService } from "../src/employees/employees.service";

async function main() {
  const args = process.argv.slice(2);
  const asIdx = args.indexOf("--as");
  const dir = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--as");
  if (!dir) throw new Error("Usage: import:photos <folder> [--as email]");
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
    const employees = app.get(EmployeesService);
    const meta = { ipAddress: null, userAgent: "import-photos-cli", requestId: null };
    let saved = 0;
    const noEmployee: string[] = [];
    const failed: string[] = [];
    for (const file of readdirSync(dir)) {
      const code = path.parse(file).name.toUpperCase();
      const employee = await db.employee.findFirst({ where: { organizationId: auth.organizationId, employeeCode: code, deletedAt: null } });
      if (!employee) {
        noEmployee.push(file);
        continue;
      }
      try {
        await employees.setPhoto(auth, employee.id, readFileSync(path.join(dir, file)), meta);
        saved++;
      } catch (e) {
        failed.push(`${file}: ${e instanceof Error ? e.message : e}`);
      }
    }
    // eslint-disable-next-line no-console
    console.log(`Saved ${saved} photos as ${email}.`);
    // eslint-disable-next-line no-console
    if (noEmployee.length) console.log(`No employee for: ${noEmployee.join(", ")}`);
    // eslint-disable-next-line no-console
    if (failed.length) console.log(`Could not save: ${failed.join("; ")}`);
  } finally {
    await app.close();
  }
}
main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});