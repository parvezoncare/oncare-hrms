import { createStructure, createTestContext, type TestContext, employeeFixture } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
// One department and one post per centre, so employment rows can be consistent.
const dept: Record<string, string> = {};
const post: Record<string, string> = {};

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  for (const [key, centre] of [["c1", s.c1], ["c2", s.c2], ["c3", s.c3]] as const) {
    const d = await ctx.prisma.department.create({ data: { organizationId: ctx.orgId, centreId: centre.id, code: "D", name: `Dept ${key}` } });
    dept[key] = d.id;
    post[key] = (await ctx.prisma.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, code: "G", name: `Post ${key}` } })).id;
  }
});
afterAll(async () => {
  await ctx.close();
});

const newEmployee = (code: string) =>
  ctx.prisma.employee.create({ data: employeeFixture(ctx.orgId, code) });

const employment = (employeeId: string, over: Record<string, unknown> = {}) => ({
  employeeId,
  legalEntityId: s.le.id,
  centreId: s.c1.id,
  departmentId: dept.c1!,
  designationId: post.c1!,
  effectiveFrom: new Date("2025-01-01"),
  ...over,
});
const at = (key: "c1" | "c2" | "c3") => ({ centreId: { c1: s.c1.id, c2: s.c2.id, c3: s.c3.id }[key], departmentId: dept[key]!, designationId: post[key]! });

describe("employment history integrity", () => {
  it("allows only one current employment row per employee, but any number of closed ones", async () => {
    const e = await newEmployee("E100");
    await ctx.prisma.employment.create({ data: employment(e.id, { effectiveTo: new Date("2025-06-30") }) });
    await ctx.prisma.employment.create({ data: employment(e.id, { effectiveFrom: new Date("2025-07-01"), ...at("c2") }) });
    await expect(ctx.prisma.employment.create({ data: employment(e.id, { effectiveFrom: new Date("2025-08-01") }) })).rejects.toThrow();
  });

  it("supports a centre transfer by closing the current row and opening a new one atomically", async () => {
    const e = await newEmployee("E101");
    const current = await ctx.prisma.employment.create({ data: employment(e.id) });
    await ctx.prisma.$transaction([
      ctx.prisma.employment.update({ where: { id: current.id }, data: { effectiveTo: new Date("2025-12-31") } }),
      ctx.prisma.employment.create({ data: employment(e.id, { ...at("c2"), effectiveFrom: new Date("2026-01-01"), changeReason: "TRANSFER" }) }),
    ]);
    const rows = await ctx.prisma.employment.findMany({ where: { employeeId: e.id }, orderBy: { effectiveFrom: "asc" } });
    expect(rows.map((r) => r.centreId)).toEqual([s.c1.id, s.c2.id]);
    expect(rows.filter((r) => r.effectiveTo === null)).toHaveLength(1);
  });

  it("rejects periods that end before they start", async () => {
    const e = await newEmployee("E102");
    await expect(ctx.prisma.employment.create({ data: employment(e.id, { effectiveTo: new Date("2024-12-31") }) })).rejects.toThrow();
  });

  it("rejects an employee being their own manager", async () => {
    const e = await newEmployee("E103");
    await expect(ctx.prisma.employment.create({ data: employment(e.id, { reportingManagerId: e.id }) })).rejects.toThrow();
  });

  it("enforces unique employee codes and work emails within the organization", async () => {
    await newEmployee("E104");
    await expect(newEmployee("E104")).rejects.toThrow();
  });
});

describe("organization structure integrity", () => {
  it("rejects an employment whose department belongs to a different centre", async () => {
    const e = await newEmployee("E110");
    // centre c2 with the department of c1
    await expect(ctx.prisma.employment.create({ data: employment(e.id, { centreId: s.c2.id }) })).rejects.toThrow();
  });

  it("rejects an employment whose post belongs to a different department", async () => {
    const e = await newEmployee("E111");
    await expect(ctx.prisma.employment.create({ data: employment(e.id, { designationId: post.c2 }) })).rejects.toThrow();
  });

  it("allows the same department code in different centres but not twice in one centre", async () => {
    // beforeAll already created code "D" in all three centres
    await expect(ctx.prisma.department.create({ data: { organizationId: ctx.orgId, centreId: s.c1.id, code: "D", name: "Again" } })).rejects.toThrow();
    const other = await ctx.prisma.department.create({ data: { organizationId: ctx.orgId, centreId: s.c1.id, code: "D2", name: "Second" } });
    // same post code in two departments is fine
    await ctx.prisma.designation.create({ data: { organizationId: ctx.orgId, departmentId: other.id, code: "G", name: "Same code elsewhere" } });
    await expect(ctx.prisma.designation.create({ data: { organizationId: ctx.orgId, departmentId: other.id, code: "G", name: "Dup" } })).rejects.toThrow();
  });

  it("rejects a parent department from another centre", async () => {
    await expect(
      ctx.prisma.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, parentId: dept.c1, code: "KID", name: "Kid" } }),
    ).rejects.toThrow();
  });
});

describe("role assignment integrity", () => {
  it("rejects scope identifiers that contradict the scope type", async () => {
    const role = await ctx.prisma.role.findFirstOrThrow({ where: { key: "EMPLOYEE" } });
    const user = await ctx.prisma.user.findFirstOrThrow({});
    await expect(
      ctx.prisma.userRoleAssignment.create({ data: { userId: user.id, roleId: role.id, scopeType: "CENTRE", scopeKey: "CENTRE:x" } }),
    ).rejects.toThrow();
    await expect(
      ctx.prisma.userRoleAssignment.create({ data: { userId: user.id, roleId: role.id, scopeType: "ORGANIZATION", scopeKey: "ORGANIZATION", centreId: s.c1.id } }),
    ).rejects.toThrow();
  });

  it("makes the same (user, role, scope) unique, including for scopes without identifiers", async () => {
    const role = await ctx.prisma.role.findFirstOrThrow({ where: { key: "EMPLOYEE" } });
    const user = await ctx.prisma.user.findFirstOrThrow({});
    await ctx.prisma.userRoleAssignment.create({ data: { userId: user.id, roleId: role.id, scopeType: "SELF", scopeKey: "SELF" } });
    await expect(ctx.prisma.userRoleAssignment.create({ data: { userId: user.id, roleId: role.id, scopeType: "SELF", scopeKey: "SELF" } })).rejects.toThrow();
  });
});

describe("referential integrity", () => {
  it("does not allow deleting a centre that has employment history", async () => {
    const e = await newEmployee("E105");
    await ctx.prisma.employment.create({ data: employment(e.id, { ...at("c3"), legalEntityId: s.le2.id }) });
    await expect(ctx.prisma.centre.delete({ where: { id: s.c3.id } })).rejects.toThrow();
  });
});
