import { istDateKey, weekdayOf } from "@peopleos/business-rules";
import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const monday = (weeks: number) => {
  let d = addDays(istDateKey(new Date()), weeks * 7);
  while (weekdayOf(d) !== 1) d = addDays(d, 1);
  return d;
};
interface Person {
  employeeId: string;
  userId: string;
  token: string;
}
let seq = 0;
const BOSS = [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" as const }, { roleKey: "EMPLOYEE", scopeType: "SELF" as const }];
async function person(opts: { managerId?: string; grants?: { roleKey: string; scopeType: "ORGANIZATION" | "CENTRE" | "TEAM" | "SELF"; centreId?: string }[] } = {}): Promise<Person> {
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: s.c2.id } });
  const post = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `F${++seq}`, { dateOfJoining: new Date("2020-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: dept.id, designationId: post.id, reportingManagerId: opts.managerId ?? null, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants: opts.grants ?? [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
  return { employeeId: e.id, userId: u.id, token: (await login(ctx, u.email)).token };
}
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const put = (token: string, path: string, body: Record<string, unknown>) => ctx.http().put(api(path)).set(bearer(token)).send(body);
const decide = (token: string, id: string, decision: "APPROVE" | "REJECT" = "APPROVE") => post(token, `/leave/requests/${id}/decision`, { decision, note: "ok" });
let leaveTypeId: string;
const apply = (token: string, from: string, to = from) => post(token, "/leave/requests", { leaveTypeId, fromDate: from, toDate: to, reason: "Family function" });
const inbox = async (token: string) => (await get(token, "/approvals?status=PENDING")).body.items.map((i: { id: string }) => i.id) as string[];
const flow = (kind: string, steps: Record<string, unknown>[]) => put(admin, `/approval-flows/${kind}`, { steps });

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Nurse" } });
  // The leave year starts far from today so date maths here never straddles it.
  await ctx.db.organization.update({ where: { id: ctx.orgId }, data: { fiscalYearStartMonth: ((new Date().getUTCMonth() + 6) % 12) + 1 } });
  const t = await post(admin, "/leave-types", { code: "FLW", name: "Flow leave", daysPerYear: 20, accrual: "YEARLY" });
  leaveTypeId = t.body.id;
});
afterAll(async () => {
  await ctx.close();
});

describe("notifications", () => {
  it("tell the manager a request is waiting and the employee how it went, and belong to their owner only", async () => {
    const boss = await person({ grants: BOSS });
    const w = await person({ managerId: boss.employeeId });
    const req = await apply(w.token, monday(2));
    expect(req.status).toBe(201);
    expect(req.body.approval).toMatchObject({ step: 0, steps: [{ label: "Reporting manager" }], trail: [] });

    const waiting = await get(boss.token, "/notifications");
    expect(waiting.body.items[0]).toMatchObject({ kind: "approval.waiting", read: false, link: "/approvals" });
    expect(waiting.body.items[0].title).toContain("is waiting for you");
    expect((await get(boss.token, "/notifications/unread-count")).body.unread).toBe(1);
    expect((await get(w.token, "/notifications")).body.total).toBe(0);
    expect(ctx.outbox.some((m) => m.subject.includes("is waiting for you"))).toBe(true);

    expect((await decide(boss.token, req.body.id)).body.status).toBe("APPROVED");
    const done = await get(w.token, "/notifications");
    expect(done.body.items[0]).toMatchObject({ kind: "approval.decided", link: "/leave" });
    expect(done.body.items[0].title).toContain("approved");

    // Only the owner can mark a notification read.
    expect((await post(w.token, `/notifications/${waiting.body.items[0].id}/read`)).status).toBe(404);
    expect((await post(boss.token, `/notifications/${waiting.body.items[0].id}/read`)).status).toBe(200);
    expect((await get(boss.token, "/notifications/unread-count")).body.unread).toBe(0);
    expect((await post(w.token, "/notifications/read-all")).status).toBe(200);
    expect((await get(w.token, "/notifications/unread-count")).body.unread).toBe(0);
    expect((await get(w.token, "/notifications?unread=true")).body.total).toBe(0);
    expect((await ctx.http().get(api("/notifications"))).status).toBe(401);
  });
});

