import { istDateKey } from "@peopleos/business-rules";
import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const today = () => istDateKey(new Date());
interface Person {
  employeeId: string;
  userId: string;
  token: string;
}
let seq = 0;
const BOSS = [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" as const }, { roleKey: "EMPLOYEE", scopeType: "SELF" as const }];
const HR = [{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" as const }];
async function person(opts: { managerId?: string; grants?: { roleKey: string; scopeType: "ORGANIZATION" | "CENTRE" | "TEAM" | "SELF" }[]; probationEnd?: string } = {}): Promise<Person> {
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: s.c2.id } });
  const post = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({
    data: employeeFixture(ctx.orgId, `X${++seq}`, { dateOfJoining: new Date("2020-01-01T00:00:00Z"), ...(opts.probationEnd ? { probationEndDate: new Date(`${opts.probationEnd}T00:00:00Z`) } : {}) }),
  });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: dept.id, designationId: post.id, reportingManagerId: opts.managerId ?? null, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants: opts.grants ?? [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
  return { employeeId: e.id, userId: u.id, token: (await login(ctx, u.email)).token };
}
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const put = (token: string, path: string, body: Record<string, unknown>) => ctx.http().put(api(path)).set(bearer(token)).send(body);
const resign = (token: string, days = 30) => post(token, "/separations/resign", { lastWorkingDate: addDays(today(), days), reason: "Moving to another city" });
const decide = (token: string, id: string, decision: "APPROVE" | "REJECT" = "APPROVE") => post(token, `/separations/${id}/decision`, { decision, note: "ok" });
const employeeRow = (id: string) => ctx.db.employee.findByIdOrThrow(id);

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Nurse" } });
});
afterAll(async () => {
  await ctx.close();
});

describe("probation", () => {
  it("lists who is due, and HR confirms people or gives them more time", async () => {
    const hr = await person({ grants: HR });
    const soon = await person({ probationEnd: addDays(today(), 10) });
    const late = await person({ probationEnd: addDays(today(), -3) });
    const far = await person({ probationEnd: addDays(today(), 200) });
    const list = await get(hr.token, "/probation?withinDays=30");
    const ids = list.body.items.map((i: { employee: { id: string } }) => i.employee.id);
    expect(ids).toEqual(expect.arrayContaining([soon.employeeId, late.employeeId]));
    expect(ids).not.toContain(far.employeeId);
    expect(ids.indexOf(late.employeeId)).toBeLessThan(ids.indexOf(soon.employeeId));
    expect(list.body.items.find((i: { employee: { id: string } }) => i.employee.id === late.employeeId).daysLeft).toBe(-3);

    expect((await post(soon.token, `/probation/${late.employeeId}`, { action: "CONFIRM" })).status).toBe(403);
    expect((await post(hr.token, `/probation/${late.employeeId}`, { action: "EXTEND" })).status).toBe(422);
    expect((await post(hr.token, `/probation/${late.employeeId}`, { action: "EXTEND", extendTo: addDays(today(), -10) })).body.error.code).toBe("NOT_LATER");
    const extended = await post(hr.token, `/probation/${late.employeeId}`, { action: "EXTEND", extendTo: addDays(today(), 20), note: "Needs more time on the ward" });
    expect(extended.body).toMatchObject({ probationEndDate: addDays(today(), 20), daysLeft: 20 });

    const done = await post(hr.token, `/probation/${soon.employeeId}`, { action: "CONFIRM" });
    expect(done.body).toMatchObject({ confirmed: true, confirmationDate: today() });
    expect((await employeeRow(soon.employeeId)).confirmationDate).not.toBeNull();
    expect((await post(hr.token, `/probation/${soon.employeeId}`, { action: "CONFIRM" })).body.error.code).toBe("ALREADY_CONFIRMED");
    expect((await get(hr.token, "/probation?withinDays=30")).body.items.map((i: { employee: { id: string } }) => i.employee.id)).not.toContain(soon.employeeId);
    expect((await get(soon.token, "/notifications")).body.items[0].title).toBe("You have been confirmed");
    expect(await ctx.db.auditLog.count({ where: { action: "employee.confirm" } })).toBe(1);
  });
});

