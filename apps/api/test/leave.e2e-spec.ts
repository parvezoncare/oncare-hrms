import { istDateKey, leaveYearOf, leaveYearRange, weekdayOf } from "@peopleos/business-rules";
import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
let startMonth: number;
const api = (p: string) => `/api/v1${p}`;

const today = () => istDateKey(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** The Monday that is at least `weeks` weeks from today. */
const monday = (weeks: number) => {
  let d = addDays(today(), weeks * 7);
  while (weekdayOf(d) !== 1) d = addDays(d, 1);
  return d;
};

interface Person {
  employeeId: string;
  token: string;
  email: string;
}
let seq = 0;
async function person(centre: "c1" | "c2", opts: { gender?: "MALE" | "FEMALE"; managerId?: string; grants?: { roleKey: string; scopeType: "ORGANIZATION" | "CENTRE" | "TEAM" | "SELF"; centreId?: string }[]; joined?: string } = {}): Promise<Person> {
  const row = centre === "c1" ? s.c1 : s.c2;
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: row.id } });
  const post = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `L${++seq}`, { gender: opts.gender ?? "FEMALE", dateOfJoining: new Date(`${opts.joined ?? "2020-01-01"}T00:00:00Z`) }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: row.legalEntityId, centreId: row.id, departmentId: dept.id, designationId: post.id, reportingManagerId: opts.managerId ?? null, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants: opts.grants ?? [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
  return { employeeId: e.id, email: u.email, token: (await login(ctx, u.email)).token };
}

let tst: { id: string }; // 12 days a year, granted upfront: easy to reason about
let cf: { id: string }; // 10 days a year, up to 5 carried forward
let noHalf: { id: string };

const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const apply = (token: string, over: Record<string, unknown>) => post(token, "/leave/requests", { leaveTypeId: tst.id, reason: "Family function", ...over });

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  for (const [key, centre] of [["c1", s.c1], ["c2", s.c2]] as const) {
    const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: centre.id, code: "NUR", name: `Nursing ${key}` } });
    await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: centre.id, code: "SN", name: `Nurse ${key}` } });
  }
  // Put the leave-year boundary about six months away so date maths in these tests never straddles it.
  startMonth = ((new Date().getUTCMonth() + 6) % 12) + 1;
  // The system "went live" years ago, so earlier leave years are tracked and carry-forward can be tested.
  await ctx.db.organization.model.collection.updateOne({ _id: ctx.orgId } as never, { $set: { createdAt: new Date("2019-01-01T00:00:00Z") } });
  await ctx.db.organization.update({ where: { id: ctx.orgId }, data: { fiscalYearStartMonth: startMonth } });
  const base = { paid: true, unlimited: false, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: true, maxConsecutiveDays: null, gender: null, description: null };
  tst = await ctx.http().post(api("/leave-types")).set(bearer(admin)).send({ ...base, code: "TST", name: "Test leave", daysPerYear: 12 }).then((r) => r.body);
  cf = await ctx.http().post(api("/leave-types")).set(bearer(admin)).send({ ...base, code: "CF", name: "Carry leave", daysPerYear: 10, carryForwardMax: 5 }).then((r) => r.body);
  noHalf = await ctx.http().post(api("/leave-types")).set(bearer(admin)).send({ ...base, code: "NH", name: "Whole days only", daysPerYear: 5, allowHalfDay: false }).then((r) => r.body);
});
afterAll(async () => {
  await ctx.close();
});

describe("leave types", () => {
  it("come with a starting set, can be added by HR, and are listed for anyone who can apply", async () => {
    const list = await get(admin, "/leave-types?pageSize=100");
    expect(list.body.items.map((t: { code: string }) => t.code)).toEqual(expect.arrayContaining(["CL", "SL", "EL", "LOP", "ML", "TST"]));
    const worker = await person("c2");
    expect((await get(worker.token, "/leave-types")).status).toBe(200);
    const denied = await post(worker.token, "/leave-types", { code: "X1", name: "Mine" });
    expect(denied.status).toBe(403);
    expect((await post(admin, "/leave-types", { code: "TST", name: "Again" })).status).toBe(409);
    expect((await post(admin, "/leave-types", { code: "BAD", name: "Bad", daysPerYear: 2.3 })).status).toBe(422);
    const updated = await ctx.http().put(api(`/leave-types/${tst.id}`)).set(bearer(admin)).send({ name: "Test leave (renamed)", daysPerYear: 12, accrual: "YEARLY", paid: "true", allowHalfDay: "true", unlimited: "false", carryForwardMax: 0, maxConsecutiveDays: "", gender: "" });
    expect(updated.body.name).toBe("Test leave (renamed)");
    expect(updated.body.code).toBe("TST");
  });

  it("only appear for people they apply to", async () => {
    const man = await person("c2", { gender: "MALE" });
    const woman = await person("c2", { gender: "FEMALE" });
    const codes = async (p: Person) => (await get(p.token, "/leave/me/balances")).body.items.map((i: { leaveType: { code: string } }) => i.leaveType.code);
    expect(await codes(man)).not.toContain("ML");
    expect(await codes(woman)).toContain("ML");
  });
});

