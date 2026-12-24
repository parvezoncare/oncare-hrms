import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;
interface Person {
  employeeId: string;
  userId: string;
  token: string;
}
let seq = 0;
type Grant = { roleKey: string; scopeType: "ORGANIZATION" | "TEAM" | "SELF" };
const EMPLOYEE: Grant[] = [{ roleKey: "EMPLOYEE", scopeType: "SELF" }];
async function person(managerId: string | null = null, grants: Grant[] = EMPLOYEE): Promise<Person> {
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: s.c2.id } });
  const post = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `R${++seq}`, { dateOfJoining: new Date("2020-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: dept.id, designationId: post.id, reportingManagerId: managerId, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants });
  return { employeeId: e.id, userId: u.id, token: (await login(ctx, u.email)).token };
}
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);
const put = (token: string, path: string, body: Record<string, unknown>) => ctx.http().put(api(path)).set(bearer(token)).send(body);
const del = (token: string, path: string) => ctx.http().delete(api(path)).set(bearer(token));

let hr: Person;
let boss: Person;
let worker: Person;
let peer: Person;
let loner: Person;
let cycleId: string;
let reviewId: string;
let goalIds: string[] = [];

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Nurse" } });
  hr = await person(null, [{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }, ...EMPLOYEE]);
  boss = await person(null, [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }, ...EMPLOYEE]);
  worker = await person(boss.employeeId);
  peer = await person(boss.employeeId);
  loner = await person(null);
});
afterAll(async () => {
  await ctx.close();
});

const goal = (title: string, weight: number, progress = 0) => ({ title, description: "Details", weight, progress });

describe("review cycles", () => {
  it("are set up and started by HR only", async () => {
    expect((await get(worker.token, "/performance/cycles")).status).toBe(403);
    expect((await post(worker.token, "/performance/cycles", { name: "X", startDate: "2025-04-01", endDate: "2026-03-31" })).status).toBe(403);
    expect((await post(hr.token, "/performance/cycles", { name: "Annual", startDate: "2026-03-31", endDate: "2025-04-01" })).status).toBe(422);
    const made = await post(hr.token, "/performance/cycles", { name: "Annual review 2025-26", startDate: "2025-04-01", endDate: "2026-03-31" });
    expect(made.status).toBe(201);
    cycleId = made.body.id;
    expect(made.body).toMatchObject({ status: "DRAFT", resultsReleased: false, counts: { total: 0 } });
    expect((await put(hr.token, `/performance/cycles/${cycleId}`, { name: "Annual review FY26", startDate: "2025-04-01", endDate: "2026-03-31" })).body.name).toBe("Annual review FY26");
    // Nobody sees a review before the cycle starts.
    expect((await get(worker.token, "/performance/me")).body.items).toEqual([]);
  });

  it("start by giving every active person a review, with their reporting manager", async () => {
    expect((await post(worker.token, `/performance/cycles/${cycleId}/launch`)).status).toBe(403);
    const launched = await post(hr.token, `/performance/cycles/${cycleId}/launch`);
    expect(launched.status).toBe(200);
    expect(launched.body.status).toBe("ACTIVE");
    expect(launched.body.counts.selfPending).toBeGreaterThanOrEqual(5);
    expect(launched.body.counts.total).toBe(launched.body.counts.selfPending);
    expect((await post(hr.token, `/performance/cycles/${cycleId}/launch`)).body.error.code).toBe("CYCLE_STARTED");
    expect((await put(hr.token, `/performance/cycles/${cycleId}`, { name: "Again", startDate: "2025-04-01", endDate: "2026-03-31" })).status).toBe(409);
    expect((await del(hr.token, `/performance/cycles/${cycleId}`)).status).toBe(409);

    const mine = await get(worker.token, "/performance/me");
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0]).toMatchObject({ status: "SELF_PENDING", manager: expect.any(String), goals: 0 });
    reviewId = mine.body.items[0].id;
    expect((await get(worker.token, `/notifications`)).body.items[0].title).toContain("set your goals");
  });
});

