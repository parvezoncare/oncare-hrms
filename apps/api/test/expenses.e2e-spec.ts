import { istDateKey } from "@peopleos/business-rules";
import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;
const today = () => istDateKey(new Date());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
interface Person {
  employeeId: string;
  userId: string;
  token: string;
}
let seq = 0;
const BOSS = [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" as const }, { roleKey: "EMPLOYEE", scopeType: "SELF" as const }];
const FINANCE = [{ roleKey: "FINANCE_ADMIN", scopeType: "ORGANIZATION" as const }];
async function person(opts: { managerId?: string; grants?: { roleKey: string; scopeType: "ORGANIZATION" | "CENTRE" | "TEAM" | "SELF" }[] } = {}): Promise<Person> {
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: s.c2.id } });
  const post = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `E${++seq}`, { dateOfJoining: new Date("2020-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: dept.id, designationId: post.id, reportingManagerId: opts.managerId ?? null, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants: opts.grants ?? [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
  return { employeeId: e.id, userId: u.id, token: (await login(ctx, u.email)).token };
}
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);
const put = (token: string, path: string, body: Record<string, unknown>) => ctx.http().put(api(path)).set(bearer(token)).send(body);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const decide = (token: string, id: string, decision: "APPROVE" | "REJECT" = "APPROVE") => post(token, `/expenses/${id}/decision`, { decision, note: "ok" });
let travel: string;
let other: string;
const claim = (token: string, over: Record<string, string> = {}, file: { data: Buffer; name: string; type: string } | null = { data: PNG, name: "bill.png", type: "image/png" }) => {
  const r = ctx.http().post(api("/expenses")).set(bearer(token)).field("categoryId", over.categoryId ?? travel).field("expenseDate", over.expenseDate ?? addDays(today(), -2)).field("amount", over.amount ?? "1250.50").field("description", over.description ?? "Cab to the Noida centre");
  return file ? r.attach("receipt", file.data, { filename: file.name, contentType: file.type }) : r;
};

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Nurse" } });
  const cats = await get(admin, "/expenses/categories?pageSize=50");
  travel = cats.body.items.find((c: { code: string }) => c.code === "TRAVEL").id;
  other = cats.body.items.find((c: { code: string }) => c.code === "OTHER").id;
});
afterAll(async () => {
  await ctx.close();
});

describe("expense categories", () => {
  it("start with a standard set, and only people who manage expenses can change them", async () => {
    const w = await person();
    const list = await get(w.token, "/expenses/categories?pageSize=50");
    expect(list.body.items.map((c: { code: string }) => c.code)).toEqual(expect.arrayContaining(["TRAVEL", "FOOD", "STAY", "PHONE", "SUPPLIES", "OTHER"]));
    expect(list.body.items.find((c: { code: string }) => c.code === "OTHER")).toMatchObject({ maxPerClaim: 500, requiresReceipt: false });
    expect((await post(w.token, "/expenses/categories", { code: "X", name: "X" })).status).toBe(403);
    const made = await post(admin, "/expenses/categories", { code: "TRAINING", name: "Training fees", maxPerClaim: "25000.00", requiresReceipt: "true" });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ code: "TRAINING", maxPerClaim: 25000, requiresReceipt: true, isActive: true });
    expect((await post(admin, "/expenses/categories", { code: "TRAINING", name: "Again" })).status).toBe(409);
    expect((await put(admin, `/expenses/categories/${made.body.id}`, { name: "Course fees", maxPerClaim: "", requiresReceipt: "false" })).body).toMatchObject({ name: "Course fees", maxPerClaim: null, requiresReceipt: false });
    expect((await ctx.http().patch(api(`/expenses/categories/${made.body.id}/active`)).set(bearer(admin)).send({ isActive: false })).body.isActive).toBe(false);
    const claimInactive = await claim(w.token, { categoryId: made.body.id });
    expect(claimInactive.body.error.code).toBe("CATEGORY_NOT_AVAILABLE");
  });
});

