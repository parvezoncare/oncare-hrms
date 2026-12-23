import { bearer, createStructure, createTestContext, createUser, login, loginAdmin, type TestContext, employeeFixture } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
});
afterAll(async () => {
  await ctx.close();
});

const dept = (token: string, centreId: string, code: string, name = code, extra: object = {}) =>
  ctx.http().post(api("/departments")).set(bearer(token)).send({ centreId, code, name, ...extra });
const post = (token: string, departmentId: string, code: string, name = code, level = 0) =>
  ctx.http().post(api("/designations")).set(bearer(token)).send({ departmentId, code, name, level });

/** Manager who may manage departments and posts, but only inside one centre. */
let seq = 0;
async function centreHr(centreId: string) {
  const role = await ctx.prisma.role.create({ data: { organizationId: ctx.orgId, key: `CENTRE_HR_${++seq}`, name: "Centre HR" } });
  const perms = await ctx.prisma.permission.findMany({
    where: { code: { in: ["centre:read", "department:read", "department:manage", "designation:read", "designation:manage"] } },
  });
  await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })) });
  const u = await createUser(ctx, { grants: [{ roleKey: role.key, scopeType: "CENTRE", centreId }] });
  return (await login(ctx, u.email)).token;
}

describe("departments belong to a centre", () => {
  it("allows the same department code in different centres but not twice in one", async () => {
    expect((await dept(admin, s.c1.id, "HR", "Human Resources")).status).toBe(201);
    expect((await dept(admin, s.c2.id, "HR", "Human Resources")).status).toBe(201);
    const dup = await dept(admin, s.c1.id, "hr", "Again");
    expect(dup.status).toBe(409);
  });

  it("requires an existing, active centre", async () => {
    const missing = await dept(admin, "0190a5d2-7b1c-7cc0-8f4e-3b2f5a1d9e10", "XX");
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe("CENTRE_NOT_FOUND");
    await ctx.prisma.centre.update({ where: { id: s.c3.id }, data: { isActive: false } });
    const inactive = await dept(admin, s.c3.id, "XX");
    expect(inactive.body.error.code).toBe("CENTRE_INACTIVE");
    await ctx.prisma.centre.update({ where: { id: s.c3.id }, data: { isActive: true } });
  });

  it("filters the list by centre and includes the centre in each row", async () => {
    const res = await ctx.http().get(api(`/departments?centreId=${s.c2.id}`)).set(bearer(admin));
    expect(res.body.items.map((d: { code: string; centre: { code: string } }) => `${d.centre.code}:${d.code}`)).toEqual(["C2:HR"]);
  });

  it("keeps the centre fixed after creation", async () => {
    const d = (await dept(admin, s.c1.id, "FIN", "Finance")).body;
    const res = await ctx.http().put(api(`/departments/${d.id}`)).set(bearer(admin)).send({ name: "Finance & Accounts", centreId: s.c2.id });
    expect(res.status).toBe(200);
    expect(res.body.centreId).toBe(s.c1.id);
  });

  it("only accepts a parent from the same centre", async () => {
    const parentOther = (await dept(admin, s.c2.id, "OPS", "Operations")).body;
    const res = await dept(admin, s.c1.id, "OPS-SUB", "Sub", { parentId: parentOther.id });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("PARENT_OTHER_CENTRE");
  });
});

describe("posts belong to a department", () => {
  it("allows the same post code in different departments", async () => {
    const a = (await dept(admin, s.c1.id, "NUR", "Nursing")).body;
    const b = (await dept(admin, s.c1.id, "PHA", "Pharmacy")).body;
    expect((await post(admin, a.id, "MGR", "Nursing Manager", 5)).status).toBe(201);
    expect((await post(admin, b.id, "MGR", "Pharmacy Manager", 5)).status).toBe(201);
    expect((await post(admin, a.id, "MGR", "Dup")).status).toBe(409);
  });

  it("rejects posts for a missing or inactive department", async () => {
    const missing = await post(admin, "0190a5d2-7b1c-7cc0-8f4e-3b2f5a1d9e10", "ZZ");
    expect(missing.body.error.code).toBe("DEPARTMENT_NOT_FOUND");
    const d = (await dept(admin, s.c1.id, "OLD", "Old")).body;
    await ctx.http().patch(api(`/departments/${d.id}/active`)).set(bearer(admin)).send({ isActive: false });
    expect((await post(admin, d.id, "ZZ")).body.error.code).toBe("DEPARTMENT_INACTIVE");
  });

  it("lists posts with their department and centre, filterable by either", async () => {
    const res = await ctx.http().get(api(`/designations?centreId=${s.c1.id}`)).set(bearer(admin));
    expect(res.body.items.length).toBeGreaterThanOrEqual(2);
    expect(res.body.items[0].department.centre.code).toBe("C1");
    const nur = (await ctx.prisma.department.findFirstOrThrow({ where: { code: "NUR", centreId: s.c1.id } })).id;
    const only = await ctx.http().get(api(`/designations?departmentId=${nur}`)).set(bearer(admin));
    expect(only.body.items.map((d: { name: string }) => d.name)).toEqual(["Nursing Manager"]);
  });

  it("cannot move a post to another department", async () => {
    const d = (await dept(admin, s.c1.id, "LAB", "Lab")).body;
    const other = (await dept(admin, s.c1.id, "RAD", "Radiology")).body;
    const p = (await post(admin, d.id, "TECH", "Technician")).body;
    const res = await ctx.http().put(api(`/designations/${p.id}`)).set(bearer(admin)).send({ name: "Lab Technician", level: 1, departmentId: other.id });
    expect(res.body.departmentId).toBe(d.id);
  });
});

