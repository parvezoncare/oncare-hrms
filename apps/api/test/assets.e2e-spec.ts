import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
const api = (p: string) => `/api/v1${p}`;
interface Person {
  employeeId: string;
  token: string;
}
let seq = 0;
type Grant = { roleKey: string; scopeType: "ORGANIZATION" | "SELF" };
const EMPLOYEE: Grant[] = [{ roleKey: "EMPLOYEE", scopeType: "SELF" }];
let deptId: string;
let postId: string;
async function person(grants: Grant[] = EMPLOYEE): Promise<Person> {
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `A${++seq}`, { dateOfJoining: new Date("2020-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: deptId, designationId: postId, reportingManagerId: null, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants });
  return { employeeId: e.id, token: (await login(ctx, u.email)).token };
}
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);
const put = (token: string, path: string, body: Record<string, unknown>) => ctx.http().put(api(path)).set(bearer(token)).send(body);

let hr: Person;
let emp: Person;
let other: Person;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  const p = await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Nurse" } });
  deptId = d.id;
  postId = p.id;
  hr = await person([{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }, ...EMPLOYEE]);
  emp = await person();
  other = await person();
});
afterAll(async () => {
  await ctx.close();
});

const laptop = (over: Record<string, unknown> = {}) => ({ name: "Dell Latitude 5440", category: "LAPTOP", serialNumber: "SN-123", purchaseDate: "2025-04-10", purchaseCost: 65000.5, condition: "NEW", centreId: s.c2.id, ...over });

describe("the asset register", () => {
  let laptopId: string;
  let phoneId: string;

  it("is kept by HR, with tags made automatically or chosen, and never duplicated", async () => {
    expect((await get(emp.token, "/assets")).status).toBe(403);
    expect((await post(emp.token, "/assets", laptop())).status).toBe(403);
    expect((await post(hr.token, "/assets", laptop({ name: "" }))).status).toBe(422);
    expect((await post(hr.token, "/assets", laptop({ assetTag: "bad tag!" }))).status).toBe(422);
    expect((await post(hr.token, "/assets", laptop({ category: "SPACESHIP" }))).status).toBe(422);
    expect((await post(hr.token, "/assets", laptop({ centreId: "00000000-0000-7000-8000-000000000000" }))).body.error.code).toBe("CENTRE_NOT_FOUND");
    const a = await post(hr.token, "/assets", laptop());
    expect(a.status).toBe(201);
    laptopId = a.body.id;
    expect(a.body).toMatchObject({ assetTag: "AST-0001", status: "AVAILABLE", purchaseCost: 65000.5, centre: { name: expect.any(String) }, holder: null });
    const b = await post(hr.token, "/assets", { name: "iPhone 14", category: "PHONE", assetTag: "ph-01", purchaseCost: "", purchaseDate: "" });
    phoneId = b.body.id;
    expect(b.body).toMatchObject({ assetTag: "PH-01", purchaseCost: null, purchaseDate: null, condition: "NEW" });
    expect((await post(hr.token, "/assets", { name: "Another", category: "PHONE", assetTag: "PH-01" })).body.error.code).toBe("TAG_EXISTS");
    expect((await post(hr.token, "/assets", { name: "Third", category: "OTHER" })).body.assetTag).toBe("AST-0003");
    expect((await put(hr.token, `/assets/${laptopId}`, laptop({ name: "Dell Latitude 5440 (spare)", assetTag: "" }))).body).toMatchObject({ name: "Dell Latitude 5440 (spare)", assetTag: "AST-0001" });
  });

  it("is given to a person, who confirms they have it, and taken back with its condition", async () => {
    expect((await post(emp.token, `/assets/${laptopId}/assign`, { employeeId: emp.employeeId })).status).toBe(403);
    expect((await post(hr.token, `/assets/${laptopId}/assign`, { employeeId: "00000000-0000-7000-8000-000000000000" })).body.error.code).toBe("EMPLOYEE_NOT_FOUND");
    const given = await post(hr.token, `/assets/${laptopId}/assign`, { employeeId: emp.employeeId, note: "For the new joiner" });
    expect(given.body).toMatchObject({ status: "ASSIGNED", holder: { id: emp.employeeId }, acknowledgedAt: null });
    expect((await post(hr.token, `/assets/${laptopId}/assign`, { employeeId: other.employeeId })).body.error.code).toBe("NOT_AVAILABLE");
    expect((await get(emp.token, "/notifications")).body.items[0].title).toContain("has been given to you");

    const mine = await get(emp.token, "/assets/me");
    expect(mine.body.items.map((x: { id: string }) => x.id)).toEqual([laptopId]);
    expect((await get(other.token, "/assets/me")).body.items).toEqual([]);
    expect((await post(other.token, `/assets/${laptopId}/acknowledge`)).status).toBe(404);
    const ack = await post(emp.token, `/assets/${laptopId}/acknowledge`);
    expect(ack.body.acknowledgedAt).not.toBeNull();
    expect((await get(emp.token, `/assets/${laptopId}`)).body.history).toEqual([]);
    expect((await get(other.token, `/assets/${laptopId}`)).status).toBe(403);
    expect((await get(hr.token, `/assets/${laptopId}`)).body.history).toHaveLength(1);
    expect((await get(hr.token, `/assets?employeeId=${emp.employeeId}`)).body.items).toHaveLength(1);

    expect((await post(hr.token, `/assets/${laptopId}/status`, { status: "RETIRED" })).body.error.code).toBe("ASSIGNED");
    expect((await post(hr.token, `/assets/${phoneId}/return`, { condition: "GOOD" })).body.error.code).toBe("NOT_ASSIGNED");
    const back = await post(hr.token, `/assets/${laptopId}/return`, { condition: "DAMAGED", next: "IN_REPAIR", note: "Cracked screen" });
    expect(back.body).toMatchObject({ status: "IN_REPAIR", condition: "DAMAGED", holder: null });
    expect(back.body.history[0]).toMatchObject({ returnCondition: "DAMAGED", note: "Cracked screen", employee: { id: emp.employeeId } });
    expect((await get(emp.token, "/assets/me")).body.items).toEqual([]);
    expect((await post(hr.token, `/assets/${laptopId}/assign`, { employeeId: emp.employeeId })).body.error.code).toBe("NOT_AVAILABLE");
    expect((await post(hr.token, `/assets/${laptopId}/status`, { status: "AVAILABLE" })).body.status).toBe("AVAILABLE");
  });

  it("can be searched, filtered, summarised and retired", async () => {
    expect((await get(hr.token, "/assets?search=iphone")).body.items.map((x: { assetTag: string }) => x.assetTag)).toEqual(["PH-01"]);
    expect((await get(hr.token, "/assets?category=LAPTOP&status=AVAILABLE")).body.total).toBe(1);
    expect((await post(hr.token, `/assets/${phoneId}/status`, { status: "RETIRED" })).body.status).toBe("RETIRED");
    const sum = await get(hr.token, "/assets/summary");
    expect(sum.body.total).toBe(3);
    expect(sum.body.byStatus).toEqual({ AVAILABLE: 2, ASSIGNED: 0, IN_REPAIR: 0, RETIRED: 1 });
    expect(sum.body.byCategory.find((c: { category: string }) => c.category === "LAPTOP")).toEqual({ category: "LAPTOP", total: 1, assigned: 0 });
    expect((await get(emp.token, "/assets/summary")).status).toBe(403);
  });
});
