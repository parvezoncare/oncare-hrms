import { bearer, createTestContext, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let admin: string;
const api = (p: string) => `/api/v1${p}`;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await loginAdmin(ctx);
});
afterAll(async () => {
  await ctx.close();
});

describe("single company", () => {
  it("bootstrap creates exactly one company entity, so nobody has to set one up", async () => {
    const entities = await ctx.prisma.legalEntity.findMany();
    expect(entities).toHaveLength(1);
    expect(entities[0]!.name).toBe("Test Org");
  });

  it("stores the company's statutory identity from the company profile", async () => {
    const bad = await ctx.http().put(api("/organization")).set(bearer(admin)).send({ name: "Oncare", gstin: "NOT-A-GSTIN" });
    expect(bad.status).toBe(422);
    expect(bad.body.error.details[0].path).toBe("gstin");

    const ok = await ctx.http().put(api("/organization")).set(bearer(admin)).send({
      name: "Oncare",
      legalName: "Oncare Cancer Care Private Limited",
      pan: "abcde1234f",
      tan: "ABCD12345E",
      city: "New Delhi",
      state: "Delhi",
      postalCode: "110001",
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ name: "Oncare", pan: "ABCDE1234F", city: "New Delhi" });

    const profile = await ctx.http().get(api("/organization")).set(bearer(admin));
    expect(profile.body).toMatchObject({ name: "Oncare", legalName: "Oncare Cancer Care Private Limited", pan: "ABCDE1234F", postalCode: "110001" });

    // Still one entity, kept in step with the company name.
    const entities = await ctx.prisma.legalEntity.findMany();
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({ name: "Oncare", legalName: "Oncare Cancer Care Private Limited", pan: "ABCDE1234F" });
  });

  it("creates centres without choosing a legal entity", async () => {
    const entity = await ctx.prisma.legalEntity.findFirstOrThrow();
    const ho = await ctx.http().post(api("/centres")).set(bearer(admin)).send({ code: "ho", name: "Oncare Head Office", type: "HEAD_OFFICE" });
    expect(ho.status).toBe(201);
    expect(ho.body).toMatchObject({ code: "HO", type: "HEAD_OFFICE", legalEntityId: entity.id });
    const h1 = await ctx.http().post(api("/centres")).set(bearer(admin)).send({ code: "BLR", name: "Bengaluru" });
    expect(h1.body).toMatchObject({ type: "HOSPITAL", legalEntityId: entity.id });
    expect(await ctx.prisma.legalEntity.count()).toBe(1);
  });

  it("records company changes in the audit log without losing detail", async () => {
    const logs = await ctx.http().get(api("/audit-logs?search=organization.update")).set(bearer(admin));
    expect(logs.body.items.length).toBeGreaterThan(0);
    // Identity numbers are redacted by key name even for the company PAN (the rule is deliberately blunt).
    expect(logs.body.items[0].changes.pan).toBe("[REDACTED]");
    expect(logs.body.items[0].changes.city).toEqual({ from: null, to: "New Delhi" });
  });
});