describe("leaving the company", () => {
  it("a resignation is approved by the manager, then HR works the checklist and closes the exit", async () => {
    const boss = await person({ grants: BOSS });
    const hr = await person({ grants: HR });
    const w = await person({ managerId: boss.employeeId });
    const req = await resign(w.token);
    expect(req.status).toBe(201);
    expect(req.body).toMatchObject({ type: "RESIGNATION", status: "PENDING", approval: { step: 0 } });
    expect(req.body.checklist).toHaveLength(6);
    expect((await resign(w.token)).body.error.code).toBe("ALREADY_LEAVING");
    expect((await post(w.token, "/separations/resign", { lastWorkingDate: addDays(today(), -2), reason: "x" })).body.error.code).toBe("DATE_IN_PAST");

    const inbox = await get(boss.token, "/approvals?status=PENDING");
    expect(inbox.body.items.find((i: { id: string }) => i.id === req.body.id)).toMatchObject({ type: "SEPARATION", title: "Resignation" });
    expect((await get(boss.token, "/approvals/summary")).body.pending).toBeGreaterThanOrEqual(1);
    expect((await decide(w.token, req.body.id)).status).toBe(403);
    expect((await decide(boss.token, req.body.id)).body.status).toBe("APPROVED");
    expect((await employeeRow(w.employeeId)).status).toBe("ON_NOTICE");
    expect((await get(w.token, "/notifications")).body.items[0].title).toContain("accepted");

    expect((await get(boss.token, "/separations")).status).toBe(403);
    const listed = await get(hr.token, "/separations?status=APPROVED");
    expect(listed.body.items.map((i: { id: string }) => i.id)).toContain(req.body.id);
    const summary = await get(hr.token, `/separations/${req.body.id}/summary`);
    expect(summary.body).toMatchObject({ pendingRequests: 0, activeReports: 0 });
    expect(summary.body.leaveBalances).toEqual(expect.any(Array));

    expect((await post(boss.token, `/separations/${req.body.id}/complete`)).status).toBe(403);
    expect((await post(hr.token, `/separations/${req.body.id}/complete`)).body.error.code).toBe("CHECKLIST_OPEN");
    for (const item of req.body.checklist as { key: string }[]) {
      expect((await put(hr.token, `/separations/${req.body.id}/checklist/${item.key}`, { done: true })).status).toBe(200);
    }
    expect((await post(hr.token, `/separations/${req.body.id}/complete`)).body.error.code).toBe("BEFORE_LAST_DAY");
    const closed = await post(hr.token, `/separations/${req.body.id}/complete`, { force: true, settlementNote: "Paid with the month's salary" });
    expect(closed.body).toMatchObject({ status: "COMPLETED", settlementNote: "Paid with the month's salary" });

    expect((await employeeRow(w.employeeId)).status).toBe("EXITED");
    expect((await ctx.db.user.findByIdOrThrow(w.userId)).status).toBe("DISABLED");
    expect(await ctx.db.employment.count({ where: { employeeId: w.employeeId, effectiveTo: null } })).toBe(0);
    expect((await get(w.token, "/leave/me/balances")).status).toBe(401);
    expect(await ctx.db.auditLog.count({ where: { action: "employee.exit", entityId: w.employeeId } })).toBe(1);
  });

  it("goes through every step of the flow, and a rejection leaves the person working", async () => {
    const boss = await person({ grants: BOSS });
    const hr = await person({ grants: HR });
    const a = await person({ managerId: boss.employeeId });
    const b = await person({ managerId: boss.employeeId });
    expect((await put(admin, "/approval-flows/SEPARATION", { steps: [{ approver: "MANAGER" }, { approver: "ROLE", roleKey: "HR_ADMIN" }] })).status).toBe(200);
    const first = await resign(a.token);
    expect(first.body.approval.steps).toHaveLength(2);
    expect((await decide(boss.token, first.body.id)).body).toMatchObject({ status: "PENDING", approval: { step: 1 } });
    expect((await employeeRow(a.employeeId)).status).toBe("ACTIVE");
    expect((await decide(hr.token, first.body.id)).body.status).toBe("APPROVED");
    expect((await employeeRow(a.employeeId)).status).toBe("ON_NOTICE");

    const second = await resign(b.token);
    expect((await decide(boss.token, second.body.id, "REJECT")).body.status).toBe("REJECTED");
    expect((await employeeRow(b.employeeId)).status).toBe("ACTIVE");
    expect((await get(b.token, "/notifications")).body.items[0].title).toContain("not accepted");
    expect((await resign(b.token)).status).toBe(201); // may try again after a rejection
    await put(admin, "/approval-flows/SEPARATION", { steps: [] });
  });

  it("HR can end someone's employment directly, call it off, and cannot do it to themselves", async () => {
    const hr = await person({ grants: HR });
    const w = await person();
    const manager = await person({ grants: BOSS });
    await person({ managerId: manager.employeeId });
    const input = { employeeId: w.employeeId, type: "TERMINATION", lastWorkingDate: addDays(today(), 7), reason: "Policy breach after inquiry" };
    expect((await post(w.token, "/separations", input)).status).toBe(403);
    const made = await post(hr.token, "/separations", input);
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ type: "TERMINATION", status: "APPROVED", approval: { trail: [{ decision: "APPROVE" }] } });
    expect((await employeeRow(w.employeeId)).status).toBe("ON_NOTICE");
    expect((await post(hr.token, "/separations", input)).body.error.code).toBe("ALREADY_LEAVING");
    expect((await post(hr.token, "/separations", { ...input, employeeId: hr.employeeId })).body.error.code).toBe("SELF_EXIT");

    expect((await post(hr.token, `/separations/${made.body.id}/cancel`)).body.status).toBe("CANCELLED");
    expect((await employeeRow(w.employeeId)).status).toBe("ACTIVE");

    // Someone who still has people reporting to them cannot be closed out until those people are moved.
    const lead = await post(hr.token, "/separations", { ...input, employeeId: manager.employeeId });
    const done = await post(hr.token, `/separations/${lead.body.id}/complete`, { force: true });
    expect(done.body.error.code).toBe("HAS_ACTIVE_REPORTS");
    expect((await employeeRow(manager.employeeId)).status).toBe("ON_NOTICE");
  });
});

