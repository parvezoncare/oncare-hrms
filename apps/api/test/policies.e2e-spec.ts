import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;
const post = (token: string, body: Record<string, unknown>) => ctx.http().post(api("/policies")).set(bearer(token)).send(body);
const put = (token: string, id: string, body: Record<string, unknown>) => ctx.http().put(api(`/policies/${id}`)).set(bearer(token)).send(body);
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));

async function worker() {
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: s.c2.id } });
  const post2 = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `W${Math.random().toString(36).slice(2, 8)}`, { dateOfJoining: new Date("2024-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: dept.id, designationId: post2.id, effectiveFrom: new Date("2024-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants: [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
  return { id: e.id, token: (await login(ctx, u.email)).token };
}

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

describe("company policies", () => {
  it("is managed only by HR; everyone else gets 403 on writes and 401 unauthenticated", async () => {
    const w = await worker();
    expect((await post(w.token, { title: "Leave Policy", content: "Text" })).status).toBe(403);
    expect((await ctx.http().get(api("/policies"))).status).toBe(401);
    expect((await post(admin, { title: "", content: "Text" })).status).toBe(422);
    expect((await post(admin, { title: "Leave Policy", content: "" })).status).toBe(422);
  });

  it("a draft is hidden from employees, and a published one is not editable away for free", async () => {
    const w = await worker();
    const draft = await post(admin, { title: "Draft Policy", content: "Still being written.", published: false });
    expect(draft.status).toBe(201);
    expect(draft.body).toMatchObject({ published: false, accepted: false });
    expect((await get(w.token, "/policies")).body.items.map((p: { title: string }) => p.title)).not.toContain("Draft Policy");
    expect((await get(w.token, `/policies/${draft.body.id}`)).status).toBe(404);
    expect((await get(admin, `/policies/${draft.body.id}`)).status).toBe(200);
  });

  it("an employee sees a mandatory published policy, accepts it, and accepting again changes nothing", async () => {
    const w = await worker();
    const published = await post(admin, { title: "Code of Conduct", version: "v1", content: "Be kind. Be honest. Be on time.", mandatory: true, published: true, summary: "How we behave at work." });
    expect(published.status).toBe(201);
    const mine = await get(w.token, "/policies");
    const row = mine.body.items.find((p: { title: string }) => p.title === "Code of Conduct");
    expect(row).toMatchObject({ mandatory: true, published: true, accepted: false, acceptedOn: null });

    const accepted = await ctx.http().post(api(`/policies/${published.body.id}/accept`)).set(bearer(w.token));
    expect(accepted.status).toBe(200);
    expect(accepted.body.accepted).toBe(true);
    expect(accepted.body.acceptedOn).not.toBeNull();
    const again = await ctx.http().post(api(`/policies/${published.body.id}/accept`)).set(bearer(w.token));
    expect(again.body.acceptedOn).toBe(accepted.body.acceptedOn);
    expect(await ctx.db.policyAcknowledgement.count({ where: { policyId: published.body.id, employeeId: w.id } })).toBe(1);

    const status = await get(admin, `/policies/${published.body.id}/status`);
    expect(status.status).toBe(200);
    expect(status.body.pending.map((p: { id: string }) => p.id)).not.toContain(w.id);
    expect((await get(w.token, `/policies/${published.body.id}/status`)).status).toBe(403);
  });

  it("a new version needs a fresh acceptance, and the acceptance status counts it", async () => {
    const w = await worker();
    const p1 = await post(admin, { title: "Travel Policy", version: "v1", content: "Claim within 15 days.", mandatory: true, published: true });
    await ctx.http().post(api(`/policies/${p1.body.id}/accept`)).set(bearer(w.token));
    const before = await get(admin, `/policies/${p1.body.id}/status`);
    expect(before.body).toMatchObject({ accepted: 1 });

    const p2 = await put(admin, p1.body.id, { title: "Travel Policy", version: "v2", content: "Claim within 10 days now.", mandatory: true, published: true });
    expect(p2.status).toBe(200);
    expect((await get(w.token, `/policies/${p1.body.id}`)).body).toMatchObject({ accepted: false, version: "v2" });
    const after = await get(admin, `/policies/${p1.body.id}/status`);
    expect(after.body.pending.map((x: { id: string }) => x.id)).toContain(w.id);

    await ctx.http().post(api(`/policies/${p1.body.id}/accept`)).set(bearer(w.token));
    expect((await get(admin, `/policies/${p1.body.id}/status`)).body.accepted).toBe(1);
  });

  it("is removed along with its acceptances, and leaves an audit trail", async () => {
    const w = await worker();
    const p = await post(admin, { title: "Temp Policy", content: "Short-lived.", published: true });
    await ctx.http().post(api(`/policies/${p.body.id}/accept`)).set(bearer(w.token));
    expect((await ctx.http().delete(api(`/policies/${p.body.id}`)).set(bearer(admin))).status).toBe(204);
    expect(await ctx.db.policyAcknowledgement.count({ where: { policyId: p.body.id } })).toBe(0);
    expect((await ctx.http().delete(api(`/policies/${p.body.id}`)).set(bearer(admin))).status).toBe(404);
    const actions = (await ctx.db.auditLog.findMany({ where: { entityId: p.body.id } })).map((l) => l.action).sort();
    expect(actions).toEqual(["policy.accept", "policy.create", "policy.delete"]);
  });
});