describe("approval flows", () => {
  it("are set by administrators, and refuse roles that cannot approve", async () => {
    const worker = await person();
    expect((await get(admin, "/approval-flows")).body.items).toHaveLength(5);
    expect((await get(admin, "/approval-flows")).body.items[0]).toMatchObject({ kind: "LEAVE", isDefault: true, steps: [{ approver: "MANAGER" }] });
    expect((await put(worker.token, "/approval-flows/LEAVE", { steps: [] })).status).toBe(403);
    expect((await flow("LEAVE", [{ approver: "ROLE", roleKey: "EMPLOYEE" }])).body.error.code).toBe("ROLE_CANNOT_APPROVE");
    expect((await flow("LEAVE", [{ approver: "ROLE" }])).status).toBe(422);
    expect((await flow("LEAVE", [{ approver: "MANAGER", minDays: 2 }])).status).toBe(422);
    expect((await flow("NOPE", [])).status).toBe(422);
    const saved = await flow("LEAVE", [{ approver: "MANAGER" }, { approver: "ROLE", roleKey: "HR_ADMIN", minDays: 3 }]);
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ kind: "LEAVE", isDefault: false });
    expect(await ctx.db.auditLog.count({ where: { action: "approval_flow.update" } })).toBe(1);
    await flow("LEAVE", []);
    expect((await get(admin, "/approval-flows")).body.items[0].isDefault).toBe(true);
  });

  it("pass a request from the manager to a role, one step at a time, and only count the leave at the end", async () => {
    const boss = await person({ grants: BOSS });
    const hr = await person({ grants: [{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }] });
    const w = await person({ managerId: boss.employeeId });
    await flow("LEAVE", [{ approver: "MANAGER" }, { approver: "ROLE", roleKey: "HR_ADMIN" }]);
    const day = monday(3);
    const req = await apply(w.token, day);
    expect(req.body.approval.steps.map((x: { label: string }) => x.label)).toEqual(["Reporting manager", "HR Admin"]);

    // Step 1: only the manager sees it, and the person who asked hears nothing yet.
    expect(await inbox(boss.token)).toContain(req.body.id);
    expect(await inbox(hr.token)).not.toContain(req.body.id);
    expect((await decide(hr.token, req.body.id)).status).toBe(404);
    const first = await decide(boss.token, req.body.id);
    expect(first.body).toMatchObject({ status: "PENDING", approval: { step: 1, trail: [{ step: 0, decision: "APPROVE" }] } });
    expect(await ctx.db.leaveLedger.count({ where: { requestId: req.body.id } })).toBe(0);
    expect((await get(w.token, "/notifications")).body.items.some((n: { kind: string }) => n.kind === "approval.decided")).toBe(false);

    // Step 2: it moves to HR, away from the manager.
    expect(await inbox(boss.token)).not.toContain(req.body.id);
    expect(await inbox(hr.token)).toContain(req.body.id);
    expect((await get(hr.token, "/notifications")).body.items.some((n: { title: string }) => n.title.includes("is waiting for you"))).toBe(true);
    expect((await decide(boss.token, req.body.id)).status).toBe(404);
    const last = await decide(hr.token, req.body.id);
    expect(last.body).toMatchObject({ status: "APPROVED", approval: { step: 1, trail: [{ step: 0 }, { step: 1 }] } });
    expect(await ctx.db.leaveLedger.count({ where: { requestId: req.body.id, kind: "USED" } })).toBe(1);
    expect((await get(w.token, "/notifications")).body.items[0].kind).toBe("approval.decided");
    await flow("LEAVE", []);
  });

  it("can stop at any step with a rejection, and apply a step only to longer requests", async () => {
    const boss = await person({ grants: BOSS });
    const hr = await person({ grants: [{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }] });
    const w = await person({ managerId: boss.employeeId });
    await flow("LEAVE", [{ approver: "MANAGER" }, { approver: "ROLE", roleKey: "HR_ADMIN", minDays: 3 }]);
    const short = await apply(w.token, monday(4));
    expect(short.body.approval.steps).toHaveLength(1);
    const long = await apply(w.token, monday(5), addDays(monday(5), 2));
    expect(long.body.approval.steps).toHaveLength(2);
    await decide(boss.token, long.body.id);
    expect((await decide(hr.token, long.body.id, "REJECT")).body).toMatchObject({ status: "REJECTED", approval: { trail: [{ decision: "APPROVE" }, { decision: "REJECT" }] } });
    expect(await ctx.db.leaveLedger.count({ where: { requestId: long.body.id } })).toBe(0);
    // A request keeps the steps it was made with, even after the flow changes.
    const kept = await apply(w.token, monday(6), addDays(monday(6), 3));
    await flow("LEAVE", []);
    expect((await get(w.token, "/leave/me/requests")).body.items.find((r: { id: string }) => r.id === kept.body.id).approval.steps).toHaveLength(2);
  });

  it("can go through the manager's manager", async () => {
    const top = await person({ grants: BOSS });
    const mid = await person({ managerId: top.employeeId, grants: BOSS });
    const w = await person({ managerId: mid.employeeId });
    const alone = await person({ managerId: top.employeeId });
    await flow("LEAVE", [{ approver: "MANAGER" }, { approver: "SKIP_LEVEL" }]);
    const req = await apply(w.token, monday(7));
    expect(req.body.approval.steps.map((x: { label: string }) => x.label)).toEqual(["Reporting manager", "Manager's manager"]);
    // Someone whose manager has no manager has nobody to skip to, so the step is left out.
    expect((await apply(alone.token, monday(7))).body.approval.steps).toHaveLength(1);
    await decide(mid.token, req.body.id);
    expect(await inbox(mid.token)).not.toContain(req.body.id);
    expect(await inbox(top.token)).toContain(req.body.id);
    expect((await decide(top.token, req.body.id)).body.status).toBe("APPROVED");
    await flow("LEAVE", []);
  });

  it("apply to attendance corrections too", async () => {
    const boss = await person({ grants: [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }, { roleKey: "EMPLOYEE", scopeType: "SELF" }] });
    const hr = await person({ grants: [{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }] });
    const w = await person({ managerId: boss.employeeId });
    await flow("REGULARIZATION", [{ approver: "MANAGER" }, { approver: "ROLE", roleKey: "HR_ADMIN" }]);
    const date = addDays(istDateKey(new Date()), -2);
    const req = await post(w.token, "/attendance/regularizations", { date, status: "PRESENT", reason: "Forgot to punch" });
    expect(req.status).toBe(201);
    expect(req.body.approval.steps).toHaveLength(2);
    const step1 = await post(boss.token, `/attendance/regularizations/${req.body.id}/decision`, { decision: "APPROVE" });
    expect(step1.body).toMatchObject({ status: "PENDING", approval: { step: 1 } });
    expect(await ctx.db.attendanceDay.count({ where: { employeeId: w.employeeId, date } })).toBe(0);
    const step2 = await post(hr.token, `/attendance/regularizations/${req.body.id}/decision`, { decision: "APPROVE" });
    expect(step2.body.status).toBe("APPROVED");
    expect(await ctx.db.attendanceDay.count({ where: { employeeId: w.employeeId, date } })).toBe(1);
    await flow("REGULARIZATION", []);
  });
});