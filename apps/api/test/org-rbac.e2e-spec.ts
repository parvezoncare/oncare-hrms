import { bearer, createStructure, createTestContext, createUser, login, loginAdmin, type TestContext, employeeFixture } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
});
afterAll(async () => {
  await ctx.close();
});

const api = (path: string) => `/api/v1${path}`;

/** A user who can manage centres, but only inside one centre. */
let roleSeq = 0;
async function centreAdmin(centreId: string) {
  const role = await ctx.prisma.role.create({ data: { organizationId: ctx.orgId, key: `CENTRE_ADMIN_${++roleSeq}`, name: "Centre Admin" } });
  const perms = await ctx.prisma.permission.findMany({ where: { code: { in: ["centre:read", "centre:manage", "legal_entity:read", "department:read", "department:manage", "designation:read", "designation:manage", "organization:read"] } } });
  await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
  const u = await createUser(ctx, { grants: [{ roleKey: role.key, scopeType: "CENTRE", centreId }] });
  return (await login(ctx, u.email)).token;
}

describe("cross-centre access restrictions", () => {
  it("lists only centres inside the caller's scope", async () => {
    const token = await centreAdmin(s.c1.id);
    const res = await ctx.http().get(api("/centres")).set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.items.map((c: { code: string }) => c.code)).toEqual(["C1"]);
    expect(res.body.total).toBe(1);
  });

  it("answers 404 (not 403) for a centre outside scope, so ids cannot be probed", async () => {
    const token = await centreAdmin(s.c1.id);
    expect((await ctx.http().get(api(`/centres/${s.c1.id}`)).set(bearer(token))).status).toBe(200);
    const other = await ctx.http().get(api(`/centres/${s.c2.id}`)).set(bearer(token));
    expect(other.status).toBe(404);
    const otherEntity = await ctx.http().get(api(`/centres/${s.c3.id}`)).set(bearer(token));
    expect(otherEntity.status).toBe(404);
  });

  it("can edit its own centre but not another centre", async () => {
    const token = await centreAdmin(s.c1.id);
    const body = { name: "Centre One Renamed", city: "Pune", timezone: "Asia/Kolkata" };
    expect((await ctx.http().put(api(`/centres/${s.c1.id}`)).set(bearer(token)).send(body)).status).toBe(200);
    expect((await ctx.http().put(api(`/centres/${s.c2.id}`)).set(bearer(token)).send(body)).status).toBe(404);
    expect((await ctx.prisma.centre.findUniqueOrThrow({ where: { id: s.c2.id } })).name).toBe("Centre Two");
  });

  it("cannot create centres or toggle other centres (needs entity or organization scope)", async () => {
    const token = await centreAdmin(s.c1.id);
    const create = await ctx.http().post(api("/centres")).set(bearer(token)).send({ code: "NEW", name: "New", legalEntityId: s.le.id });
    expect(create.status).toBe(403);
    expect((await ctx.http().patch(api(`/centres/${s.c2.id}/active`)).set(bearer(token)).send({ isActive: false })).status).toBe(404);
  });

  it("legal-entity scope covers every centre of that entity and none of another", async () => {
    const role = await ctx.prisma.role.findUniqueOrThrow({ where: { organizationId_key: { organizationId: ctx.orgId, key: "HR_ADMIN" } } });
    const u = await createUser(ctx, { grants: [{ roleKey: role.key, scopeType: "LEGAL_ENTITY", legalEntityId: s.le.id }] });
    const { token } = await login(ctx, u.email);
    const res = await ctx.http().get(api("/centres")).set(bearer(token));
    expect(res.body.items.map((c: { code: string }) => c.code).sort()).toEqual(["C1", "C2"]);
    expect((await ctx.http().get(api(`/centres/${s.c3.id}`)).set(bearer(token))).status).toBe(404);
    // may add a centre under its own entity, not under another
    expect((await ctx.http().post(api("/centres")).set(bearer(token)).send({ code: "C4", name: "Four", legalEntityId: s.le.id })).status).toBe(201);
    expect((await ctx.http().post(api("/centres")).set(bearer(token)).send({ code: "C5", name: "Five", legalEntityId: s.le2.id })).status).toBe(403);
    // organization-level settings stay out of reach for an entity-scoped admin
    const dept = await ctx.http().post(api("/departments")).set(bearer(token)).send({ code: "ENG", name: "Engineering", centreId: s.c3.id });
    expect(dept.status).toBe(403);
    expect((await ctx.http().put(api("/organization")).set(bearer(token)).send({ name: "Hijacked" })).status).toBe(403);
  });

  it("a centre-scoped user sees the legal entity that hosts their centre, not others", async () => {
    const token = await centreAdmin(s.c1.id);
    const res = await ctx.http().get(api("/legal-entities")).set(bearer(token));
    expect(res.body.items.map((l: { code: string }) => l.code)).toEqual(["LE1"]);
    expect((await ctx.http().get(api(`/legal-entities/${s.le2.id}`)).set(bearer(token))).status).toBe(404);
  });
});