describe("balances", () => {
  it("credit a yearly quota upfront and monthly types month by month, and never twice", async () => {
    const p = await person("c2");
    const [a, b] = await Promise.all([get(p.token, "/leave/me/balances"), get(p.token, "/leave/me/balances")]);
    const again = await get(p.token, "/leave/me/balances");
    const row = (r: typeof a, code: string) => r.body.items.find((i: { leaveType: { code: string } }) => i.leaveType.code === code);
    expect(row(a, "TST")).toMatchObject({ credited: 12, used: 0, pending: 0, balance: 12, available: 12 });
    expect(row(b, "TST").balance).toBe(12);
    expect(row(again, "TST").balance).toBe(12);
    const range = leaveYearRange(leaveYearOf(today(), startMonth), startMonth);
    const monthsElapsed = (Number(today().slice(0, 4)) - Number(range.from.slice(0, 4))) * 12 + Number(today().slice(5, 7)) - Number(range.from.slice(5, 7)) + 1;
    // The standard casual leave follows the Leave Policy: 6 days, credited for the whole financial year at its start.
    expect(row(again, "CL").credited).toBe(6);
    // Earned leave: 18 for this year plus what carried over, never more than the 30-day cap.
    expect(row(again, "EL").credited).toBeGreaterThanOrEqual(18);
    expect(row(again, "EL").credited).toBeLessThanOrEqual(18 + 30);
    // A monthly type (HR can still choose this) builds up month by month.
    const monthly = await post(admin, "/leave-types", { code: "MON", name: "Monthly leave", daysPerYear: 12, accrual: "MONTHLY", paid: true, unlimited: false, carryForwardMax: 0, allowHalfDay: true });
    expect(monthly.status).toBe(201);
    const withMonthly = await get(p.token, "/leave/me/balances");
    expect(row(withMonthly, "MON").credited).toBe(monthsElapsed);
    expect(row(again, "LOP")).toMatchObject({ balance: null, available: null });
    expect(await ctx.db.leaveLedger.count({ where: { employeeId: p.employeeId, leaveTypeId: tst.id } })).toBe(1);
  });

  it("pro-rate a yearly quota for someone who joined during the year", async () => {
    const joined = addDays(today(), -1);
    const p = await person("c2", { joined });
    const mid = (await get(p.token, "/leave/me/balances")).body.items.find((i: { leaveType: { code: string } }) => i.leaveType.code === "TST");
    // joined this month: months left in the leave year, including this one, over twelve
    const range = leaveYearRange(leaveYearOf(today(), startMonth), startMonth);
    const index = (Number(joined.slice(0, 4)) - Number(range.from.slice(0, 4))) * 12 + Number(joined.slice(5, 7)) - Number(range.from.slice(5, 7));
    expect(mid.credited).toBe(Math.round(((12 * (12 - index)) / 12) * 2) / 2);
  });

  it("carry unused days into the next year up to the limit", async () => {
    const p = await person("c2");
    const cfBalance = (await get(p.token, "/leave/me/balances")).body.items.find((i: { leaveType: { code: string } }) => i.leaveType.code === "CF");
    // last year's 10 days were all unused, so 5 carry over on top of this year's 10
    expect(cfBalance).toMatchObject({ credited: 15, balance: 15 });
    const carry = await ctx.db.leaveLedger.findFirstOrThrow({ where: { employeeId: p.employeeId, leaveTypeId: cf.id, kind: "CARRY", year: leaveYearOf(today(), startMonth) } });
    expect(carry.days).toBe(5);
  });

  it("can be adjusted by HR with a note, never below zero, and not by employees", async () => {
    const p = await person("c2");
    const up = await post(admin, "/leave/adjustments", { employeeId: p.employeeId, leaveTypeId: tst.id, days: 3, note: "Compensatory days for a holiday shift" });
    expect(up.status).toBe(200);
    expect(up.body.items.find((i: { leaveType: { code: string } }) => i.leaveType.code === "TST").balance).toBe(15);
    expect((await post(admin, "/leave/adjustments", { employeeId: p.employeeId, leaveTypeId: tst.id, days: -20, note: "Too much" })).body.error.code).toBe("BALANCE_BELOW_ZERO");
    expect((await post(admin, "/leave/adjustments", { employeeId: p.employeeId, leaveTypeId: tst.id, days: 1, note: "" })).status).toBe(422);
    expect((await post(p.token, "/leave/adjustments", { employeeId: p.employeeId, leaveTypeId: tst.id, days: 1, note: "me" })).status).toBe(403);
    expect(await ctx.db.auditLog.count({ where: { action: "leave.adjust", entityId: p.employeeId } })).toBe(1);
  });

  it("are visible to HR and to the person, not to colleagues", async () => {
    const a = await person("c2");
    const b = await person("c2");
    expect((await get(admin, `/leave/employees/${a.employeeId}/balances`)).status).toBe(200);
    expect((await get(b.token, `/leave/employees/${a.employeeId}/balances`)).status).toBe(403);
  });
});

