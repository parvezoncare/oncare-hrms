import { weekdayOf } from "@peopleos/business-rules";
import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;

interface Person {
  employeeId: string;
  token: string;
}
let seq = 0;
async function person(centre: "c1" | "c2", grants?: { roleKey: string; scopeType: "ORGANIZATION" | "CENTRE" | "TEAM" | "SELF"; centreId?: string }[]): Promise<Person> {
  const row = centre === "c1" ? s.c1 : s.c2;
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: row.id } });
  const post = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `S${++seq}`, { dateOfJoining: new Date("2020-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: row.legalEntityId, centreId: row.id, departmentId: dept.id, designationId: post.id, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants: grants ?? [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
  return { employeeId: e.id, token: (await login(ctx, u.email)).token };
}

const get = (t: string, p: string) => ctx.http().get(api(p)).set(bearer(t));
const post = (t: string, p: string, b: Record<string, unknown> = {}) => ctx.http().post(api(p)).set(bearer(t)).send(b);
const put = (t: string, p: string, b: Record<string, unknown> = {}) => ctx.http().put(api(p)).set(bearer(t)).send(b);

let night: { id: string };
let day: { id: string };

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  for (const [key, centre] of [["c1", s.c1], ["c2", s.c2]] as const) {
    const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: centre.id, code: "NUR", name: `Nursing ${key}` } });
    await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: centre.id, code: "SN", name: `Nurse ${key}` } });
  }
  night = (await post(admin, "/shifts", { code: "NIGHT", name: "Night", startTime: "21:00", endTime: "06:00", fullDayMinutes: 480, halfDayMinutes: 240, graceMinutes: 15 })).body;
  day = (await post(admin, "/shifts", { code: "DAY1", name: "Day (Centre One only)", centreId: s.c1.id, startTime: "08:00", endTime: "16:00" })).body;
});
afterAll(async () => {
  await ctx.close();
});

describe("shifts", () => {
  it("can be created by administrators, including ones that run past midnight, and are validated", async () => {
    expect(night).toMatchObject({ code: "NIGHT", startTime: "21:00", endTime: "06:00", centreId: null });
    expect((await post(admin, "/shifts", { code: "NIGHT", name: "Again", startTime: "10:00", endTime: "18:00" })).status).toBe(409);
    expect((await post(admin, "/shifts", { code: "BAD", name: "Bad", startTime: "10:00", endTime: "10:00" })).status).toBe(422);
    expect((await post(admin, "/shifts", { code: "BAD", name: "Bad", startTime: "10:00", endTime: "18:00", fullDayMinutes: 300, halfDayMinutes: 400 })).status).toBe(422);
    expect((await post(admin, "/shifts", { code: "BAD", name: "Bad", startTime: "25:00", endTime: "18:00" })).status).toBe(422);
    expect((await post(admin, "/shifts", { code: "BAD", name: "Bad", startTime: "10:00", endTime: "18:00", centreId: "00000000-0000-7000-8000-000000000000" })).body.error.code).toBe("CENTRE_NOT_FOUND");
    const worker = await person("c2");
    expect((await post(worker.token, "/shifts", { code: "MINE", name: "Mine", startTime: "10:00", endTime: "18:00" })).status).toBe(403);
    expect((await get(worker.token, "/shifts")).status).toBe(403);
    const updated = await put(admin, `/shifts/${night.id}`, { name: "Night shift", startTime: "20:30", endTime: "05:30" });
    expect(updated.body).toMatchObject({ name: "Night shift", startTime: "20:30", code: "NIGHT" });
    const list = await get(admin, "/shifts?pageSize=50");
    expect(list.body.items.map((x: { code: string }) => x.code)).toEqual(expect.arrayContaining(["NIGHT", "DAY1"]));
    expect((await get(admin, `/shifts?centreId=${s.c2.id}`)).body.items.map((x: { code: string }) => x.code)).toEqual(["NIGHT"]);
  });

  it("set the hours a person's day is judged by", async () => {
    const worker = await person("c2");
    const manual = (reason: string) => put(admin, `/attendance/employees/${worker.employeeId}/days/2025-02-04`, { status: "PRESENT", inTime: "20:40", outTime: "23:59", reason });
    const without = await manual("standard hours");
    expect(without.body.late).toBe(true); // 20:40 is far past 09:15
    expect((await put(admin, `/shifts/default/${worker.employeeId}`, { shiftId: night.id })).body).toMatchObject({ shiftId: night.id });
    const withShift = await manual("night shift hours");
    expect(withShift.body.late).toBe(false); // the night shift starts at 20:30 with 15 minutes grace
    expect(await ctx.db.auditLog.count({ where: { action: "shift.default_set", entityId: worker.employeeId } })).toBe(1);
    expect((await put(admin, `/shifts/default/${worker.employeeId}`, { shiftId: "" })).body.shiftId).toBeNull();
  });

  it("cannot be switched off while someone has them as their default, and cannot be given across centres", async () => {
    const worker = await person("c2");
    expect((await put(admin, `/shifts/default/${worker.employeeId}`, { shiftId: day.id })).body.error.code).toBe("SHIFT_OTHER_CENTRE");
    await put(admin, `/shifts/default/${worker.employeeId}`, { shiftId: night.id });
    const off = await ctx.http().patch(api(`/shifts/${night.id}/active`)).set(bearer(admin)).send({ isActive: false });
    expect(off.status).toBe(409);
    expect(off.body.error.code).toBe("SHIFT_IN_USE");
    await put(admin, `/shifts/default/${worker.employeeId}`, { shiftId: null });
    const spare = (await post(admin, "/shifts", { code: "SPARE", name: "Spare", startTime: "06:00", endTime: "14:00" })).body;
    expect((await ctx.http().patch(api(`/shifts/${spare.id}/active`)).set(bearer(admin)).send({ isActive: false })).status).toBe(200);
    expect((await put(admin, `/shifts/default/${worker.employeeId}`, { shiftId: spare.id })).body.error.code).toBe("SHIFT_INACTIVE");
  });
});