describe("goals and the self review", () => {
  it("keeps weights to 100% and checks them before the review is submitted", async () => {
    expect((await post(worker.token, `/performance/reviews/${reviewId}/goals`, goal("", 50))).status).toBe(422);
    expect((await post(worker.token, `/performance/reviews/${reviewId}/goals`, goal("Too big", 101))).status).toBe(422);
    const a = await post(worker.token, `/performance/reviews/${reviewId}/goals`, goal("Cut waiting time", 60));
    expect(a.status).toBe(201);
    const b = await post(worker.token, `/performance/reviews/${reviewId}/goals`, goal("Train two juniors", 30, 20));
    expect((await post(worker.token, `/performance/reviews/${reviewId}/goals`, goal("Over", 20))).body.error.code).toBe("WEIGHT_OVER");
    goalIds = b.body.goals.map((g: { id: string }) => g.id);
    expect(b.body.totalWeight).toBe(90);

    const rate = (n: number) => ({ goals: goalIds.map((id) => ({ id, selfRating: n, selfComment: "Done" })), comment: "Good year" });
    expect((await post(worker.token, `/performance/reviews/${reviewId}/self`, rate(4))).body.error.code).toBe("WEIGHT_NOT_100");
    const c = await post(worker.token, `/performance/reviews/${reviewId}/goals`, goal("Update the handbook", 10));
    goalIds = c.body.goals.map((g: { id: string }) => g.id);
    expect(c.body.totalWeight).toBe(100);

    // The weight of a goal can still be changed while goals are open, within the total.
    expect((await put(worker.token, `/performance/goals/${goalIds[2]}`, goal("Update the handbook", 15))).body.error.code).toBe("WEIGHT_OVER");
    expect((await put(worker.token, `/performance/goals/${goalIds[1]}`, goal("Train two juniors", 30, 50))).body.goals[1].progress).toBe(50);

    // Somebody else's review is not there to read or change.
    expect((await get(peer.token, `/performance/reviews/${reviewId}`)).status).toBe(404);
    expect((await put(peer.token, `/performance/goals/${goalIds[0]}`, goal("Hijack", 60))).status).toBe(404);
    expect((await post(boss.token, `/performance/reviews/${reviewId}/self`, rate(5))).status).toBe(403);

    expect((await post(worker.token, `/performance/reviews/${reviewId}/self`, { goals: goalIds.map((id) => ({ id, selfRating: 7 })) })).status).toBe(422);
    expect((await post(worker.token, `/performance/reviews/${reviewId}/self`, { goals: goalIds.slice(0, 2).map((id) => ({ id, selfRating: 4 })) })).body.error.code).toBe("GOALS_CHANGED");
    const done = await post(worker.token, `/performance/reviews/${reviewId}/self`, rate(4));
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: "MANAGER_PENDING", selfComment: "Good year", can: { editGoals: false, submitSelf: false, submitManager: false } });
    expect((await post(worker.token, `/performance/reviews/${reviewId}/self`, rate(4))).body.error.code).toBe("ALREADY_SUBMITTED");
    expect((await post(worker.token, `/performance/reviews/${reviewId}/goals`, goal("Late", 1))).body.error.code).toBe("GOALS_LOCKED");
    expect((await del(worker.token, `/performance/goals/${goalIds[0]}`)).status).toBe(409);
    expect((await get(boss.token, "/notifications")).body.items[0].title).toContain("submitted their self review");
  });
});

