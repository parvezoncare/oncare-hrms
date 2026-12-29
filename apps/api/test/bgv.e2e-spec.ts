import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const consent = (token: string, employeeId: string) => ctx.http().post(api(`/employees/${employeeId}/bgv/consent`)).set(bearer(token));
function submit(token: string, employeeId: string, fields: Record<string, string>, file?: { buffer: Buffer; filename: string; contentType: string }) {
  let req = ctx.http().post(api(`/employees/${employeeId}/bgv/items`)).set(bearer(token));
  for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
  if (file) req = req.attach("file", file.buffer, { filename: file.filename, contentType: file.contentType });
  return req;
}
const verify = (token: string, employeeId: string, checkType: string, body: Record<string, unknown>) =>
  ctx.http().post(api(`/employees/${employeeId}/bgv/items/${checkType}/verify`)).set(bearer(token)).send(body);
const pdf = Buffer.from("%PDF-1.4 test");

async function worker(over: Record<string, unknown> = {}) {
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: s.c2.id } });
  const post2 = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `B${Math.random().toString(36).slice(2, 8)}`, { dateOfJoining: new Date("2024-01-01T00:00:00Z"), ...over }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: dept.id, designationId: post2.id, effectiveFrom: new Date("2024-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants: [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
  return { id: e.id, token: (await login(ctx, u.email)).token };
}

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "BGVD", name: "BGV Dept" } });
  await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "BGVP", name: "BGV Post" } });
});
afterAll(async () => {
  await ctx.close();
});

describe("background verification", () => {
  it("needs consent before any item can be submitted", async () => {
    const w = await worker();
    const r = await submit(w.token, w.id, { checkType: "PERSONAL_MOBILE", value: "9876543210" });
    expect(r.status).toBe(409);
    expect((await consent(w.token, w.id)).status).toBe(200);
    const after = await get(w.token, `/employees/${w.id}/bgv`);
    expect(after.body.consent).toBe(true);
  });

  it("rejects a badly formatted value before it is even saved", async () => {
    const w = await worker();
    await consent(w.token, w.id);
    expect((await submit(w.token, w.id, { checkType: "PAN", value: "NOTAPAN" })).status).toBe(400);
    expect((await submit(w.token, w.id, { checkType: "PERSONAL_MOBILE", value: "12345" })).status).toBe(400);
  });

  it("flags a PAN whose 5th letter does not match the employee's surname", async () => {
    const w = await worker({ lastName: "Rao" });
    await consent(w.token, w.id);
    // 5th letter is T, but the surname is Rao (should be R)
    const r = await submit(w.token, w.id, { checkType: "PAN", value: "ABCPT1234F" }, { buffer: pdf, filename: "pan.pdf", contentType: "application/pdf" });
    expect(r.status).toBe(201);
    const item = r.body.items.find((i: { checkType: string }) => i.checkType === "PAN");
    expect(item.mismatch).toBe(true);
    expect(item.status).toBe("PENDING");
  });

  it("an employee fills every item type, HR verifies, rejects, or waives, and nobody verifies their own", async () => {
    const w = await worker({ lastName: "Rao", mobile: "9876543210", personalEmail: null });
    await consent(w.token, w.id);
    await submit(w.token, w.id, { checkType: "PAN", value: "ABCPR1234F" }, { buffer: pdf, filename: "pan.pdf", contentType: "application/pdf" });
    await submit(w.token, w.id, { checkType: "PERSONAL_MOBILE", value: "9876543210" });
    await submit(w.token, w.id, { checkType: "REFERENCE_1", value: "Priya Shah, priya@example.com" });
    const noAttachment = await submit(w.token, w.id, { checkType: "ADDRESS_PROOF", value: "123 MG Road" });
    expect(noAttachment.status).toBe(400); // needs an attachment
    await submit(w.token, w.id, { checkType: "ADDRESS_PROOF", value: "123 MG Road" }, { buffer: pdf, filename: "addr.pdf", contentType: "application/pdf" });
    const skipped = await submit(w.token, w.id, { checkType: "POLICE_VERIFICATION", notApplicable: "true" });
    expect(skipped.status).toBe(201);
    const skippedItem = skipped.body.items.find((i: { checkType: string }) => i.checkType === "POLICE_VERIFICATION");
    expect(skippedItem.notApplicable).toBe(true);

    expect((await verify(w.token, w.id, "PAN", { status: "VERIFIED" })).status).toBe(403);

    const verified = await verify(admin, w.id, "PERSONAL_MOBILE", { status: "VERIFIED" });
    expect(verified.status).toBe(200);
    expect(verified.body.items.find((i: { checkType: string }) => i.checkType === "PERSONAL_MOBILE")).toMatchObject({ status: "VERIFIED" });

    const rejected = await verify(admin, w.id, "PAN", { status: "REJECTED", remarks: "Scan is unreadable" });
    expect(rejected.body.items.find((i: { checkType: string }) => i.checkType === "PAN")).toMatchObject({ status: "REJECTED", hrRemarks: "Scan is unreadable" });
    expect((await verify(admin, w.id, "PAN", { status: "REJECTED" })).status).toBe(422); // a reason is required

    const waived = await verify(admin, w.id, "POLICE_VERIFICATION", { status: "WAIVED" });
    expect(waived.body.items.find((i: { checkType: string }) => i.checkType === "POLICE_VERIFICATION")).toMatchObject({ status: "WAIVED" });

    // Rejected PAN can be resubmitted; HR's dashboard reflects every state.
    const resubmit = await submit(w.token, w.id, { checkType: "PAN", value: "ABCPR1234F" }, { buffer: pdf, filename: "pan2.pdf", contentType: "application/pdf" });
    expect(resubmit.body.items.find((i: { checkType: string }) => i.checkType === "PAN")).toMatchObject({ status: "PENDING" });

    const status = await get(admin, `/bgv/status?filter=WAITING_FOR_HR`);
    expect(status.status).toBe(200);
    const row = status.body.find((r: { employeeId: string }) => r.employeeId === w.id);
    expect(row).toBeTruthy();
    expect(row.verified).toBeGreaterThanOrEqual(2);

    // Once verified, an item can no longer be resubmitted.
    expect((await submit(w.token, w.id, { checkType: "PERSONAL_MOBILE", value: "9123456780" })).status).toBe(409);
  });

  it("is forbidden to an employee with no bgv:verify grant, and the dashboard is HR-only", async () => {
    const w = await worker();
    const other = await worker();
    await consent(w.token, w.id);
    expect((await get(w.token, `/employees/${other.id}/bgv`)).status).toBe(404);
    expect((await get(w.token, "/bgv/status")).status).toBe(403);
    expect((await ctx.http().get(api("/bgv/status"))).status).toBe(401);
  });
});
