import { PASSWORD, bearer, createTestContext, createUser, login, loginAdmin, type TestContext } from "./helpers";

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
beforeEach(() => {
  ctx.outbox.length = 0;
});

describe("email settings", () => {
  it("reports whether SMTP is configured without exposing credentials", async () => {
    const res = await ctx.http().get(api("/system/email")).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ configured: false, from: expect.stringContaining("Oncare") });
  });

  it("sends a test email to the administrator by default and audits it", async () => {
    const res = await ctx.http().post(api("/system/email/test")).set(bearer(admin)).send({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ to: "root@test.local", delivered: false, reason: "SMTP_NOT_CONFIGURED" });
    expect(ctx.outbox).toHaveLength(1);
    expect(ctx.outbox[0]).toMatchObject({ to: "root@test.local", subject: "Oncare HRMS email test" });
    expect(await ctx.prisma.auditLog.count({ where: { action: "system.email_test" } })).toBe(1);
  });

  it("can send the test to another address and rejects invalid ones", async () => {
    const ok = await ctx.http().post(api("/system/email/test")).set(bearer(admin)).send({ to: "someone@oncarecancer.com" });
    expect(ok.body.to).toBe("someone@oncarecancer.com");
    expect((await ctx.http().post(api("/system/email/test")).set(bearer(admin)).send({ to: "nope" })).status).toBe(422);
  });

  it("is limited to administrators with organization-wide access", async () => {
    const hr = await createUser(ctx, { grants: [{ roleKey: "HR_EXECUTIVE", scopeType: "CENTRE", centreId: (await ctx.prisma.centre.create({ data: { organizationId: ctx.orgId, legalEntityId: (await ctx.prisma.legalEntity.findFirstOrThrow()).id, code: "X1", name: "X" } })).id }] });
    const { token } = await login(ctx, hr.email);
    expect((await ctx.http().get(api("/system/email")).set(bearer(token))).status).toBe(403);
    expect((await ctx.http().post(api("/system/email/test")).set(bearer(token)).send({})).status).toBe(403);
    expect(ctx.outbox).toHaveLength(0);
  });
});

describe("password-changed notifications", () => {
  it("mails the user when they change their password", async () => {
    const u = await createUser(ctx, {});
    const { token } = await login(ctx, u.email);
    const res = await ctx.http().post(api("/auth/change-password")).set(bearer(token)).send({ currentPassword: PASSWORD, newPassword: "Another-Passw0rd!" });
    expect(res.status).toBe(204);
    const mail = ctx.outbox.find((m) => m.to === u.email);
    expect(mail?.subject).toBe("Your Oncare HRMS password was changed");
    expect(mail?.html).toContain("IST");
  });

  it("mails the user when a reset link is used", async () => {
    const u = await createUser(ctx, {});
    await ctx.http().post(api("/auth/forgot-password")).send({ email: u.email });
    const token = decodeURIComponent(/token=([^\s&]+)/.exec(ctx.outbox[0]!.text)![1]!);
    await ctx.http().post(api("/auth/reset-password")).send({ token, newPassword: "Brand-New-Passw0rd!" });
    expect(ctx.outbox.map((m) => m.subject)).toEqual(["Reset your Oncare HRMS password", "Your Oncare HRMS password was changed"]);
  });
});