describe("centre-scoped administration of departments and posts", () => {
  it("a centre HR user sees and manages only their own centre's departments", async () => {
    const mine = (await dept(admin, s.c1.id, "MINE", "Mine")).body;
    const theirs = (await dept(admin, s.c2.id, "THEIRS", "Theirs")).body;
    const token = await centreHr(s.c1.id);

    const list = await ctx.http().get(api("/departments?pageSize=100")).set(bearer(token));
    const centres = new Set(list.body.items.map((d: { centre: { code: string } }) => d.centre.code));
    expect([...centres]).toEqual(["C1"]);

    expect((await ctx.http().get(api(`/departments/${mine.id}`)).set(bearer(token))).status).toBe(200);
    expect((await ctx.http().get(api(`/departments/${theirs.id}`)).set(bearer(token))).status).toBe(404);
    expect((await ctx.http().put(api(`/departments/${theirs.id}`)).set(bearer(token)).send({ name: "Hacked" })).status).toBe(404);
    expect((await ctx.http().patch(api(`/departments/${theirs.id}/active`)).set(bearer(token)).send({ isActive: false })).status).toBe(404);
    expect((await ctx.prisma.department.findUniqueOrThrow({ where: { id: theirs.id } })).name).toBe("Theirs");

    // create inside own centre works, in another centre is forbidden
    expect((await dept(token, s.c1.id, "OWN", "Own")).status).toBe(201);
    expect((await dept(token, s.c2.id, "NOPE", "Nope")).status).toBe(403);
  });

  it("posts follow the same isolation", async () => {
    const theirs = (await dept(admin, s.c2.id, "PX", "Px")).body;
    const theirPost = (await post(admin, theirs.id, "P1", "Their post")).body;
    const token = await centreHr(s.c1.id);
    const mine = (await ctx.prisma.department.findFirstOrThrow({ where: { code: "OWN", centreId: s.c1.id } })).id;

    expect((await post(token, mine, "MYPOST", "My post")).status).toBe(201);
    expect((await post(token, theirs.id, "BAD", "Bad")).status).toBe(403);
    expect((await ctx.http().get(api(`/designations/${theirPost.id}`)).set(bearer(token))).status).toBe(404);
    expect((await ctx.http().put(api(`/designations/${theirPost.id}`)).set(bearer(token)).send({ name: "x", level: 0 })).status).toBe(404);
    const list = await ctx.http().get(api("/designations?pageSize=100")).set(bearer(token));
    expect(list.body.items.every((d: { department: { centre: { code: string } } }) => d.department.centre.code === "C1")).toBe(true);
  });

  it("a legal-entity scoped user covers all of that entity's centres and none of another", async () => {
    const role = await ctx.prisma.role.findUniqueOrThrow({ where: { organizationId_key: { organizationId: ctx.orgId, key: "HR_ADMIN" } } });
    const u = await createUser(ctx, { grants: [{ roleKey: role.key, scopeType: "LEGAL_ENTITY", legalEntityId: s.le.id }] });
    const { token } = await login(ctx, u.email);
    expect((await dept(token, s.c2.id, "LEOK", "Ok")).status).toBe(201);
    expect((await dept(token, s.c3.id, "LENO", "No")).status).toBe(403);
  });
});