describe("the manager's review and the result", () => {
  it("is done by the reporting manager (or HR), and the final rating counts goals by weight", async () => {
    const team = await get(boss.token, "/performance/team");
    expect(team.body.items.map((i: { id: string }) => i.id)).toContain(reviewId);
    expect(team.body.items[0].status).toBe("MANAGER_PENDING");
    const rate = (r: number[]) => ({ goals: goalIds.map((id, i) => ({ id, managerRating: r[i], managerComment: "Noted" })), rating: 4, comment: "A strong year." });

    expect((await post(worker.token, `/performance/reviews/${reviewId}/manager`, rate([5, 3, 4]))).status).toBe(403);
    expect((await post(peer.token, `/performance/reviews/${reviewId}/manager`, rate([5, 3, 4]))).status).toBe(404);
    expect((await post(boss.token, `/performance/reviews/${reviewId}/manager`, { ...rate([5, 3, 4]), comment: "" })).status).toBe(422);
    expect((await post(boss.token, `/performance/reviews/${reviewId}/manager`, { ...rate([5, 3, 4]), goals: [] })).status).toBe(422);
    const done = await post(boss.token, `/performance/reviews/${reviewId}/manager`, rate([5, 3, 4]));
    expect(done.status).toBe(200);
    // weights 60, 30, 10 -> (300 + 90 + 40) / 100
    expect(done.body).toMatchObject({ status: "COMPLETED", managerRating: 4, finalRating: 4.3 });
    expect((await post(boss.token, `/performance/reviews/${reviewId}/manager`, rate([5, 3, 4]))).body.error.code).toBe("NOT_READY");

    // The employee does not see the manager's side until HR releases it.
    const hidden = await get(worker.token, `/performance/reviews/${reviewId}`);
    expect(hidden.body).toMatchObject({ status: "COMPLETED", managerSideVisible: false, managerRating: null, managerComment: null, finalRating: null });
    expect(hidden.body.goals.every((g: { managerRating: number | null }) => g.managerRating === null)).toBe(true);
    expect(hidden.body.goals[0].selfRating).toBe(4);
    expect((await get(worker.token, "/performance/me")).body.items[0]).toMatchObject({ managerRating: null, finalRating: null });
    expect((await get(hr.token, `/performance/reviews/${reviewId}`)).body).toMatchObject({ finalRating: 4.3, managerSideVisible: true });

    // HR sees progress for the whole cycle.
    const cycleList = await get(hr.token, `/performance/cycles/${cycleId}/reviews?status=COMPLETED`);
    expect(cycleList.body.items.map((i: { id: string }) => i.id)).toEqual([reviewId]);
    expect((await get(hr.token, `/performance/cycles/${cycleId}/reviews?search=zzzz`)).body.items).toEqual([]);
    expect((await get(worker.token, `/performance/cycles/${cycleId}/reviews`)).status).toBe(403);

    const released = await post(hr.token, `/performance/cycles/${cycleId}/release`);
    expect(released.body.resultsReleased).toBe(true);
    expect((await post(hr.token, `/performance/cycles/${cycleId}/release`)).body.error.code).toBe("ALREADY_RELEASED");
    const seen = await get(worker.token, `/performance/reviews/${reviewId}`);
    expect(seen.body).toMatchObject({ managerSideVisible: true, managerRating: 4, finalRating: 4.3, managerComment: "A strong year." });
    expect(seen.body.goals.map((g: { managerRating: number }) => g.managerRating)).toEqual([5, 3, 4]);
    expect((await get(worker.token, "/notifications")).body.items[0].title).toContain("result is ready");
  });

  it("sends a person with no manager to HR, never lets anyone review themselves, and lets HR reopen a review", async () => {
    const mine = await get(loner.token, "/performance/me");
    const id = mine.body.items[0].id;
    expect(mine.body.items[0].manager).toBeNull();
    const g = await post(loner.token, `/performance/reviews/${id}/goals`, goal("One goal", 100));
    const gid = g.body.goals[0].id;
    expect((await post(loner.token, `/performance/reviews/${id}/self`, { goals: [{ id: gid, selfRating: 3 }] })).status).toBe(200);
    expect((await post(loner.token, `/performance/reviews/${id}/manager`, { goals: [{ id: gid, managerRating: 5 }], rating: 5, comment: "Me" })).status).toBe(403);
    const byHr = await post(hr.token, `/performance/reviews/${id}/manager`, { goals: [{ id: gid, managerRating: 3 }], rating: 3, comment: "Fine." });
    expect(byHr.body).toMatchObject({ status: "COMPLETED", finalRating: 3 });
    expect((await post(worker.token, `/performance/reviews/${id}/reopen`)).status).toBe(403);
    const reopened = await post(hr.token, `/performance/reviews/${id}/reopen`);
    expect(reopened.body).toMatchObject({ status: "MANAGER_PENDING", finalRating: null });
  });

  it("stops all changes once the cycle is closed", async () => {
    expect((await post(boss.token, `/performance/cycles/${cycleId}/close`)).status).toBe(403);
    const closed = await post(hr.token, `/performance/cycles/${cycleId}/close`);
    expect(closed.body.status).toBe("CLOSED");
    expect((await post(hr.token, `/performance/cycles/${cycleId}/close`)).body.error.code).toBe("CYCLE_NOT_ACTIVE");
    const peerReview = (await get(peer.token, "/performance/me")).body.items[0];
    expect((await post(peer.token, `/performance/reviews/${peerReview.id}/goals`, goal("Late goal", 100))).body.error.code).toBe("CYCLE_NOT_ACTIVE");
    expect((await get(admin, "/performance/cycles")).status).toBe(200);
  });
});
