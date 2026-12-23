import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { createPrismaClient, type PrismaClient } from "@peopleos/database";
import { SYSTEM_ROLES, type RoleKey, type ScopeType } from "@peopleos/shared-types";
import { scopeKey } from "@peopleos/business-rules";
import { PRISMA } from "../src/infra/infra.module";
import { hashPassword } from "../src/crypto/password";
import { bootstrapOrganization } from "../src/seed/bootstrap-org";

export const ADMIN_EMAIL = "root@test.local";
export const PASSWORD = "Test-Passw0rd!x";
export const ORIGIN = "http://localhost:3000";

export interface TestContext {
  app: INestApplication;
  prisma: PrismaClient;
  orgId: string;
  /** Emails the application tried to send (captured; nothing leaves the machine). */
  outbox: { to: string; subject: string; text: string; html: string }[];
  http: () => ReturnType<typeof request>;
  close: () => Promise<void>;
}

/** Boots the real application module with the production HTTP pipeline against the test database. */
export async function createTestContext(): Promise<TestContext> {
  // Imported lazily so setup-env has already pointed DATABASE_URL at the test database.
  const { AppModule } = await import("../src/app.module");
  const { configureApp } = await import("../src/bootstrap-app");

  const prisma = createPrismaClient({ connectionString: process.env.DATABASE_URL! });
  await resetDatabase(prisma);
  const boot = await bootstrapOrganization(prisma, {
    organizationName: "Test Org",
    adminEmail: ADMIN_EMAIL,
    adminPassword: PASSWORD,
  });
  // The seeded admin must change the password at first login; tests want a ready-to-use admin.
  await prisma.user.update({ where: { email: ADMIN_EMAIL }, data: { mustChangePassword: false } });

  const { EmailService } = await import("../src/email/email.service");
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ bufferLogs: true });
  configureApp(app);
  await app.init();

  return {
    app,
    prisma,
    orgId: boot.organizationId,
    outbox: app.get(EmailService).outbox,
    http: () => request(app.getHttpServer()),
    close: async () => {
      await app.close();
      await prisma.$disconnect();
    },
  };
}

export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const list = tables.map((t) => `"${t.tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

export interface GrantSpec {
  roleKey: RoleKey | string;
  scopeType?: ScopeType;
  centreId?: string | null;
  legalEntityId?: string | null;
}

let counter = 0;
export const uniqueEmail = (prefix: string) => `${prefix}${++counter}@test.local`;

export async function createUser(
  ctx: TestContext,
  opts: { email?: string; password?: string; grants?: GrantSpec[]; mustChangePassword?: boolean; displayName?: string; employeeId?: string },
) {
  const email = opts.email ?? uniqueEmail("user");
  const user = await ctx.prisma.user.create({
    data: {
      organizationId: ctx.orgId,
      email,
      displayName: opts.displayName ?? email.split("@")[0]!,
      passwordHash: await hashPassword(opts.password ?? PASSWORD),
      mustChangePassword: opts.mustChangePassword ?? false,
      employeeId: opts.employeeId,
    },
  });
  for (const g of opts.grants ?? []) {
    const role = await ctx.prisma.role.findUniqueOrThrow({ where: { organizationId_key: { organizationId: ctx.orgId, key: g.roleKey } } });
    const scopeType = g.scopeType ?? SYSTEM_ROLES.find((r) => r.key === g.roleKey)?.defaultScope ?? "ORGANIZATION";
    const shape = { scopeType, centreId: g.centreId ?? null, legalEntityId: g.legalEntityId ?? null };
    await ctx.prisma.userRoleAssignment.create({
      data: { userId: user.id, roleId: role.id, scopeType, scopeKey: scopeKey(shape), centreId: shape.centreId, legalEntityId: shape.legalEntityId },
    });
  }
  return { id: user.id, email, password: opts.password ?? PASSWORD };
}

/** Mobile-style login: returns bearer tokens in the body (no cookies to manage). */
export async function login(ctx: TestContext, email: string, password = PASSWORD) {
  const res = await ctx.http().post("/api/v1/auth/login").send({ email, password, clientType: "MOBILE" });
  if (res.status !== 200 || res.body.status !== "AUTHENTICATED") {
    throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { token: res.body.accessToken as string, refreshToken: res.body.refreshToken as string };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function loginAdmin(ctx: TestContext) {
  return (await login(ctx, ADMIN_EMAIL)).token;
}

/** Creates organization structure directly in the database for a test. */
export async function createStructure(ctx: TestContext) {
  const le = await ctx.prisma.legalEntity.create({ data: { organizationId: ctx.orgId, code: "LE1", name: "Entity One", legalName: "Entity One Pvt Ltd" } });
  const le2 = await ctx.prisma.legalEntity.create({ data: { organizationId: ctx.orgId, code: "LE2", name: "Entity Two", legalName: "Entity Two Pvt Ltd" } });
  const c1 = await ctx.prisma.centre.create({ data: { organizationId: ctx.orgId, legalEntityId: le.id, code: "C1", name: "Centre One" } });
  const c2 = await ctx.prisma.centre.create({ data: { organizationId: ctx.orgId, legalEntityId: le.id, code: "C2", name: "Centre Two" } });
  const c3 = await ctx.prisma.centre.create({ data: { organizationId: ctx.orgId, legalEntityId: le2.id, code: "C3", name: "Centre Three" } });
  return { le, le2, c1, c2, c3 };
}

/** Minimum valid Employee row for tests that need an employee but are not about employees. */
export function employeeFixture(organizationId: string, employeeCode: string, over: Record<string, unknown> = {}) {
  return {
    organizationId,
    employeeCode,
    firstName: employeeCode,
    lastName: "Test",
    gender: "FEMALE" as const,
    dateOfBirth: new Date("1995-01-01T00:00:00Z"),
    mobile: "9876543210",
    dateOfJoining: new Date("2024-01-01T00:00:00Z"),
    workEmail: `${employeeCode.toLowerCase()}@test.local`,
    ...over,
  };
}