describe("deactivation rules", () => {
  it("a department cannot be deactivated while employees are in it, and a centre keeps its departments' history", async () => {
    const d = (await dept(admin, s.c1.id, "BUSY", "Busy")).body;
    const p = (await post(admin, d.id, "WRK", "Worker")).body;
    const emp = await ctx.prisma.employee.create({ data: employeeFixture(ctx.orgId, "E900", { workEmail: "e900@test.local" }) });
    await ctx.prisma.employment.create({
      data: { employeeId: emp.id, legalEntityId: s.le.id, centreId: s.c1.id, departmentId: d.id, designationId: p.id, effectiveFrom: new Date("2025-01-01") },
    });
    expect((await ctx.http().patch(api(`/departments/${d.id}/active`)).set(bearer(admin)).send({ isActive: false })).body.error.code).toBe("DEPARTMENT_IN_USE");
    expect((await ctx.http().patch(api(`/designations/${p.id}/active`)).set(bearer(admin)).send({ isActive: false })).body.error.code).toBe("DESIGNATION_IN_USE");
  });

  it("a post cannot be reactivated while its department is inactive", async () => {
    const d = (await dept(admin, s.c1.id, "SLEEP", "Sleep")).body;
    const p = (await post(admin, d.id, "ZZZ", "Zzz")).body;
    await ctx.http().patch(api(`/designations/${p.id}/active`)).set(bearer(admin)).send({ isActive: false });
    await ctx.http().patch(api(`/departments/${d.id}/active`)).set(bearer(admin)).send({ isActive: false });
    const res = await ctx.http().patch(api(`/designations/${p.id}/active`)).set(bearer(admin)).send({ isActive: true });
    expect(res.body.error.code).toBe("DEPARTMENT_INACTIVE");
  });
});

describe("copy departments between centres", () => {
  let source: string;
  beforeAll(async () => {
    const src = await ctx.prisma.centre.create({ data: { organizationId: ctx.orgId, legalEntityId: s.le.id, code: "SRC", name: "Source hospital" } });
    source = src.id;
    const onc = (await dept(admin, source, "ONC", "Oncology")).body;
    const chemo = (await dept(admin, source, "CHEMO", "Chemotherapy", { parentId: onc.id })).body;
    await dept(admin, source, "PHARM", "Pharmacy");
    await post(admin, onc.id, "CONS", "Consultant", 5);
    await post(admin, chemo.id, "NURSE", "Chemo Nurse", 1);
  });

  it("copies departments, hierarchy and posts, and is safe to repeat", async () => {
    const target = await ctx.prisma.centre.create({ data: { organizationId: ctx.orgId, legalEntityId: s.le.id, code: "TGT", name: "Target hospital" } });
    const first = await ctx.http().post(api(`/centres/${target.id}/copy-departments`)).set(bearer(admin)).send({ sourceCentreId: source });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ departmentsCreated: 3, designationsCreated: 2, skipped: 0 });

    const copied = await ctx.prisma.department.findMany({ where: { centreId: target.id }, include: { parent: true, designations: true } });
    const chemo = copied.find((d) => d.code === "CHEMO")!;
    expect(chemo.parent?.code).toBe("ONC");
    expect(chemo.parent?.centreId).toBe(target.id);
    expect(chemo.designations.map((d) => d.name)).toEqual(["Chemo Nurse"]);

    const second = await ctx.http().post(api(`/centres/${target.id}/copy-departments`)).set(bearer(admin)).send({ sourceCentreId: source });
    expect(second.body).toEqual({ departmentsCreated: 0, designationsCreated: 0, skipped: 3 });
    expect(await ctx.prisma.auditLog.count({ where: { action: "department.copy", entityId: target.id } })).toBe(2);
  });

  it("can copy departments only, without posts, and keeps existing departments untouched", async () => {
    const target = await ctx.prisma.centre.create({ data: { organizationId: ctx.orgId, legalEntityId: s.le.id, code: "TG2", name: "Target two" } });
    await dept(admin, target.id, "PHARM", "Pharmacy (local name)");
    const res = await ctx.http().post(api(`/centres/${target.id}/copy-departments`)).set(bearer(admin)).send({ sourceCentreId: source, includeDesignations: false });
    expect(res.body).toEqual({ departmentsCreated: 2, designationsCreated: 0, skipped: 1 });
    expect((await ctx.prisma.department.findFirstOrThrow({ where: { centreId: target.id, code: "PHARM" } })).name).toBe("Pharmacy (local name)");
    expect(await ctx.prisma.designation.count({ where: { department: { centreId: target.id } } })).toBe(0);
  });

  it("is limited by scope: needs manage rights on the target and read rights on the source", async () => {
    const target = await ctx.prisma.centre.create({ data: { organizationId: ctx.orgId, legalEntityId: s.le.id, code: "TG3", name: "Target three" } });
    const token = await centreHr(target.id);
    // cannot read the source centre, so it is invisible
    const noRead = await ctx.http().post(api(`/centres/${target.id}/copy-departments`)).set(bearer(token)).send({ sourceCentreId: source });
    expect(noRead.status).toBe(404);
    // cannot write into a centre it does not manage
    const other = await ctx.http().post(api(`/centres/${source}/copy-departments`)).set(bearer(token)).send({ sourceCentreId: target.id });
    expect(other.status).toBe(403);
    // copying a centre onto itself is rejected
    expect((await ctx.http().post(api(`/centres/${target.id}/copy-departments`)).set(bearer(admin)).send({ sourceCentreId: target.id })).status).toBe(400);
  });
});
