import { base32Decode } from "../src/crypto/totp";
import { totp } from "../src/crypto/totp";
import { ADMIN_EMAIL, ORIGIN, PASSWORD, bearer, createTestContext, createUser, login, uniqueEmail, type TestContext } from "./helpers";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(async () => {
  await ctx.close();
});

const post = (path: string, body: object, headers: Record<string, string> = {}) => ctx.http().post(`/api/v1${path}`).set(headers).send(body);

describe("health", () => {
  it("reports liveness and readiness without authentication", async () => {
    expect((await ctx.http().get("/api/health")).body).toEqual({ status: "ok" });
    const ready = await ctx.http().get("/api/health/ready");
    expect(ready.status).toBe(200);
    expect(ready.body.database).toBe("up");
  });
});

describe("authentication guard", () => {
  it("rejects requests without credentials", async () => {
    const res = await ctx.http().get("/api/v1/users");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
  it("rejects a malformed or forged token", async () => {
    expect((await ctx.http().get("/api/v1/users").set(bearer("not.a.jwt"))).status).toBe(401);
  });
  it("returns the standard error envelope with a request id", async () => {
    const res = await ctx.http().get("/api/v1/users").set("x-request-id", "req-12345678");
    expect(res.body.error).toMatchObject({ code: "UNAUTHENTICATED", requestId: "req-12345678" });
  });
});

describe("login", () => {
  it("gives the same response for unknown email and wrong password", async () => {
    const unknown = await post("/auth/login", { email: "nobody@test.local", password: "whatever-123" });
    const wrong = await post("/auth/login", { email: ADMIN_EMAIL, password: "wrong-password-1A!" });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(wrong.body.error).toEqual(expect.objectContaining({ code: "INVALID_CREDENTIALS", message: unknown.body.error.message }));
  });

  it("records login history for success and failure", async () => {
    const u = await createUser(ctx, {});
    await post("/auth/login", { email: u.email, password: "bad-password-1A!" });
    await login(ctx, u.email);
    const rows = await ctx.prisma.loginHistory.findMany({ where: { userId: u.id }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => [r.success, r.failureReason])).toEqual([
      [false, "BAD_PASSWORD"],
      [true, null],
    ]);
  });

  it("validates input shape (422) before touching credentials", async () => {
    const res = await post("/auth/login", { email: "not-an-email", password: "" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("locks the account after repeated failures, even for the right password, and audits it", async () => {
    const u = await createUser(ctx, {});
    for (let i = 0; i < 5; i++) {
      expect((await post("/auth/login", { email: u.email, password: "bad-password-1A!" })).status).toBe(401);
    }
    const locked = await post("/auth/login", { email: u.email, password: u.password });
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe("ACCOUNT_LOCKED");
    const audit = await ctx.prisma.auditLog.findFirst({ where: { action: "auth.account_locked", entityId: u.id } });
    expect(audit).not.toBeNull();
  });

  it("does not let a disabled user sign in", async () => {
    const u = await createUser(ctx, {});
    await ctx.prisma.user.update({ where: { id: u.id }, data: { status: "DISABLED" } });
    const res = await post("/auth/login", { email: u.email, password: u.password });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
  });
});

describe("web (cookie) sessions", () => {
  it("sets httpOnly cookies and never returns tokens in the body", async () => {
    const res = await post("/auth/login", { email: ADMIN_EMAIL, password: PASSWORD, clientType: "WEB" });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeUndefined();
    expect(res.body.refreshToken).toBeUndefined();
    const cookies = (res.headers["set-cookie"] as unknown as string[]).join("\n");
    expect(cookies).toMatch(/po_at=.*HttpOnly/i);
    expect(cookies).toMatch(/po_rt=.*HttpOnly/i);
    expect(cookies).toMatch(/po_rt=.*Path=\/api\/v1\/auth/i);
    expect(cookies).toMatch(/SameSite=Strict/i);
  });

  async function webLogin() {
    const res = await post("/auth/login", { email: ADMIN_EMAIL, password: PASSWORD, clientType: "WEB" });
    return (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]!).join("; ");
  }

  it("serves GET with the cookie alone", async () => {
    const cookie = await webLogin();
    expect((await ctx.http().get("/api/v1/auth/me").set("Cookie", cookie)).status).toBe(200);
  });

  it("blocks cookie-authenticated writes without the client header (CSRF)", async () => {
    const cookie = await webLogin();
    const res = await ctx.http().post("/api/v1/auth/sessions/revoke-others").set("Cookie", cookie);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("CSRF_REJECTED");
  });

  it("blocks writes from a foreign origin even with the client header", async () => {
    const cookie = await webLogin();
    const res = await ctx.http().post("/api/v1/auth/sessions/revoke-others").set("Cookie", cookie).set("x-peopleos-client", "web").set("Origin", "https://evil.example");
    expect(res.status).toBe(403);
  });

  it("allows writes from the web origin with the client header", async () => {
    const cookie = await webLogin();
    const res = await ctx.http().post("/api/v1/auth/sessions/revoke-others").set("Cookie", cookie).set("x-peopleos-client", "web").set("Origin", ORIGIN);
    expect(res.status).toBe(200);
  });

  it("refreshes through the cookie and rotates it", async () => {
    const cookie = await webLogin();
    const res = await ctx.http().post("/api/v1/auth/refresh").set("Cookie", cookie).set("x-peopleos-client", "web");
    expect(res.status).toBe(200);
    expect((res.headers["set-cookie"] as unknown as string[]).some((c) => c.startsWith("po_rt="))).toBe(true);
  });
});

describe("refresh token rotation", () => {
  it("rotates, and revokes the whole session when an old token is replayed", async () => {
    const u = await createUser(ctx, {});
    const first = await login(ctx, u.email);
    const r1 = await post("/auth/refresh", { refreshToken: first.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.refreshToken).not.toBe(first.refreshToken);

    // Immediate replay of the retired token is treated as a race, not theft.
    const race = await post("/auth/refresh", { refreshToken: first.refreshToken });
    expect(race.status).toBe(401);
    expect(race.body.error.code).toBe("REFRESH_IN_PROGRESS");
    expect((await ctx.http().get("/api/v1/auth/me").set(bearer(r1.body.accessToken))).status).toBe(200);

    // Rotate twice more: the first token is now two generations old, which proves theft.
    const r2 = await post("/auth/refresh", { refreshToken: r1.body.refreshToken });
    await post("/auth/refresh", { refreshToken: r2.body.refreshToken });
    const reuse = await post("/auth/refresh", { refreshToken: first.refreshToken });
    expect(reuse.status).toBe(401);
    expect((await ctx.http().get("/api/v1/auth/me").set(bearer(r1.body.accessToken))).status).toBe(401);
    expect(await ctx.prisma.auditLog.count({ where: { action: "auth.refresh_reuse_detected" } })).toBeGreaterThan(0);
  });

  it("rejects garbage refresh tokens", async () => {
    expect((await post("/auth/refresh", { refreshToken: "garbage" })).status).toBe(401);
  });
});

describe("session revocation", () => {
  it("logout kills the access token immediately", async () => {
    const u = await createUser(ctx, {});
    const { token } = await login(ctx, u.email);
    expect((await ctx.http().post("/api/v1/auth/logout").set(bearer(token))).status).toBe(204);
    expect((await ctx.http().get("/api/v1/auth/me").set(bearer(token))).status).toBe(401);
  });

  it("revoking another session takes effect on its next request", async () => {
    const u = await createUser(ctx, {});
    const a = await login(ctx, u.email);
    const b = await login(ctx, u.email);
    const list = await ctx.http().get("/api/v1/auth/sessions").set(bearer(a.token));
    expect(list.body.items).toHaveLength(2);
    const other = list.body.items.find((s: { current: boolean }) => !s.current);
    expect((await ctx.http().delete(`/api/v1/auth/sessions/${other.id}`).set(bearer(a.token))).status).toBe(204);
    expect((await ctx.http().get("/api/v1/auth/me").set(bearer(b.token))).status).toBe(401);
    expect((await ctx.http().get("/api/v1/auth/me").set(bearer(a.token))).status).toBe(200);
  });

  it("disabling a user kills existing sessions at once", async () => {
    const u = await createUser(ctx, {});
    const { token } = await login(ctx, u.email);
    await ctx.prisma.user.update({ where: { id: u.id }, data: { status: "DISABLED" } });
    expect((await ctx.http().get("/api/v1/auth/me").set(bearer(token))).status).toBe(401);
  });

  it("cannot revoke someone else's session through the self-service endpoint", async () => {
    const a = await createUser(ctx, {});
    const b = await createUser(ctx, {});
    await login(ctx, b.email);
    const bSession = await ctx.prisma.session.findFirstOrThrow({ where: { userId: b.id } });
    const { token } = await login(ctx, a.email);
    expect((await ctx.http().delete(`/api/v1/auth/sessions/${bSession.id}`).set(bearer(token))).status).toBe(404);
  });
});

describe("temporary password flow", () => {
  it("blocks everything except change-password until the password is changed", async () => {
    const u = await createUser(ctx, { mustChangePassword: true, grants: [{ roleKey: "EMPLOYEE" }] });
    const { token } = await login(ctx, u.email);
    expect((await ctx.http().get("/api/v1/auth/me").set(bearer(token))).body.mustChangePassword).toBe(true);
    const blocked = await ctx.http().get("/api/v1/organization").set(bearer(token));
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("PASSWORD_CHANGE_REQUIRED");

    const other = await login(ctx, u.email);
    const weak = await ctx.http().post("/api/v1/auth/change-password").set(bearer(token)).send({ currentPassword: u.password, newPassword: "short" });
    expect(weak.status).toBe(422);
    const wrongCurrent = await ctx.http().post("/api/v1/auth/change-password").set(bearer(token)).send({ currentPassword: "Wrong-Current-1!", newPassword: "Brand-New-Passw0rd!" });
    expect(wrongCurrent.body.error.code).toBe("CURRENT_PASSWORD_INCORRECT");

    const ok = await ctx.http().post("/api/v1/auth/change-password").set(bearer(token)).send({ currentPassword: u.password, newPassword: "Brand-New-Passw0rd!" });
    expect(ok.status).toBe(204);
    expect((await ctx.http().get("/api/v1/auth/me").set(bearer(token))).body.mustChangePassword).toBe(false);
    // other sessions are signed out; the old password no longer works
    expect((await ctx.http().get("/api/v1/auth/me").set(bearer(other.token))).status).toBe(401);
    expect((await post("/auth/login", { email: u.email, password: u.password })).status).toBe(401);
    expect((await post("/auth/login", { email: u.email, password: "Brand-New-Passw0rd!", clientType: "MOBILE" })).status).toBe(200);
  });
});

describe("MFA (TOTP)", () => {
  it("enrols, then requires a valid, non-replayable code at login", async () => {
    const email = uniqueEmail("mfa");
    const u = await createUser(ctx, { email });
    const { token } = await login(ctx, u.email);

    const setup = await ctx.http().post("/api/v1/auth/mfa/setup").set(bearer(token));
    expect(setup.status).toBe(200);
    expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const secret: string = setup.body.secret;
    expect(base32Decode(secret).length).toBe(20);

    // the secret is stored encrypted, never in the clear
    const stored = await ctx.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(stored.mfaSecretEnc).toMatch(/^v1\./);
    expect(stored.mfaSecretEnc).not.toContain(secret);

    expect((await ctx.http().post("/api/v1/auth/mfa/enable").set(bearer(token)).send({ code: "000000" })).status).toBe(400);
    const enable = await ctx.http().post("/api/v1/auth/mfa/enable").set(bearer(token)).send({ code: totp(secret, Date.now()) });
    expect(enable.status).toBe(204);

    const step1 = await post("/auth/login", { email, password: PASSWORD, clientType: "MOBILE" });
    expect(step1.body.status).toBe("MFA_REQUIRED");
    expect(step1.body.accessToken).toBeUndefined();

    // The code that enrolled MFA is already consumed, so it cannot be replayed to sign in.
    const replay = await post("/auth/mfa/login", { mfaToken: step1.body.mfaToken, code: totp(secret, Date.now()), clientType: "MOBILE" });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("INVALID_MFA_CODE");

    // A fresh code from the next time step is accepted.
    const next = await post("/auth/mfa/login", { mfaToken: step1.body.mfaToken, code: totp(secret, Date.now() + 30_000), clientType: "MOBILE" });
    expect(next.status).toBe(200);
    expect(next.body.status).toBe("AUTHENTICATED");
    expect((await ctx.http().get("/api/v1/auth/me").set(bearer(next.body.accessToken))).body.mfaEnabled).toBe(true);

    // the same code cannot be used a second time
    const again = await post("/auth/mfa/login", { mfaToken: step1.body.mfaToken, code: totp(secret, Date.now() + 30_000), clientType: "MOBILE" });
    expect(again.status).toBe(401);
  });

  it("rejects an access token presented as an MFA token and vice versa", async () => {
    const u = await createUser(ctx, {});
    const { token } = await login(ctx, u.email);
    const res = await post("/auth/mfa/login", { mfaToken: token, code: "123456" });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_MFA_TOKEN");

    const mfaUser = await createUser(ctx, {});
    const setupToken = (await login(ctx, mfaUser.email)).token;
    const secret = (await ctx.http().post("/api/v1/auth/mfa/setup").set(bearer(setupToken))).body.secret as string;
    await ctx.http().post("/api/v1/auth/mfa/enable").set(bearer(setupToken)).send({ code: totp(secret, Date.now()) });
    const step1 = await post("/auth/login", { email: mfaUser.email, password: PASSWORD, clientType: "MOBILE" });
    expect((await ctx.http().get("/api/v1/auth/me").set(bearer(step1.body.mfaToken))).status).toBe(401);
  });

  it("locks the account after repeated wrong MFA codes", async () => {
    const u = await createUser(ctx, {});
    const t = (await login(ctx, u.email)).token;
    const secret = (await ctx.http().post("/api/v1/auth/mfa/setup").set(bearer(t))).body.secret as string;
    await ctx.http().post("/api/v1/auth/mfa/enable").set(bearer(t)).send({ code: totp(secret, Date.now()) });
    const step1 = await post("/auth/login", { email: u.email, password: PASSWORD, clientType: "MOBILE" });
    for (let i = 0; i < 5; i++) {
      expect((await post("/auth/mfa/login", { mfaToken: step1.body.mfaToken, code: "000000", clientType: "MOBILE" })).status).toBe(401);
    }
    const locked = await post("/auth/mfa/login", { mfaToken: step1.body.mfaToken, code: totp(secret, Date.now() + 30_000), clientType: "MOBILE" });
    expect(locked.status).toBe(423);
  });

  it("disabling MFA needs both the password and a valid code", async () => {
    const u = await createUser(ctx, {});
    const t = (await login(ctx, u.email)).token;
    const secret = (await ctx.http().post("/api/v1/auth/mfa/setup").set(bearer(t))).body.secret as string;
    await ctx.http().post("/api/v1/auth/mfa/enable").set(bearer(t)).send({ code: totp(secret, Date.now()) });
    const bad = await ctx.http().post("/api/v1/auth/mfa/disable").set(bearer(t)).send({ password: "Wrong-Passw0rd!", code: totp(secret, Date.now() + 30_000) });
    expect(bad.status).toBe(400);
    const ok = await ctx.http().post("/api/v1/auth/mfa/disable").set(bearer(t)).send({ password: PASSWORD, code: totp(secret, Date.now() + 30_000) });
    expect(ok.status).toBe(204);
    expect((await post("/auth/login", { email: u.email, password: PASSWORD, clientType: "MOBILE" })).body.status).toBe("AUTHENTICATED");
  });
});