describe("permission gate", () => {
  it("employees cannot reach administration endpoints", async () => {
    const u = await createUser(ctx, { grants: [{ roleKey: "EMPLOYEE" }] });
    const { token } = await login(ctx, u.email);
    for (const path of ["/users", "/roles", "/audit-logs", "/legal-entities", "/centres", "/organization"]) {
      expect((await ctx.http().get(api(path)).set(bearer(token))).status).toBe(403);
    }
  });

  it("users with no role at all get nothing", async () => {
    const u = await createUser(ctx, {});
    const { token } = await login(ctx, u.email);
    expect((await ctx.http().get(api("/centres")).set(bearer(token))).status).toBe(403);
  });

  it("auditor can read the audit log and users but cannot change anything", async () => {
    const u = await createUser(ctx, { grants: [{ roleKey: "AUDITOR" }] });
    const { token } = await login(ctx, u.email);
    expect((await ctx.http().get(api("/audit-logs")).set(bearer(token))).status).toBe(200);
    expect((await ctx.http().get(api("/users")).set(bearer(token))).status).toBe(200);
    expect((await ctx.http().post(api("/centres")).set(bearer(token)).send({ code: "X1", name: "X", legalEntityId: s.le.id })).status).toBe(403);
    expect((await ctx.http().post(api("/users")).set(bearer(token)).send({ email: "a@b.co", displayName: "A" })).status).toBe(403);
  });

  it("an audit-log grant limited to one centre does not open the organization-wide log", async () => {
    const u = await createUser(ctx, { grants: [{ roleKey: "AUDITOR", scopeType: "CENTRE", centreId: s.c1.id }] });
    const { token } = await login(ctx, u.email);
    expect((await ctx.http().get(api("/audit-logs")).set(bearer(token))).status).toBe(403);
    expect((await ctx.http().get(api("/users")).set(bearer(token))).status).toBe(403);
  });
});

