import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;
const ids: Record<string, string> = {};

async function hire(code: string, centre: "c1" | "c2", managerCode?: string, status = "ACTIVE") {
  const centreRow = centre === "c1" ? s.c1 : s.c2;
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: centreRow.id } });
  const post = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, code, { status }) });
  await ctx.db.employment.create({
    data: {
      employeeId: e.id,
      legalEntityId: centreRow.legalEntityId,
      centreId: centreRow.id,
      departmentId: dept.id,
      designationId: post.id,
      reportingManagerId: managerCode ? ids[managerCode] : null,
      effectiveFrom: new Date("2025-01-01"),
    },
  });
  ids[code] = e.id;
}

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  for (const [key, centre] of [["c1", s.c1], ["c2", s.c2]] as const) {
    const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: centre.id, code: "NUR", name: `Nursing ${key}` } });
    await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: centre.id, code: "SN", name: `Nurse ${key}` } });
  }
  await hire("BOSS", "c1");
  await hire("MID", "c1", "BOSS");
  await hire("LOW", "c1", "MID");
  await hire("OTHER", "c2");
  await hire("GONE", "c1", "BOSS", "ARCHIVED");
});
afterAll(async () => {
  await ctx.close();
});

describe("org chart", () => {
  it("lists current people with their manager, post, department and centre", async () => {
    const res = await ctx.http().get(api("/employees/org-chart")).set(bearer(admin));
    expect(res.status).toBe(200);
    const byCode = Object.fromEntries(res.body.items.map((i: { employeeCode: string }) => [i.employeeCode, i]));
    expect(Object.keys(byCode).sort()).toEqual(["BOSS", "LOW", "MID", "OTHER"]);
    expect(byCode.MID.managerId).toBe(ids.BOSS);
    expect(byCode.LOW.managerId).toBe(ids.MID);
    expect(byCode.BOSS.managerId).toBeNull();
    expect(byCode.LOW).toMatchObject({ designation: "Nurse c1", department: "Nursing c1", centre: "Centre One" });
    expect(res.body.truncated).toBe(false);
  });

  it("can be limited to one centre", async () => {
    const res = await ctx.http().get(api(`/employees/org-chart?centreId=${s.c2.id}`)).set(bearer(admin));
    expect(res.body.items.map((i: { employeeCode: string }) => i.employeeCode)).toEqual(["OTHER"]);
  });

  it("shows a centre-scoped manager only their own centre", async () => {
    const u = await createUser(ctx, { grants: [{ roleKey: "CENTRE_MANAGER", scopeType: "CENTRE", centreId: s.c2.id }] });
    const { token } = await login(ctx, u.email);
    const res = await ctx.http().get(api("/employees/org-chart")).set(bearer(token));
    expect(res.body.items.map((i: { employeeCode: string }) => i.employeeCode)).toEqual(["OTHER"]);
  });

  it("requires sign-in and the employee:read permission", async () => {
    expect((await ctx.http().get(api("/employees/org-chart"))).status).toBe(401);
    const u = await createUser(ctx, { grants: [{ roleKey: "RECRUITER", scopeType: "ORGANIZATION" }] });
    const { token } = await login(ctx, u.email);
    expect((await ctx.http().get(api("/employees/org-chart")).set(bearer(token))).status).toBe(403);
  });
});