describe("expense claims", () => {
  it("are checked when they are made", async () => {
    const w = await person();
    expect((await claim(w.token, {}, null)).body.error.code).toBe("RECEIPT_REQUIRED");
    expect((await claim(w.token, {}, { data: Buffer.from("not a picture at all"), name: "x.png", type: "image/png" })).body.error.code).toBe("FILE_TYPE_NOT_ALLOWED");
    expect((await claim(w.token, { amount: "12.345" })).status).toBe(422);
    expect((await claim(w.token, { amount: "0" })).status).toBe(422);
    expect((await claim(w.token, { expenseDate: addDays(today(), 2) })).body.error.code).toBe("DATE_IN_FUTURE");
    expect((await claim(w.token, { expenseDate: addDays(today(), -200) })).body.error.code).toBe("TOO_OLD");
    expect((await claim(w.token, { categoryId: other, amount: "600" }, null)).body.error.code).toBe("OVER_LIMIT");
    const ok = await claim(w.token, { categoryId: other, amount: "450" }, null);
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ amount: 450, status: "PENDING", hasReceipt: false, category: { name: "Other" } });
    const noLogin = await createUser(ctx, { grants: [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
    expect((await claim((await login(ctx, noLogin.email)).token)).body.error.code).toBe("NO_EMPLOYEE_PROFILE");
  });

  it("are approved by the manager, paid by finance, and the receipt stays private", async () => {
    const boss = await person({ grants: BOSS });
    const fin = await person({ grants: FINANCE });
    const w = await person({ managerId: boss.employeeId });
    const stranger = await person();
    const made = await claim(w.token);
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ amount: 1250.5, status: "PENDING", hasReceipt: true, receiptName: "bill.png", approval: { step: 0 } });
    expect((await get(boss.token, "/notifications")).body.items[0].title).toContain("expense claim of ₹1,250.50 is waiting");
    const inbox = await get(boss.token, "/approvals?status=PENDING");
    expect(inbox.body.items.find((i: { id: string }) => i.id === made.body.id)).toMatchObject({ type: "EXPENSE", title: "Expense claim: ₹1,250.50" });

    expect((await post(fin.token, `/expenses/${made.body.id}/pay`, { reference: "UTR1" })).body.error.code).toBe("NOT_APPROVED");
    expect((await decide(w.token, made.body.id)).status).toBe(403);
    expect((await decide(boss.token, made.body.id)).body.status).toBe("APPROVED");
    expect((await get(w.token, "/notifications")).body.items[0].title).toContain("approved");

    const receipt = await get(w.token, `/expenses/${made.body.id}/receipt`);
    expect(receipt.status).toBe(200);
    expect(receipt.headers["content-disposition"]).toContain("attachment");
    expect(receipt.headers["content-type"]).toContain("image/png");
    expect((await get(boss.token, `/expenses/${made.body.id}/receipt`)).status).toBe(200);
    expect((await get(stranger.token, `/expenses/${made.body.id}/receipt`)).status).toBe(404);

    expect((await get(boss.token, "/expenses")).status).toBe(403);
    const waiting = await get(fin.token, "/expenses?status=APPROVED");
    expect(waiting.body.items.map((i: { id: string }) => i.id)).toContain(made.body.id);
    expect(waiting.body.items.find((i: { id: string }) => i.id === made.body.id).can.pay).toBe(true);
    const paid = await post(fin.token, `/expenses/${made.body.id}/pay`, { reference: "UTR-778899" });
    expect(paid.body).toMatchObject({ status: "PAID", paymentReference: "UTR-778899" });
    expect((await post(fin.token, `/expenses/${made.body.id}/pay`)).body.error.code).toBe("NOT_APPROVED");
    expect((await get(w.token, "/notifications")).body.items[0].title).toContain("is paid");
    expect((await get(w.token, "/expenses/me")).body.items[0].status).toBe("PAID");
  });

  it("can need a second approver for big amounts, can be rejected, and be withdrawn while waiting", async () => {
    const boss = await person({ grants: BOSS });
    const fin = await person({ grants: FINANCE });
    const w = await person({ managerId: boss.employeeId });
    expect((await put(admin, "/approval-flows/EXPENSE", { steps: [{ approver: "MANAGER" }, { approver: "ROLE", roleKey: "FINANCE_ADMIN", minDays: 1000 }] })).status).toBe(200);
    const small = await claim(w.token, { amount: "400" });
    expect(small.body.approval.steps).toHaveLength(1);
    const big = await claim(w.token, { amount: "4000" });
    expect(big.body.approval.steps.map((x: { label: string }) => x.label)).toEqual(["Reporting manager", "Finance Admin"]);
    expect((await decide(boss.token, big.body.id)).body).toMatchObject({ status: "PENDING", approval: { step: 1 } });
    expect((await decide(boss.token, big.body.id)).status).toBe(404);
    expect((await get(fin.token, "/approvals?status=PENDING")).body.items.map((i: { id: string }) => i.id)).toContain(big.body.id);
    expect((await decide(fin.token, big.body.id)).body.status).toBe("APPROVED");

    const no = await claim(w.token, { amount: "300" });
    expect((await decide(boss.token, no.body.id, "REJECT")).body.status).toBe("REJECTED");
    const mine = await claim(w.token, { amount: "200" });
    expect((await post(w.token, `/expenses/${mine.body.id}/cancel`)).body.status).toBe("CANCELLED");
    expect((await post(w.token, `/expenses/${no.body.id}/cancel`)).body.error.code).toBe("NOT_CANCELLABLE");
    await put(admin, "/approval-flows/EXPENSE", { steps: [] });
  });
});