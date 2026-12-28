import { istDateKey } from "@peopleos/business-rules";
import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
const api = (p: string) => `/api/v1${p}`;
interface Person {
  employeeId: string;
  userId: string;
  token: string;
}
let seq = 0;
type Grant = { roleKey: string; scopeType: "ORGANIZATION" | "TEAM" | "SELF" };
const EMPLOYEE: Grant[] = [{ roleKey: "EMPLOYEE", scopeType: "SELF" }];
let deptId: string;
let postId: string;
async function person(grants: Grant[] = EMPLOYEE, over: { managerId?: string | null; joined?: Date } = {}): Promise<Person> {
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `B${++seq}`, { dateOfJoining: over.joined ?? new Date("2020-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: deptId, designationId: postId, reportingManagerId: over.managerId ?? null, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants });
  return { employeeId: e.id, userId: u.id, token: (await login(ctx, u.email)).token };
}
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);
const put = (token: string, path: string, body: Record<string, unknown>) => ctx.http().put(api(path)).set(bearer(token)).send(body);
const patch = (token: string, path: string, body: Record<string, unknown>) => ctx.http().patch(api(path)).set(bearer(token)).send(body);
const del = (token: string, path: string) => ctx.http().delete(api(path)).set(bearer(token));

let hr: Person;
let boss: Person;
let newbie: Person;
let other: Person;
let templateId: string;
let onboardingId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  const p = await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Staff Nurse" } });
  deptId = d.id;
  postId = p.id;
  hr = await person([{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }, ...EMPLOYEE]);
  boss = await person([{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }, ...EMPLOYEE]);
  newbie = await person(EMPLOYEE, { managerId: boss.employeeId, joined: new Date(`${istDateKey(new Date())}T00:00:00Z`) });
  other = await person();
});
afterAll(async () => {
  await ctx.close();
});

const task = (title: string, assignee: string, dueDays = 1) => ({ title, description: "Do it", assignee, dueDays });