describe("organization structure (HR admin)", () => {
  let token: string;
  beforeAll(async () => {
    token = await loginAdmin(ctx);
  });

  it("creates, reads, updates and deactivates a legal entity", async () => {
    const create = await ctx.http().post(api("/legal-entities")).set(bearer(token)).send({ code: "acme", name: "Acme", legalName: "Acme Pvt Ltd", pan: "abcde1234f", postalCode: "560001" });
    expect(create.status).toBe(201);
    expect(create.body).toMatchObject({ code: "ACME", pan: "ABCDE1234F", isActive: true });
    const id = create.body.id as string;

    const upd = await ctx.http().put(api(`/legal-entities/${id}`)).set(bearer(token)).send({ name: "Acme India", legalName: "Acme India Pvt Ltd" });
    expect(upd.body.name).toBe("Acme India");
    expect(upd.body.code).toBe("ACME"); // codes are immutable

    expect((await ctx.http().patch(api(`/legal-entities/${id}/active`)).set(bearer(token)).send({ isActive: false })).body.isActive).toBe(false);
  });

  it("rejects invalid statutory identifiers and duplicate codes", async () => {
    const bad = await ctx.http().post(api("/legal-entities")).set(bearer(token)).send({ code: "bad", name: "Bad", legalName: "Bad Ltd", pan: "123" });
    expect(bad.status).toBe(422);
    expect(bad.body.error.details[0].path).toBe("pan");
    const dup = await ctx.http().post(api("/legal-entities")).set(bearer(token)).send({ code: "le1", name: "Dup", legalName: "Dup Ltd" });
    expect(dup.status).toBe(409);
  });

  it("refuses to deactivate a legal entity that still has active centres", async () => {
    const res = await ctx.http().patch(api(`/legal-entities/${s.le.id}/active`)).set(bearer(token)).send({ isActive: false });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("LEGAL_ENTITY_IN_USE");
  });

  it("creates a centre only under an existing active legal entity", async () => {
    const missing = await ctx.http().post(api("/centres")).set(bearer(token)).send({ code: "ZZ", name: "ZZ", legalEntityId: "0190a5d2-7b1c-7cc0-8f4e-3b2f5a1d9e10" });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe("LEGAL_ENTITY_NOT_FOUND");
  });

  it("refuses to deactivate a centre that employees currently work at", async () => {
    const dept = await ctx.prisma.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "OPS", name: "Operations" } });
    const des = await ctx.prisma.designation.create({ data: { organizationId: ctx.orgId, departmentId: dept.id, code: "ANL", name: "Analyst" } });
    const emp = await ctx.prisma.employee.create({ data: employeeFixture(ctx.orgId, "E001", { workEmail: "ab@test.local" }) });
    await ctx.prisma.employment.create({
      data: { employeeId: emp.id, legalEntityId: s.le.id, centreId: s.c2.id, departmentId: dept.id, designationId: des.id, effectiveFrom: new Date("2025-01-01") },
    });
    const res = await ctx.http().patch(api(`/centres/${s.c2.id}/active`)).set(bearer(token)).send({ isActive: false });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CENTRE_IN_USE");
    const dres = await ctx.http().patch(api(`/departments/${dept.id}/active`)).set(bearer(token)).send({ isActive: false });
    expect(dres.status).toBe(409);
  });

  it("prevents department hierarchy loops", async () => {
    const a = (await ctx.http().post(api("/departments")).set(bearer(token)).send({ code: "DA", name: "A", centreId: s.c1.id })).body;
    const b = (await ctx.http().post(api("/departments")).set(bearer(token)).send({ code: "DB", name: "B", parentId: a.id, centreId: s.c1.id })).body;
    const c = (await ctx.http().post(api("/departments")).set(bearer(token)).send({ code: "DC", name: "C", parentId: b.id, centreId: s.c1.id })).body;
    const loop = await ctx.http().put(api(`/departments/${a.id}`)).set(bearer(token)).send({ name: "A", parentId: c.id });
    expect(loop.status).toBe(400);
    expect(loop.body.error.code).toBe("INVALID_PARENT");
    const self = await ctx.http().put(api(`/departments/${a.id}`)).set(bearer(token)).send({ name: "A", parentId: a.id });
    expect(self.status).toBe(400);
    // a parent cannot be deactivated while it has active children
    expect((await ctx.http().patch(api(`/departments/${a.id}/active`)).set(bearer(token)).send({ isActive: false })).status).toBe(409);
  });

  it("paginates, searches and filters lists", async () => {
    const pg = (await ctx.http().post(api("/departments")).set(bearer(token)).send({ code: "PGD", name: "Paging", centreId: s.c1.id })).body;
    for (let i = 0; i < 4; i++) await ctx.http().post(api("/designations")).set(bearer(token)).send({ code: `LV${i}`, name: `Level ${i}`, level: i, departmentId: pg.id });
    const p1 = await ctx.http().get(api("/designations?pageSize=3&page=1")).set(bearer(token));
    expect(p1.body.items).toHaveLength(3);
    expect(p1.body.total).toBeGreaterThanOrEqual(4);
    const search = await ctx.http().get(api("/designations?search=level 2")).set(bearer(token));
    expect(search.body.items.map((d: { code: string }) => d.code)).toEqual(["LV2"]);
    expect((await ctx.http().get(api("/designations?pageSize=1000")).set(bearer(token))).status).toBe(422);
  });

  it("updates company settings and rejects bad input", async () => {
    const ok = await ctx.http().put(api("/organization")).set(bearer(token)).send({ name: "Test Org Ltd", brandColor: "#112233", fiscalYearStartMonth: 4, timezone: "Asia/Kolkata" });
    expect(ok.status).toBe(200);
    expect((await ctx.http().get(api("/organization")).set(bearer(token))).body.name).toBe("Test Org Ltd");
    expect((await ctx.http().put(api("/organization")).set(bearer(token)).send({ name: "X", brandColor: "red" })).status).toBe(422);
  });

  it("returns real setup counts", async () => {
    const res = await ctx.http().get(api("/organization/setup-summary")).set(bearer(token));
    expect(res.body).toMatchObject({ users: expect.any(Number), centres: expect.any(Number) });
    expect(res.body.centres).toBe(await ctx.prisma.centre.count({ where: { isActive: true, deletedAt: null } }));
  });

  it("rejects malformed ids", async () => {
    expect((await ctx.http().get(api("/centres/not-a-uuid")).set(bearer(token))).status).toBe(422);
  });
});

