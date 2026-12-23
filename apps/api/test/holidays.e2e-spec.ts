import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  for (const [key, centre] of [["c1", s.c1], ["c2", s.c2]] as const) {
    const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: centre.id, code: "NUR", name: `Nursing ${key}` } });
    await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: centre.id, code: "SN", name: `Nurse ${key}` } });
  }
});
afterAll(async () => {
  await ctx.close();
});

const post = (token: string, body: Record<string, unknown>) => ctx.http().post(api("/holidays")).set(bearer(token)).send(body);

async function employeeAt(centre: "c1" | "c2") {
  const row = centre === "c1" ? s.c1 : s.c2;
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: row.id } });
  const post = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `H${Math.random().toString(36).slice(2, 8)}`, { dateOfJoining: new Date("2024-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: row.legalEntityId, centreId: row.id, departmentId: dept.id, designationId: post.id, effectiveFrom: new Date("2024-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants: [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
  return { id: e.id, token: (await login(ctx, u.email)).token };
}

describe("holiday calendar", () => {
  it("lets an administrator add, change and remove holidays, with an audit trail", async () => {
    const created = await post(admin, { date: "2025-01-26", name: "Republic Day" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ date: "2025-01-26", name: "Republic Day", type: "PUBLIC", centreIds: [] });
    const updated = await ctx.http().put(api(`/holidays/${created.body.id}`)).set(bearer(admin)).send({ date: "2025-01-26", name: "Republic Day (national)", type: "PUBLIC", centreIds: [] });
    expect(updated.body.name).toBe("Republic Day (national)");
    expect((await ctx.http().delete(api(`/holidays/${created.body.id}`)).set(bearer(admin))).status).toBe(204);
    expect((await ctx.http().delete(api(`/holidays/${created.body.id}`)).set(bearer(admin))).status).toBe(404);
    const actions = (await ctx.db.auditLog.findMany({ where: { entityId: created.body.id } })).map((l) => l.action).sort();
    expect(actions).toEqual(["holiday.create", "holiday.delete", "holiday.update"]);
  });

  it("rejects duplicates, unknown centres and bad dates", async () => {
    expect((await post(admin, { date: "2025-08-15", name: "Independence Day" })).status).toBe(201);
    expect((await post(admin, { date: "2025-08-15", name: "Independence Day" })).status).toBe(409);
    expect((await post(admin, { date: "2025-08-16", name: "Local", centreIds: ["00000000-0000-7000-8000-000000000000"] })).body.error.code).toBe("CENTRE_NOT_FOUND");
    expect((await post(admin, { date: "2025-13-45", name: "Nope" })).status).toBe(422);
    expect((await post(admin, { date: "2025-08-16", name: "" })).status).toBe(422);
  });

  it("lists by year and by centre; everyone can read, only administrators can change", async () => {
    await post(admin, { date: "2026-03-04", name: "Holi" });
    await post(admin, { date: "2026-04-14", name: "Bengaluru local festival", centreIds: [s.c1.id] });
    const all = await ctx.http().get(api("/holidays?year=2026")).set(bearer(admin));
    expect(all.body.items.map((h: { name: string }) => h.name)).toEqual(["Holi", "Bengaluru local festival"]);
    const forC2 = await ctx.http().get(api(`/holidays?year=2026&centreId=${s.c2.id}`)).set(bearer(admin));
    expect(forC2.body.items.map((h: { name: string }) => h.name)).toEqual(["Holi"]);

    const worker = await employeeAt("c2");
    expect((await ctx.http().get(api("/holidays?year=2026")).set(bearer(worker.token))).status).toBe(200);
    expect((await post(worker.token, { date: "2026-05-01", name: "Mine" })).status).toBe(403);
    const centreManager = await createUser(ctx, { grants: [{ roleKey: "CENTRE_MANAGER", scopeType: "CENTRE", centreId: s.c1.id }] });
    expect((await post((await login(ctx, centreManager.email)).token, { date: "2026-05-02", name: "Mine" })).status).toBe(403);
    expect((await ctx.http().get(api("/holidays"))).status).toBe(401);
  });

  it("shows up in attendance as a holiday for the centres it covers, and counts in the month summary", async () => {
    await post(admin, { date: "2025-01-14", name: "Makar Sankranti" });
    await post(admin, { date: "2025-01-15", name: "Pongal", centreIds: [s.c1.id] });
    const c1 = await employeeAt("c1");
    const c2 = await employeeAt("c2");
    const month = await ctx.http().get(api("/attendance/me?month=2025-01")).set(bearer(c1.token));
    const day = (r: { body: { days: { date: string }[] } }, d: string) => r.body.days.find((x) => x.date === d);
    expect(day(month, "2025-01-14")).toMatchObject({ status: "HOLIDAY", label: "Makar Sankranti", recorded: false });
    expect(day(month, "2025-01-15")).toMatchObject({ status: "HOLIDAY", label: "Pongal" });
    expect(month.body.summary).toMatchObject({ holiday: 2, weeklyOff: 4, absent: 25 });
    const other = await ctx.http().get(api("/attendance/me?month=2025-01")).set(bearer(c2.token));
    expect(day(other, "2025-01-15")).toMatchObject({ status: "ABSENT" });
    expect(other.body.summary.holiday).toBe(1);

    const roster = await ctx.http().get(api(`/attendance/team?date=2025-01-15&centreId=${s.c1.id}`)).set(bearer(admin));
    expect(roster.body.items.every((i: { status: string }) => i.status === "HOLIDAY")).toBe(true);
    expect(roster.body.summary.holiday).toBe(roster.body.total);
  });
});