describe("onboarding checklists", () => {
  it("start with a standard checklist, which HR can change, copy and switch off", async () => {
    expect((await get(other.token, "/onboarding/templates")).status).toBe(403);
    const list = await get(hr.token, "/onboarding/templates");
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ name: "Standard onboarding", isActive: true });
    expect(list.body.items[0].tasks.length).toBeGreaterThanOrEqual(8);
    templateId = list.body.items[0].id;

    expect((await post(hr.token, "/onboarding/templates", { name: "Empty", tasks: [] })).status).toBe(422);
    expect((await post(hr.token, "/onboarding/templates", { name: "Bad", tasks: [task("x", "NOBODY")] })).status).toBe(422);
    const made = await post(hr.token, "/onboarding/templates", { name: "Doctors", tasks: [task("Register with the medical council", "HR", 7), task("Meet the ward team", "MANAGER", 1)] });
    expect(made.status).toBe(201);
    expect((await post(hr.token, "/onboarding/templates", { name: "Doctors", tasks: [task("x", "HR")] })).body.error.code).toBe("TEMPLATE_EXISTS");
    const key = made.body.tasks[0].key;
    const edited = await put(hr.token, `/onboarding/templates/${made.body.id}`, { name: "Doctors", tasks: [task("Register with the medical council", "HR", 10), task("Meet the ward team", "MANAGER", 1), task("Sign the NDA", "EMPLOYEE", 2)] });
    expect(edited.body.tasks).toHaveLength(3);
    expect(edited.body.tasks[0]).toMatchObject({ key, dueDays: 10 });
    expect((await patch(hr.token, `/onboarding/templates/${made.body.id}/active`, { isActive: false })).body.isActive).toBe(false);
  });

  it("are started for a new joiner, once, from an active checklist", async () => {
    const cands = await get(hr.token, "/onboarding/candidates");
    expect(cands.body.items.map((c: { id: string }) => c.id)).toEqual([newbie.employeeId]);
    const inactive = (await get(hr.token, "/onboarding/templates")).body.items.find((t: { name: string }) => t.name === "Doctors");
    expect((await post(hr.token, "/onboarding", { employeeId: newbie.employeeId, templateId: inactive.id })).body.error.code).toBe("TEMPLATE_NOT_AVAILABLE");
    expect((await post(other.token, "/onboarding", { employeeId: newbie.employeeId, templateId })).status).toBe(403);

    const started = await post(hr.token, "/onboarding", { employeeId: newbie.employeeId, templateId });
    expect(started.status).toBe(201);
    onboardingId = started.body.id;
    expect(started.body).toMatchObject({ status: "IN_PROGRESS", templateName: "Standard onboarding", employee: { id: newbie.employeeId, designation: "Staff Nurse" }, canManage: true });
    expect(started.body.progress).toMatchObject({ done: 0, total: started.body.tasks.length });
    const first = started.body.tasks.find((t: { assignee: string }) => t.assignee === "EMPLOYEE");
    expect(first.dueDate >= started.body.joiningDate).toBe(true);
    expect((await post(hr.token, "/onboarding", { employeeId: newbie.employeeId, templateId })).body.error.code).toBe("ALREADY_STARTED");
    expect((await get(hr.token, "/onboarding/candidates")).body.items).toEqual([]);
    expect((await get(newbie.token, "/notifications")).body.items[0].title).toContain("onboarding checklist");
    expect((await get(boss.token, "/notifications")).body.items[0].title).toContain("is joining your team");
  });

  it("show each person their own tasks, and nobody else's", async () => {
    const mine = await get(newbie.token, "/onboarding/me");
    expect(mine.body.item.id).toBe(onboardingId);
    const toggles = mine.body.item.tasks.filter((t: { canToggle: boolean }) => t.canToggle).map((t: { assignee: string }) => t.assignee);
    expect(new Set(toggles)).toEqual(new Set(["EMPLOYEE"]));
    expect((await get(other.token, "/onboarding/me")).body.item).toBeNull();

    const team = await get(boss.token, "/onboarding/team");
    expect(team.body.items.map((i: { id: string }) => i.id)).toEqual([onboardingId]);
    const asBoss = await get(boss.token, `/onboarding/${onboardingId}`);
    expect(new Set(asBoss.body.tasks.filter((t: { canToggle: boolean }) => t.canToggle).map((t: { assignee: string }) => t.assignee))).toEqual(new Set(["MANAGER"]));
    expect((await get(other.token, `/onboarding/${onboardingId}`)).status).toBe(404);
    expect((await get(other.token, "/onboarding")).status).toBe(403);
    expect((await get(hr.token, "/onboarding?status=IN_PROGRESS&search=B")).body.items).toHaveLength(1);
  });

  it("are ticked by the person each task is for, and finish when every task is done", async () => {
    const all = (await get(hr.token, `/onboarding/${onboardingId}`)).body.tasks as { key: string; assignee: string }[];
    const own = all.find((t) => t.assignee === "EMPLOYEE")!;
    const boss1 = all.find((t) => t.assignee === "MANAGER")!;
    const hrTask = all.find((t) => t.assignee === "HR")!;

    expect((await put(newbie.token, `/onboarding/${onboardingId}/tasks/${hrTask.key}`, { done: true })).body.error.code).toBe("NOT_YOUR_TASK");
    expect((await put(boss.token, `/onboarding/${onboardingId}/tasks/${own.key}`, { done: true })).body.error.code).toBe("NOT_YOUR_TASK");
    expect((await put(other.token, `/onboarding/${onboardingId}/tasks/${own.key}`, { done: true })).status).toBe(404);
    const ticked = await put(newbie.token, `/onboarding/${onboardingId}/tasks/${own.key}`, { done: true, note: "Uploaded" });
    expect(ticked.status).toBe(200);
    expect(ticked.body.tasks.find((t: { key: string }) => t.key === own.key)).toMatchObject({ done: true, note: "Uploaded" });
    expect(ticked.body.progress.done).toBe(1);
    expect((await put(boss.token, `/onboarding/${onboardingId}/tasks/${boss1.key}`, { done: true })).body.progress.done).toBe(2);
    expect((await put(newbie.token, `/onboarding/${onboardingId}/tasks/${own.key}`, { done: false })).body.progress.done).toBe(1);

    // HR can tick anything; when the last one is done the checklist completes and HR is told.
    let last: { body: { status: string } } = { body: { status: "" } };
    for (const t of all) last = await put(hr.token, `/onboarding/${onboardingId}/tasks/${t.key}`, { done: true });
    expect(last.body.status).toBe("COMPLETED");
    expect((await get(hr.token, "/notifications")).body.items[0].title).toContain("is complete");
    expect((await put(hr.token, `/onboarding/${onboardingId}/tasks/${own.key}`, { done: false })).body.status).toBe("IN_PROGRESS");
    expect((await put(hr.token, `/onboarding/${onboardingId}/tasks/${all[0]!.key.replace(/.$/, "0")}`, { done: true })).status).toBe(404);
  });

  it("can be removed by HR", async () => {
    expect((await del(newbie.token, `/onboarding/${onboardingId}`)).status).toBe(403);
    expect((await del(hr.token, `/onboarding/${onboardingId}`)).status).toBe(204);
    expect((await get(newbie.token, "/onboarding/me")).body.item).toBeNull();
  });
});