describe("letters", () => {
  it("are built from the employee's record, can be reworded by an administrator, and are for HR only", async () => {
    const hr = await person({ grants: HR });
    const w = await person();
    const names = (await get(hr.token, "/letters/templates")).body.items.map((t: { key: string }) => t.key);
    expect(names).toEqual(["OFFER", "APPOINTMENT", "CONFIRMATION", "EXPERIENCE", "RELIEVING"]);
    const letter = await get(hr.token, `/letters/employees/${w.employeeId}/CONFIRMATION`);
    expect(letter.status).toBe(200);
    expect(letter.body).toMatchObject({ key: "CONFIRMATION", title: "Confirmation letter" });
    const text = letter.body.paragraphs.join("\n");
    expect(text).toContain("Nurse");
    expect(text).not.toContain("{{");
    expect((await get(w.token, `/letters/employees/${w.employeeId}/OFFER`)).status).toBe(403);
    expect((await get(hr.token, `/letters/employees/${w.employeeId}/NOPE`)).status).toBe(422);

    expect((await put(hr.token, "/letters/templates/OFFER", { body: "Dear {{employee_name}}, welcome to the team and the work ahead." })).status).toBe(200);
    const bad = await put(admin, "/letters/templates/OFFER", { body: "Dear {{employee_name}}, your salary is {{salary}} a month, welcome." });
    expect(bad.body.error.code).toBe("UNKNOWN_PLACEHOLDER");
    const saved = await put(admin, "/letters/templates/OFFER", { body: "Dear {{employee_name}},\n\nWelcome to {{company_name}}, {{designation}}.\n\nHR" });
    expect(saved.body).toMatchObject({ key: "OFFER", isCustom: true });
    const offer = await get(hr.token, `/letters/employees/${w.employeeId}/OFFER`);
    expect(offer.body.paragraphs[0]).toBe(`Dear ${w.employeeId ? offer.body.employee.name : ""},`);
    expect(offer.body.paragraphs).toHaveLength(3);
    const reset = await ctx.http().delete(api("/letters/templates/OFFER")).set(bearer(admin));
    expect(reset.body.isCustom).toBe(false);
  });
});