describe("rosters", () => {
  it("show a centre's people for a week and let a day be set to a shift, a day off, or back to default", async () => {
    const worker = await person("c1");
    const monday = "2025-01-06";
    const grid = await get(admin, `/shifts/roster?centreId=${s.c1.id}&weekStart=${monday}`);
    expect(grid.status).toBe(200);
    expect(grid.body.dates).toHaveLength(7);
    expect(grid.body.shifts.map((x: { code: string }) => x.code)).toEqual(expect.arrayContaining(["NIGHT", "DAY1"]));
    const row = (r: typeof grid) => r.body.items.find((i: { employee: { id: string } }) => i.employee.id === worker.employeeId);
    expect(row(grid).days.every((d: { value: string }) => d.value === "DEFAULT")).toBe(true);

    const set = await put(admin, "/shifts/roster", { entries: [{ employeeId: worker.employeeId, date: monday, value: "OFF" }, { employeeId: worker.employeeId, date: "2025-01-05", value: day.id }] });
    expect(set.body).toEqual({ written: 2, cleared: 0 });
    const after = await get(admin, `/shifts/roster?centreId=${s.c1.id}&weekStart=2025-01-05`);
    expect(row(after).days.slice(0, 2).map((d: { value: string }) => d.value)).toEqual([day.id, "OFF"]);

    // attendance follows the roster: Monday off, Sunday worked
    const month = await get(admin, `/attendance/employees/${worker.employeeId}?month=2025-01`);
    const on = (d: string) => month.body.days.find((x: { date: string }) => x.date === d);
    expect(on("2025-01-06").status).toBe("WEEKLY_OFF");
    expect(on("2025-01-05").status).toBe("ABSENT");
    expect(on("2025-01-07").status).toBe("ABSENT");

    const cleared = await put(admin, "/shifts/roster", { entries: [{ employeeId: worker.employeeId, date: monday, value: "DEFAULT" }, { employeeId: worker.employeeId, date: "2025-01-05", value: "DEFAULT" }] });
    expect(cleared.body).toEqual({ written: 0, cleared: 2 });
    const back = await get(admin, `/attendance/employees/${worker.employeeId}?month=2025-01`);
    expect(back.body.days.find((x: { date: string }) => x.date === "2025-01-05").status).toBe("WEEKLY_OFF");
    expect(back.body.days.find((x: { date: string }) => x.date === "2025-01-06").status).toBe("ABSENT");
  });

  it("changes which days count for leave", async () => {
    const worker = await person("c1");
    let monday = new Date(Date.now() + 5.5 * 3600_000 + 14 * 86_400_000);
    while (weekdayOf(monday.toISOString().slice(0, 10)) !== 1) monday = new Date(monday.getTime() + 86_400_000);
    const from = monday.toISOString().slice(0, 10);
    const tuesday = new Date(monday.getTime() + 86_400_000).toISOString().slice(0, 10);
    await put(admin, "/shifts/roster", { entries: [{ employeeId: worker.employeeId, date: from, value: "OFF" }] });
    const lop = await ctx.db.leaveType.findFirstOrThrow({ where: { code: "LOP" } });
    const res = await post(worker.token, "/leave/requests", { leaveTypeId: lop.id, fromDate: from, toDate: tuesday, reason: "Personal" });
    expect(res.status).toBe(201);
    expect(res.body.days).toBe(1);
  });

  it("is limited to the people and centres the planner manages", async () => {
    const manager = await person("c1", [{ roleKey: "CENTRE_MANAGER", scopeType: "CENTRE", centreId: s.c1.id }]);
    const mine = await person("c1");
    const theirs = await person("c2");
    expect((await put(manager.token, "/shifts/roster", { entries: [{ employeeId: mine.employeeId, date: "2025-03-03", value: night.id }] })).status).toBe(200);
    expect((await put(manager.token, "/shifts/roster", { entries: [{ employeeId: theirs.employeeId, date: "2025-03-03", value: "OFF" }] })).status).toBe(404);
    const seen = await get(manager.token, `/shifts/roster?centreId=${s.c1.id}&weekStart=2025-03-03`);
    expect(seen.body.items.some((i: { employee: { id: string } }) => i.employee.id === theirs.employeeId)).toBe(false);
    expect((await get(manager.token, `/shifts/roster?centreId=${s.c2.id}&weekStart=2025-03-03`)).body.items).toEqual([]);
    const employee = await person("c1");
    expect((await get(employee.token, `/shifts/roster?centreId=${s.c1.id}`)).status).toBe(403);
    expect((await put(admin, "/shifts/roster", { entries: [] })).status).toBe(422);
    expect((await put(admin, "/shifts/roster", { entries: [{ employeeId: mine.employeeId, date: "2025-03-03", value: day.id }] })).status).toBe(200);
    expect((await put(admin, "/shifts/roster", { entries: [{ employeeId: theirs.employeeId, date: "2025-03-03", value: day.id }] })).body.error.code).toBe("SHIFT_OTHER_CENTRE");
  });
});
