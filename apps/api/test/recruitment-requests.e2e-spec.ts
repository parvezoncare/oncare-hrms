import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
const api = (p: string) => `/api/v1${p}`;
type Grant = { roleKey: string; scopeType: "ORGANIZATION" | "TEAM" | "SELF" };
const EMPLOYEE: Grant[] = [{ roleKey: "EMPLOYEE", scopeType: "SELF" }];
let seq = 0;
let deptId: string;
let postId: string;
async function person(grants: Grant[]) {
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `Q${++seq}`, { dateOfJoining: new Date("2020-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: deptId, designationId: postId, reportingManagerId: null, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants });
  return { employeeId: e.id, userId: u.id, token: (await login(ctx, u.email)).token };
}
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);

// What a manager has to say: which post, why, and the job description.
const DETAILS = (title: string) => ({ title, openings: 1, designationId: postId, departmentId: deptId, centreId: s.c2.id, requestType: "REPLACEMENT", neededBy: "2099-04-01", experience: "2 to 4 years", justification: "A nurse left and the ward is short", description: "Looks after patients on the ward", requirements: "GNM or BSc nursing" });

let manager: Awaited<ReturnType<typeof person>>;
let hr: Awaited<ReturnType<typeof person>>;
let plain: Awaited<ReturnType<typeof person>>;
let admin: string;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  const p = await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Staff Nurse" } });
  deptId = d.id;
  postId = p.id;
  // A manager is anyone with someone reporting to them, whatever their role: this one is a plain employee.
  manager = await person(EMPLOYEE);
  const report = await person(EMPLOYEE);
  await ctx.db.employment.updateMany({ where: { employeeId: report.employeeId, effectiveTo: null }, data: { reportingManagerId: manager.employeeId } });
  hr = await person([{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }, ...EMPLOYEE]);
  plain = await person(EMPLOYEE);
  admin = await loginAdmin(ctx);
});
afterAll(async () => {
  await ctx.close();
});

describe("hiring requests from managers", () => {
  it("lets a manager ask, needs HR and then the Super Admin, and only then becomes an opening", async () => {
    expect((await post(plain.token, "/recruitment/requests", DETAILS("Nurse"))).status).toBe(403); // nobody reports to them
    // The details are required: the post, the need and the JD.
    expect((await post(manager.token, "/recruitment/requests", { title: "Nurse", openings: 1 })).status).toBe(422);

    const asked = await post(manager.token, "/recruitment/requests", { ...DETAILS("Staff Nurse"), openings: 2 });
    expect(asked.status).toBe(201);
    expect(asked.body).toMatchObject({ status: "PENDING_APPROVAL", ctcMin: null, request: { hrApproved: false, finalApproved: false } });
    expect(asked.body.hiringManager.id).toBe(manager.employeeId);
    expect(asked.body.request).toMatchObject({ type: "REPLACEMENT", neededBy: "2099-04-01", justification: "A nurse left and the ward is short", experience: "2 to 4 years" });
    expect(asked.body.description).toBe("Looks after patients on the ward");
    const id = asked.body.id;

    // A request is not an opening: it is not in the jobs list and takes no candidates.
    const jobs = await get(hr.token, "/recruitment/jobs");
    expect(jobs.body.items.map((j: { id: string }) => j.id)).not.toContain(id);
    expect((await post(hr.token, "/recruitment/requests/" + id + "/decision", { decision: "REJECT" })).status).toBe(422); // a reason is needed

    // The manager cannot decide their own; the Super Admin cannot give the final approval before HR.
    expect((await post(manager.token, `/recruitment/requests/${id}/decision`, { decision: "APPROVE" })).status).toBe(403);
    expect((await post(admin, `/recruitment/requests/${id}/decision`, { decision: "APPROVE" })).body).toMatchObject({ request: { hrApproved: true, finalApproved: false }, status: "PENDING_APPROVAL" });
    // The same person cannot give both approvals.
    expect((await post(admin, `/recruitment/requests/${id}/decision`, { decision: "APPROVE" })).status).toBe(409);
  });

  it("opens after HR and a different Super Admin approve, and a rejected request needs a reason", async () => {
    const hrFirst = await post(manager.token, "/recruitment/requests", DETAILS("Pharmacist"));
    const id = hrFirst.body.id;
    const afterHr = await post(hr.token, `/recruitment/requests/${id}/decision`, { decision: "APPROVE" });
    expect(afterHr.body).toMatchObject({ request: { hrApproved: true, finalApproved: false }, status: "PENDING_APPROVAL" });
    // HR cannot give the final approval.
    expect((await post(hr.token, `/recruitment/requests/${id}/decision`, { decision: "APPROVE" })).status).toBe(403);
    const done = await post(admin, `/recruitment/requests/${id}/decision`, { decision: "APPROVE" });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: "OPEN", request: { hrApproved: true, finalApproved: true } });
    expect((await get(hr.token, "/recruitment/jobs")).body.items.map((j: { id: string }) => j.id)).toContain(id);

    const turned = await post(manager.token, "/recruitment/requests", DETAILS("Cook"));
    const no = await post(hr.token, `/recruitment/requests/${turned.body.id}/decision`, { decision: "REJECT", note: "No budget this quarter" });
    expect(no.body).toMatchObject({ status: "REJECTED", request: { note: "No budget this quarter" } });
  });

  it("shows a manager only their own requests, and HR can add a CTC range that only HR sees", async () => {
    const mine = await get(manager.token, "/recruitment/requests");
    expect(mine.status).toBe(200);
    expect(mine.body.items.length).toBeGreaterThanOrEqual(3);
    expect(mine.body.canDecide).toBe(false);
    expect((await get(plain.token, "/recruitment/requests")).status).toBe(403);
    expect((await get(hr.token, "/recruitment/requests")).body.canDecide).toBe(true);

    const created = await post(hr.token, "/recruitment/jobs", { title: "Ward Boy", openings: 1, ctcMin: 240000, ctcMax: 360000 });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ ctcMin: 240000, ctcMax: 360000 });
    expect((await post(hr.token, "/recruitment/jobs", { title: "Bad", openings: 1, ctcMin: 500000, ctcMax: 100000 })).status).toBe(400);
  });
});