describe("applying for leave", () => {
  it("counts only working days, leaves out weekly offs and holidays, and shows as pending", async () => {
    const p = await person("c2");
    const from = monday(3);
    // Monday to the following Monday: Mon-Sat is 6 days, Sunday is the weekly off, then Monday again.
    const week = await apply(p.token, { fromDate: from, toDate: addDays(from, 7) });
    expect(week.status).toBe(201);
    expect(week.body).toMatchObject({ days: 7, status: "PENDING", can: { cancel: true, decide: false } });
    const balances = (await get(p.token, "/leave/me/balances")).body.items.find((i: { leaveType: { code: string } }) => i.leaveType.code === "TST");
    expect(balances).toMatchObject({ pending: 7, balance: 12, available: 5 });

    const q = await person("c2");
    const wed = addDays(monday(5), 2);
    await post(admin, "/holidays", { date: wed, name: "Test festival" });
    const withHoliday = await apply(q.token, { fromDate: addDays(wed, -2), toDate: addDays(wed, 2) }); // Mon..Fri
    expect(withHoliday.body.days).toBe(4);
    const onlyOff = await apply(q.token, { fromDate: addDays(monday(8), -1), toDate: addDays(monday(8), -1) }); // a Sunday
    expect(onlyOff.body.error.code).toBe("NO_WORKING_DAYS");
  });

  it("takes half days where the type allows them", async () => {
    const p = await person("c2");
    const day = monday(9);
    const half = await apply(p.token, { fromDate: day, toDate: day, halfDay: "FIRST" });
    expect(half.body).toMatchObject({ days: 0.5, halfDay: "FIRST" });
    expect((await apply(p.token, { leaveTypeId: noHalf.id, fromDate: monday(10), toDate: monday(10), halfDay: "FIRST" })).body.error.code).toBe("HALF_DAY_NOT_ALLOWED");
    expect((await apply(p.token, { fromDate: day, toDate: addDays(day, 1), halfDay: "FIRST" })).status).toBe(422);
  });

  it("refuses overlaps, too little balance, bad dates and leave types that do not apply", async () => {
    const p = await person("c2");
    const day = monday(11);
    expect((await apply(p.token, { fromDate: day, toDate: addDays(day, 1) })).status).toBe(201);
    const overlap = await apply(p.token, { fromDate: addDays(day, 1), toDate: addDays(day, 2) });
    expect(overlap.body.error.code).toBe("OVERLAP");
    const tooMuch = await apply(p.token, { fromDate: monday(12), toDate: addDays(monday(12), 25) });
    expect(tooMuch.body.error.code).toBe("INSUFFICIENT_BALANCE");
    expect((await apply(p.token, { fromDate: addDays(today(), -120), toDate: addDays(today(), -119) })).body.error.code).toBe("TOO_OLD");
    expect((await apply(p.token, { fromDate: addDays(today(), 500), toDate: addDays(today(), 501) })).body.error.code).toBe("TOO_FAR");
    expect((await apply(p.token, { fromDate: monday(2), toDate: addDays(monday(2), -1) })).status).toBe(422);
    const man = await person("c2", { gender: "MALE" });
    const ml = await ctx.db.leaveType.findFirstOrThrow({ where: { code: "ML" } });
    expect((await apply(man.token, { leaveTypeId: ml.id, fromDate: monday(2), toDate: monday(2) })).body.error.code).toBe("LEAVE_TYPE_NOT_AVAILABLE");
    const range = leaveYearRange(leaveYearOf(today(), startMonth) + 1, startMonth);
    const across = await apply(p.token, { fromDate: addDays(range.from, -1), toDate: addDays(range.from, 1) });
    expect(across.body.error.code).toBe("SPANS_LEAVE_YEARS");
    const joinedLate = await person("c2", { joined: addDays(today(), -3) });
    expect((await apply(joinedLate.token, { fromDate: addDays(today(), -10), toDate: addDays(today(), -9) })).body.error.code).toBe("BEFORE_JOINING");
  });

  it("allows loss of pay without a balance", async () => {
    const p = await person("c2");
    const lop = await ctx.db.leaveType.findFirstOrThrow({ where: { code: "LOP" } });
    const res = await apply(p.token, { leaveTypeId: lop.id, fromDate: monday(4), toDate: addDays(monday(4), 20) });
    expect(res.status).toBe(201);
    expect(res.body.days).toBeGreaterThan(15);
  });

  it("needs a linked employee and the apply permission", async () => {
    const noEmployee = await createUser(ctx, { grants: [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
    const token = (await login(ctx, noEmployee.email)).token;
    expect((await apply(token, { fromDate: monday(2), toDate: monday(2) })).body.error.code).toBe("NO_EMPLOYEE_PROFILE");
    const auditor = await createUser(ctx, { grants: [{ roleKey: "AUDITOR", scopeType: "ORGANIZATION" }] });
    expect((await apply((await login(ctx, auditor.email)).token, { fromDate: monday(2), toDate: monday(2) })).status).toBe(403);
    expect((await ctx.http().post(api("/leave/requests")).send({})).status).toBe(401);
  });
});

describe("deciding", () => {
  async function team() {
    const boss = await person("c2", { grants: [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }, { roleKey: "EMPLOYEE", scopeType: "SELF" }] });
    const report = await person("c2", { managerId: boss.employeeId });
    return { boss, report };
  }

  it("lets the reporting manager approve: the balance is used and attendance shows leave", async () => {
    const { boss, report } = await team();
    const from = monday(5);
    const req = await apply(report.token, { fromDate: from, toDate: addDays(from, 1) });
    const decided = await post(boss.token, `/leave/requests/${req.body.id}/decision`, { decision: "APPROVE", note: "Enjoy" });
    expect(decided.status).toBe(200);
    expect(decided.body).toMatchObject({ status: "APPROVED", decisionNote: "Enjoy", can: { decide: false } });
    expect(decided.body.decidedBy).toBeTruthy();
    const balance = (await get(report.token, "/leave/me/balances")).body.items.find((i: { leaveType: { code: string } }) => i.leaveType.code === "TST");
    expect(balance).toMatchObject({ used: 2, pending: 0, balance: 10, available: 10 });
    const month = await get(admin, `/attendance/employees/${report.employeeId}?month=${from.slice(0, 7)}`);
    expect(month.body.days.find((d: { date: string }) => d.date === from)).toMatchObject({ status: "LEAVE", label: "Test leave (renamed)" });
    expect(month.body.summary.leave).toBeGreaterThanOrEqual(2);
    const roster = await get(admin, `/attendance/team?date=${from}&centreId=${s.c2.id}`);
    expect(roster.body.items.find((i: { employee: { id: string } }) => i.employee.id === report.employeeId)).toMatchObject({ status: "LEAVE", label: "Test leave (renamed)" });
    expect((await post(boss.token, `/leave/requests/${req.body.id}/decision`, { decision: "APPROVE" })).body.error.code).toBe("ALREADY_DECIDED");
  });

  it("rejects only with a reason, and a rejection frees the pending days", async () => {
    const { boss, report } = await team();
    const from = monday(6);
    const req = await apply(report.token, { fromDate: from, toDate: from });
    expect((await post(boss.token, `/leave/requests/${req.body.id}/decision`, { decision: "REJECT" })).status).toBe(422);
    const rejected = await post(boss.token, `/leave/requests/${req.body.id}/decision`, { decision: "REJECT", note: "Short staffed that day" });
    expect(rejected.body).toMatchObject({ status: "REJECTED", decisionNote: "Short staffed that day" });
    const balance = (await get(report.token, "/leave/me/balances")).body.items.find((i: { leaveType: { code: string } }) => i.leaveType.code === "TST");
    expect(balance).toMatchObject({ pending: 0, balance: 12, used: 0 });
  });

  it("is limited by scope: not your own request, not a colleague's, yes for HR", async () => {
    const { boss, report } = await team();
    const req = await apply(report.token, { fromDate: monday(7), toDate: monday(7) });
    const stranger = await person("c2", { grants: [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }] });
    expect((await post(stranger.token, `/leave/requests/${req.body.id}/decision`, { decision: "APPROVE" })).status).toBe(404);
    expect((await post(report.token, `/leave/requests/${req.body.id}/decision`, { decision: "APPROVE" })).status).toBe(403);
    // a manager cannot approve their own request even though they hold the permission
    const own = await apply(boss.token, { fromDate: monday(8), toDate: monday(8) });
    expect((await post(boss.token, `/leave/requests/${own.body.id}/decision`, { decision: "APPROVE" })).status).toBe(404); // TEAM scope does not cover themself
    expect((await post(admin, `/leave/requests/${req.body.id}/decision`, { decision: "APPROVE" })).status).toBe(200);
    const hr = await person("c2", { grants: [{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }] });
    const hrOwn = await apply(hr.token, { fromDate: monday(9), toDate: monday(9) });
    const selfDecision = await post(hr.token, `/leave/requests/${hrOwn.body.id}/decision`, { decision: "APPROVE" });
    expect(selfDecision.status).toBe(403);
    expect(selfDecision.body.error.code).toBe("SELF_APPROVAL");
  });

  it("re-checks the balance at approval time", async () => {
    const p = await person("c2");
    const first = await apply(p.token, { fromDate: monday(10), toDate: addDays(monday(10), 5) }); // 6 days
    const second = await apply(p.token, { fromDate: monday(12), toDate: addDays(monday(12), 5) }); // 6 days, 12 in total
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    await post(admin, "/leave/adjustments", { employeeId: p.employeeId, leaveTypeId: tst.id, days: -3, note: "Correction" });
    expect((await post(admin, `/leave/requests/${first.body.id}/decision`, { decision: "APPROVE" })).status).toBe(200);
    const late = await post(admin, `/leave/requests/${second.body.id}/decision`, { decision: "APPROVE" });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("INSUFFICIENT_BALANCE");
  });
});

describe("cancelling", () => {
  it("lets the owner withdraw a pending request and cancel approved future leave, which gives the days back", async () => {
    const p = await person("c2");
    const pending = await apply(p.token, { fromDate: monday(3), toDate: monday(3) });
    expect((await post(p.token, `/leave/requests/${pending.body.id}/cancel`)).body.status).toBe("CANCELLED");
    const approved = await apply(p.token, { fromDate: monday(4), toDate: addDays(monday(4), 1) });
    await post(admin, `/leave/requests/${approved.body.id}/decision`, { decision: "APPROVE" });
    const balance = async () => (await get(p.token, "/leave/me/balances")).body.items.find((i: { leaveType: { code: string } }) => i.leaveType.code === "TST").balance;
    expect(await balance()).toBe(10);
    expect((await post(p.token, `/leave/requests/${approved.body.id}/cancel`)).body.status).toBe("CANCELLED");
    expect(await balance()).toBe(12);
    expect((await post(p.token, `/leave/requests/${approved.body.id}/cancel`)).body.error.code).toBe("NOT_CANCELLABLE");
    const other = await person("c2");
    expect((await post(other.token, `/leave/requests/${approved.body.id}/cancel`)).status).toBe(404);
  });

  it("needs HR once the leave has started", async () => {
    const p = await person("c2");
    const d = today();
    const started = await apply(p.token, { fromDate: addDays(d, -2), toDate: d });
    expect(started.status).toBe(201);
    await post(admin, `/leave/requests/${started.body.id}/decision`, { decision: "APPROVE" });
    expect((await post(p.token, `/leave/requests/${started.body.id}/cancel`)).body.error.code).toBe("ALREADY_STARTED");
    expect((await post(admin, `/leave/requests/${started.body.id}/cancel`)).body.status).toBe("CANCELLED");
  });
});

describe("approvals inbox and corrections", () => {
  it("shows a manager what is waiting for them, with leave and corrections together", async () => {
    const boss = await person("c2", { grants: [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }, { roleKey: "EMPLOYEE", scopeType: "SELF" }] });
    const report = await person("c2", { managerId: boss.employeeId });
    const other = await person("c2");
    await apply(report.token, { fromDate: monday(5), toDate: monday(5) });
    await apply(other.token, { fromDate: monday(5), toDate: monday(5) });
    const day = addDays(today(), -2);
    const fix = await post(report.token, "/attendance/regularizations", { date: day, status: "PRESENT", inTime: "09:05", outTime: "18:00", reason: "Forgot to punch" });
    expect(fix.status).toBe(201);

    const inbox = await get(boss.token, "/approvals");
    expect(inbox.status).toBe(200);
    expect(inbox.body.total).toBe(2);
    expect(inbox.body.items.map((i: { type: string }) => i.type).sort()).toEqual(["LEAVE", "REGULARIZATION"]);
    expect(inbox.body.items.every((i: { employee: { id: string }; can: { decide: boolean } }) => i.employee.id === report.employeeId && i.can.decide)).toBe(true);
    expect((await get(boss.token, "/approvals/summary")).body.pending).toBe(2);
    expect((await get(boss.token, "/approvals?type=LEAVE")).body.items).toHaveLength(1);
    expect((await get(report.token, "/approvals")).status).toBe(403);
    expect((await get(admin, "/approvals")).body.total).toBeGreaterThanOrEqual(3);

    const approved = await post(boss.token, `/attendance/regularizations/${fix.body.id}/decision`, { decision: "APPROVE" });
    expect(approved.body.status).toBe("APPROVED");
    const history = await get(boss.token, "/approvals?status=APPROVED");
    expect(history.body.items.map((i: { type: string }) => i.type)).toEqual(["REGULARIZATION"]);
    const month = await get(admin, `/attendance/employees/${report.employeeId}?month=${day.slice(0, 7)}`);
    expect(month.body.days.find((d: { date: string }) => d.date === day)).toMatchObject({ status: "PRESENT", source: "MANUAL", manualReason: "Correction approved: Forgot to punch" });
  });

  it("validates correction requests and handles reject, withdraw and duplicates", async () => {
    const boss = await person("c2", { grants: [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }] });
    const p = await person("c2", { managerId: boss.employeeId });
    const day = addDays(today(), -3);
    const body = { date: day, status: "HALF_DAY", reason: "Left early" };
    const first = await post(p.token, "/attendance/regularizations", body);
    expect(first.status).toBe(201);
    expect((await post(p.token, "/attendance/regularizations", body)).body.error.code).toBe("ALREADY_REQUESTED");
    expect((await post(p.token, "/attendance/regularizations", { ...body, date: addDays(today(), 1) })).body.error.code).toBe("DATE_IN_FUTURE");
    expect((await post(p.token, "/attendance/regularizations", { ...body, date: addDays(today(), -45) })).body.error.code).toBe("TOO_OLD");
    expect((await post(p.token, "/attendance/regularizations", { ...body, date: addDays(today(), -4), inTime: "18:00", outTime: "09:00" })).status).toBe(422);
    expect((await post(boss.token, `/attendance/regularizations/${first.body.id}/decision`, { decision: "REJECT" })).status).toBe(422);
    const rejected = await post(boss.token, `/attendance/regularizations/${first.body.id}/decision`, { decision: "REJECT", note: "Not agreed" });
    expect(rejected.body).toMatchObject({ status: "REJECTED", decisionNote: "Not agreed" });
    // after a rejection the employee can ask again, then withdraw
    const again = await post(p.token, "/attendance/regularizations", body);
    expect(again.status).toBe(201);
    expect((await post(p.token, `/attendance/regularizations/${again.body.id}/cancel`)).body.status).toBe("CANCELLED");
    expect((await post(p.token, `/attendance/regularizations/${again.body.id}/decision`, { decision: "APPROVE" })).status).toBe(403);
    expect((await get(p.token, "/attendance/regularizations/me")).body.items).toHaveLength(2);
  });
});