describe("audit trail", () => {
  it("records who changed what, redacts secrets, and is append-only at the database level", async () => {
    const token = await loginAdmin(ctx);
    const auditDept = await ctx.prisma.department.create({ data: { organizationId: ctx.orgId, centreId: s.c1.id, code: "AUDD", name: "Audit dept" } });
    const create = await ctx.http().post(api("/designations")).set(bearer(token)).send({ code: "AUD", name: "Auditable", level: 3, departmentId: auditDept.id });
    await ctx.http().put(api(`/designations/${create.body.id}`)).set(bearer(token)).send({ name: "Auditable 2", level: 4 });

    const logs = await ctx.http().get(api(`/audit-logs?entityType=Designation&entityId=${create.body.id}`)).set(bearer(token));
    expect(logs.body.items.map((l: { action: string }) => l.action).sort()).toEqual(["designation.create", "designation.update"]);
    const update = logs.body.items.find((l: { action: string }) => l.action === "designation.update");
    expect(update.actorEmail).toBe("root@test.local");
    expect(update.changes.name).toEqual({ from: "Auditable", to: "Auditable 2" });
    expect(update.requestId).toBeTruthy();

    const row = await ctx.prisma.auditLog.findFirstOrThrow({});
    await expect(ctx.prisma.auditLog.update({ where: { id: row.id }, data: { action: "tampered" } })).rejects.toThrow(/append-only/);
    await expect(ctx.prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
  });

  it("never stores passwords or hashes in audit entries", async () => {
    const token = await loginAdmin(ctx);
    await ctx.http().post(api("/users")).set(bearer(token)).send({ email: "audited@test.local", displayName: "Audited" });
    const rows = await ctx.prisma.auditLog.findMany();
    const dump = JSON.stringify(rows);
    expect(dump).not.toMatch(/argon2id/);
    expect(dump).not.toMatch(/temporaryPassword/i);
  });

  it("leaves no audit entry behind when the audited change fails", async () => {
    const token = await loginAdmin(ctx);
    const designations = await ctx.prisma.designation.count();
    const audits = await ctx.prisma.auditLog.count({ where: { action: "designation.create" } });
    // A duplicate code fails the entity write; no audit row for the failed attempt may remain.
    const auditDept = await ctx.prisma.department.findFirstOrThrow({ where: { code: "AUDD" } });
    const dup = await ctx.http().post(api("/designations")).set(bearer(token)).send({ code: "AUD", name: "Dup", departmentId: auditDept.id });
    expect(dup.status).toBe(409);
    expect(await ctx.prisma.designation.count()).toBe(designations);
    expect(await ctx.prisma.auditLog.count({ where: { action: "designation.create" } })).toBe(audits);
  });
});
