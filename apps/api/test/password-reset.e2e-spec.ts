import { PASSWORD, bearer, createTestContext, createUser, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
const api = (p: string) => `/api/v1${p}`;
const NEW_PASSWORD = "Fresh-Passw0rd!";

beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(async () => {
  await ctx.close();
});
beforeEach(() => {
  ctx.outbox.length = 0;
});

const forgot = (email: string) => ctx.http().post(api("/auth/forgot-password")).send({ email });
const reset = (token: string, newPassword = NEW_PASSWORD) => ctx.http().post(api("/auth/reset-password")).send({ token, newPassword });
const tokenFrom = (text: string) => decodeURIComponent(/reset-password\?token=([^\s&]+)/.exec(text)![1]!);

describe("forgot password", () => {
  it("answers the same way for known and unknown emails, and only mails known ones", async () => {
    const u = await createUser(ctx, {});
    const known = await forgot(u.email);
    const unknown = await forgot("nobody@test.local");
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(known.body).toEqual(unknown.body);
    expect(ctx.outbox).toHaveLength(1);
    expect(ctx.outbox[0]).toMatchObject({ to: u.email, subject: "Reset your Oncare HRMS password" });
    expect(ctx.outbox[0]!.text).toContain("/reset-password?token=");
    expect(ctx.outbox[0]!.html).toContain("Choose a new password");
  });

  it("does not mail disabled accounts", async () => {
    const u = await createUser(ctx, {});
    await ctx.prisma.user.update({ where: { id: u.id }, data: { status: "DISABLED" } });
    await forgot(u.email);
    expect(ctx.outbox).toHaveLength(0);
  });

  it("stores only a hash of the token and audits the request", async () => {
    const u = await createUser(ctx, {});
    await forgot(u.email);
    const token = tokenFrom(ctx.outbox[0]!.text);
    const rows = await ctx.prisma.passwordResetToken.findMany({ where: { userId: u.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tokenHash).not.toContain(token);
    expect(rows[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await ctx.prisma.auditLog.count({ where: { action: "auth.password_reset_requested", entityId: u.id } })).toBe(1);
  });

  it("rejects malformed requests", async () => {
    expect((await ctx.http().post(api("/auth/forgot-password")).send({ email: "not-an-email" })).status).toBe(422);
  });
});

describe("reset password", () => {
  it("sets the new password, signs out every session, and the link works only once", async () => {
    const u = await createUser(ctx, {});
    const session = await login(ctx, u.email);
    await forgot(u.email);
    const token = tokenFrom(ctx.outbox[0]!.text);

    expect((await reset(token)).status).toBe(204);
    expect((await ctx.http().get(api("/auth/me")).set(bearer(session.token))).status).toBe(401);
    expect((await ctx.http().post(api("/auth/login")).send({ email: u.email, password: PASSWORD })).status).toBe(401);
    const ok = await ctx.http().post(api("/auth/login")).send({ email: u.email, password: NEW_PASSWORD, clientType: "MOBILE" });
    expect(ok.body.status).toBe("AUTHENTICATED");
    expect(ok.body.user.mustChangePassword).toBe(false);

    const again = await reset(token, "Another-Passw0rd!");
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe("INVALID_RESET_TOKEN");
    expect(await ctx.prisma.auditLog.count({ where: { action: "auth.password_reset", entityId: u.id } })).toBe(1);
  });

  it("enforces the password rules without consuming the link", async () => {
    const u = await createUser(ctx, {});
    await forgot(u.email);
    const token = tokenFrom(ctx.outbox[0]!.text);
    const weak = await reset(token, "short");
    expect(weak.status).toBe(422);
    expect((await reset(token)).status).toBe(204);
  });

  it("accepts a password of exactly 8 characters that meets the character rules", async () => {
    const u = await createUser(ctx, {});
    await forgot(u.email);
    expect((await reset(tokenFrom(ctx.outbox[0]!.text), "Abcd123!")).status).toBe(204);
  });

  it("rejects expired, unknown and replaced links", async () => {
    const u = await createUser(ctx, {});
    await forgot(u.email);
    const first = tokenFrom(ctx.outbox[0]!.text);
    await forgot(u.email);
    const second = tokenFrom(ctx.outbox[1]!.text);
    expect((await reset(first)).body.error.code).toBe("INVALID_RESET_TOKEN"); // replaced by the newer link
    expect((await reset("x".repeat(43))).body.error.code).toBe("INVALID_RESET_TOKEN");
    await ctx.prisma.passwordResetToken.updateMany({ where: { userId: u.id, usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await reset(second)).body.error.code).toBe("INVALID_RESET_TOKEN");
  });

  it("clears a lockout and does not work for disabled accounts", async () => {
    const locked = await createUser(ctx, {});
    await ctx.prisma.user.update({ where: { id: locked.id }, data: { lockedUntil: new Date(Date.now() + 600_000), failedLoginCount: 4 } });
    await forgot(locked.email);
    await reset(tokenFrom(ctx.outbox[0]!.text));
    expect((await ctx.http().post(api("/auth/login")).send({ email: locked.email, password: NEW_PASSWORD, clientType: "MOBILE" })).status).toBe(200);

    ctx.outbox.length = 0;
    const gone = await createUser(ctx, {});
    await forgot(gone.email);
    const token = tokenFrom(ctx.outbox[0]!.text);
    await ctx.prisma.user.update({ where: { id: gone.id }, data: { status: "DISABLED" } });
    expect((await reset(token)).body.error.code).toBe("INVALID_RESET_TOKEN");
  });
});

describe("invitation email for new users", () => {
  it("mails a set-password link that logs the new user in once they choose a password", async () => {
    const admin = await loginAdmin(ctx);
    const res = await ctx.http().post(api("/users")).set(bearer(admin)).send({ email: "invitee@test.local", displayName: "Priya <script>alert(1)</script> Nair" });
    expect(res.status).toBe(201);
    expect(res.body.invite).toMatchObject({ requested: true, delivered: false, reason: "SMTP_NOT_CONFIGURED" });
    expect(res.body.temporaryPassword).toBeTruthy();

    expect(ctx.outbox).toHaveLength(1);
    const mail = ctx.outbox[0]!;
    expect(mail).toMatchObject({ to: "invitee@test.local", subject: "Welcome to Oncare HRMS: set your password" });
    expect(mail.html).not.toContain("<script>");
    expect(mail.text).not.toContain(res.body.temporaryPassword); // the password itself is never emailed

    expect((await reset(tokenFrom(mail.text), "Invited-Passw0rd!")).status).toBe(204);
    const loginRes = await ctx.http().post(api("/auth/login")).send({ email: "invitee@test.local", password: "Invited-Passw0rd!", clientType: "MOBILE" });
    expect(loginRes.body.user.mustChangePassword).toBe(false);
  });

  it("sends nothing when the administrator opts out", async () => {
    const admin = await loginAdmin(ctx);
    const res = await ctx.http().post(api("/users")).set(bearer(admin)).send({ email: "quiet@test.local", displayName: "Quiet", sendInvite: false });
    expect(res.body.invite).toEqual({ requested: false, delivered: false });
    expect(ctx.outbox).toHaveLength(0);
  });
});