describe("comp-off, work from home, encashment and named approvers", () => {
  const BOSS = [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" as const }, { roleKey: "EMPLOYEE", scopeType: "SELF" as const }];
  const typeId = async (code: string) => (await get(admin, "/leave-types?pageSize=100")).body.items.find((t: { code: string }) => t.code === code).id as string;
  const decide = (token: string, id: string, decision: "APPROVE" | "REJECT" = "APPROVE") => post(token, `/leave/requests/${id}/decision`, { decision, note: "ok" });
  const lastSunday = () => {
    let d = addDays(today(), -3);
    while (weekdayOf(d) !== 0) d = addDays(d, -1);
    return d;
  };
  const worked = (p: Person, date: string, status = "PRESENT") =>
    ctx.db.attendanceDay.create({ data: { organizationId: ctx.orgId, employeeId: p.employeeId, centreId: s.c2.id, date, status, firstIn: new Date(`${date}T04:00:00Z`), lastOut: new Date(`${date}T12:00:00Z`), workedMinutes: 480 } });
  const balanceOf = async (p: Person, code: string) => (await get(p.token, "/leave/me/balances")).body.items.find((i: { leaveType: { code: string } }) => i.leaveType.code === code);

  it("comp-off: a day worked on a day off is claimed, approved and then taken as leave", async () => {
    const boss = await person("c2", { grants: BOSS });
    const w = await person("c2", { managerId: boss.employeeId });
    const sunday = lastSunday();
    const claim = (over: Record<string, unknown> = {}) => post(w.token, "/leave/comp-off-claims", { workedDate: sunday, reason: "Covered the ward", ...over });

    expect((await claim({ workedDate: addDays(monday(-3), 2) })).body.error.code).toBe("NOT_A_DAY_OFF");
    expect((await claim({ workedDate: addDays(today(), 3) })).body.error.code).toBe("DATE_IN_FUTURE");
    expect((await claim()).body.error.code).toBe("NO_ATTENDANCE");
    await worked(w, sunday);
    const made = await claim();
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ kind: "COMP_OFF", days: 1, status: "PENDING", fromDate: sunday });
    expect((await claim()).body.error.code).toBe("ALREADY_CLAIMED");
    // A claim is not a debit: it does not reduce what the person can take.
    expect((await balanceOf(w, "CO")).pending).toBe(0);

    expect((await decide(w.token, made.body.id)).status).toBe(403);
    expect((await decide(boss.token, made.body.id)).body.status).toBe("APPROVED");
    expect(await balanceOf(w, "CO")).toMatchObject({ credited: 1, balance: 1, available: 1 });
    expect((await post(w.token, `/leave/requests/${made.body.id}/cancel`)).body.error.code).toBe("NOT_CANCELLABLE");

    const off = monday(2);
    const taken = await post(w.token, "/leave/requests", { leaveTypeId: await typeId("CO"), fromDate: off, toDate: off, reason: "Rest day" });
    expect(taken.status).toBe(201);
    expect((await decide(boss.token, taken.body.id)).body.status).toBe("APPROVED");
    expect(await balanceOf(w, "CO")).toMatchObject({ used: 1, balance: 0 });
    // The claim never shows up as leave in attendance.
    const month = await get(w.token, `/attendance/me?month=${sunday.slice(0, 7)}`);
    expect(month.body.days.find((d: { date: string }) => d.date === sunday).status).toBe("PRESENT");
  });

  it("a half day of work earns half a day, and the claim is listed with the leave requests", async () => {
    const w = await person("c2");
    const sunday = lastSunday();
    await worked(w, sunday, "HALF_DAY");
    const made = await post(w.token, "/leave/comp-off-claims", { workedDate: sunday, reason: "Short cover" });
    expect(made.body.days).toBe(0.5);
    const mine = await get(w.token, "/leave/me/requests");
    expect(mine.body.items[0]).toMatchObject({ kind: "COMP_OFF", leaveType: { kind: "COMP_OFF" } });
    expect((await post(w.token, `/leave/requests/${made.body.id}/cancel`)).body.status).toBe("CANCELLED");
  });

  it("work from home is approved like leave, uses no balance and counts as present", async () => {
    const boss = await person("c2", { grants: BOSS });
    const w = await person("c2", { managerId: boss.employeeId });
    const day = monday(3);
    const wfh = await post(w.token, "/leave/requests", { leaveTypeId: await typeId("WFH"), fromDate: day, toDate: addDays(day, 1), reason: "Internet installation" });
    expect(wfh.status).toBe(201);
    expect((await decide(boss.token, wfh.body.id)).body.status).toBe("APPROVED");
    expect(await balanceOf(w, "WFH")).toMatchObject({ balance: null, available: null });
    const month = await get(w.token, `/attendance/me?month=${day.slice(0, 7)}`);
    expect(month.body.days.find((d: { date: string }) => d.date === day)).toMatchObject({ status: "PRESENT", label: "Work from home" });
  });

  it("leave types can count weekly offs and holidays: maternity runs on calendar days", async () => {
    const w = await person("c2", { gender: "FEMALE" });
    const from = monday(3);
    const week = await post(w.token, "/leave/requests", { leaveTypeId: await typeId("ML"), fromDate: from, toDate: addDays(from, 6), reason: "Delivery" });
    expect(week.body.days).toBe(7);
    const plain = await apply(w.token, { fromDate: monday(5), toDate: addDays(monday(5), 6) });
    expect(plain.body.days).toBeLessThan(7); // the weekly off is left out
  });

  it("encashment turns balance into pay, within the yearly limit, and needs approval", async () => {
    const boss = await person("c2", { grants: BOSS });
    const w = await person("c2", { managerId: boss.employeeId });
    const enc = await post(admin, "/leave-types", { code: "ENC", name: "Encashable leave", daysPerYear: 10, accrual: "YEARLY", encashable: true, maxEncashDays: 4 });
    expect(enc.status).toBe(201);
    expect((await post(admin, "/leave-types", { code: "ENC2", name: "No limit", daysPerYear: 10, encashable: true, maxEncashDays: 0 })).status).toBe(400);
    const ask = (days: number, leaveTypeId = enc.body.id) => post(w.token, "/leave/encashments", { leaveTypeId, days, reason: "Need the money" });

    expect((await ask(1, tst.id)).body.error.code).toBe("NOT_ENCASHABLE");
    const first = await ask(3);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ kind: "ENCASHMENT", days: 3, status: "PENDING" });
    expect((await ask(2)).body.error.code).toBe("ENCASH_LIMIT");
    expect((await balanceOf(w, "ENC"))).toMatchObject({ balance: 10, pending: 3, available: 7 });
    expect((await decide(boss.token, first.body.id)).body.status).toBe("APPROVED");
    expect(await balanceOf(w, "ENC")).toMatchObject({ balance: 7, available: 7 });
    expect((await post(w.token, `/leave/requests/${first.body.id}/cancel`)).body.error.code).toBe("NOT_CANCELLABLE");
    const second = await ask(1);
    expect(second.status).toBe(201);
    expect((await post(w.token, `/leave/requests/${second.body.id}/cancel`)).body.status).toBe("CANCELLED");
    expect(await ctx.db.leaveLedger.count({ where: { requestId: first.body.id, kind: "ADJUST" } })).toBe(1);
  });

  it("a named approver can decide someone's leave even outside their role scope", async () => {
    const named = await person("c1", { grants: [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }, { roleKey: "EMPLOYEE", scopeType: "SELF" }] });
    const other = await person("c1", { grants: [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }, { roleKey: "EMPLOYEE", scopeType: "SELF" }] });
    const w = await person("c2");
    const req = await apply(w.token, { fromDate: monday(4), toDate: monday(4) });
    expect((await decide(named.token, req.body.id)).status).toBe(404);

    await ctx.db.employee.update({ where: { id: w.employeeId }, data: { leaveApproverId: named.employeeId } });
    const shown = await get(admin, `/employees/${w.employeeId}`);
    expect(shown.body.leaveApprover).toMatchObject({ id: named.employeeId });
    const inbox = await get(named.token, "/approvals?status=PENDING");
    expect(inbox.body.items.map((i: { id: string }) => i.id)).toContain(req.body.id);
    expect((await get(other.token, "/approvals?status=PENDING")).body.items.map((i: { id: string }) => i.id)).not.toContain(req.body.id);
    expect((await decide(other.token, req.body.id)).status).toBe(404);
    expect((await decide(named.token, req.body.id)).body.status).toBe("APPROVED");
  });
});