import { bearer, createStructure, createTestContext, createUser, login, loginAdmin, PASSWORD, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let adminToken: string;
const api = (path: string) => `/api/v1${path}`;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  adminToken = await loginAdmin(ctx);
});
afterAll(async () => {
  await ctx.close();
});

const roleId = async (key: string) => (await ctx.prisma.role.findUniqueOrThrow({ where: { organizationId_key: { organizationId: ctx.orgId, key } } })).id;

describe("creating users", () => {
  it("returns a one-time temporary password that forces a change at first login", async () => {
    const res = await ctx.http().post(api("/users")).set(bearer(adminToken)).send({
      email: "New.Person@Test.Local",
      displayName: "New Person",
      grants: [{ roleId: await roleId("EMPLOYEE"), scopeType: "SELF" }],
    });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe("new.person@test.local");
    expect(res.body.user.mustChangePassword).toBe(true);
    expect(res.body.user.passwordHash).toBeUndefined();
    const temp: string = res.body.temporaryPassword;

    const stored = await ctx.prisma.user.findUniqueOrThrow({ where: { email: "new.person@test.local" } });
    expect(stored.passwordHash).not.toContain(temp);

    const { token } = await login(ctx, "new.person@test.local", temp);
    const me = await ctx.http().get(api("/auth/me")).set(bearer(token));
    expect(me.body.mustChangePassword).toBe(true);
    expect(me.body.grants).toEqual([expect.objectContaining({ roleKey: "EMPLOYEE", scopeType: "SELF" })]);
  });

  it("rejects duplicate emails and bad grant shapes", async () => {
    await createUser(ctx, { email: "taken@test.local" });
    const dup = await ctx.http().post(api("/users")).set(bearer(adminToken)).send({ email: "taken@test.local", displayName: "X" });
    expect(dup.status).toBe(409);
    const badScope = await ctx.http().post(api("/users")).set(bearer(adminToken)).send({
      email: "scope@test.local",
      displayName: "X",
      grants: [{ roleId: await roleId("CENTRE_MANAGER"), scopeType: "CENTRE" }],
    });
    expect(badScope.status).toBe(422);
  });

  it("rejects grants pointing at a centre that does not exist", async () => {
    const res = await ctx.http().post(api("/users")).set(bearer(adminToken)).send({
      email: "ghost@test.local",
      displayName: "Ghost",
      grants: [{ roleId: await roleId("CENTRE_MANAGER"), scopeType: "CENTRE", centreId: "0190a5d2-7b1c-7cc0-8f4e-3b2f5a1d9e10" }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("CENTRE_NOT_FOUND");
    expect(await ctx.prisma.user.count({ where: { email: "ghost@test.local" } })).toBe(0);
  });

  it("never exposes secrets in list or detail responses", async () => {
    const list = await ctx.http().get(api("/users")).set(bearer(adminToken));
    const text = JSON.stringify(list.body);
    expect(text).not.toMatch(/passwordHash|mfaSecret|argon2id/);
    expect(list.body.items.length).toBeGreaterThan(0);
  });
});

describe("privilege escalation", () => {
  async function hrAdminToken() {
    const u = await createUser(ctx, { grants: [{ roleKey: "HR_ADMIN" }] });
    return (await login(ctx, u.email)).token;
  }

  it("a role manager cannot grant Super Admin (permissions they do not hold)", async () => {
    const mgr = await ctx.prisma.role.create({ data: { organizationId: ctx.orgId, key: "GRANT_ONLY", name: "Grant only" } });
    const perms = await ctx.prisma.permission.findMany({ where: { code: { in: ["role:read", "role:manage", "user:read"] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: mgr.id, permissionId: p.id })) });
    const m = await createUser(ctx, { grants: [{ roleKey: "GRANT_ONLY", scopeType: "ORGANIZATION" }] });
    const { token } = await login(ctx, m.email);
    const target = await createUser(ctx, {});
    const res = await ctx.http().put(api(`/users/${target.id}/grants`)).set(bearer(token)).send({
      grants: [{ roleId: await roleId("SUPER_ADMIN"), scopeType: "ORGANIZATION" }],
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("PRIVILEGE_ESCALATION");
    expect(await ctx.prisma.userRoleAssignment.count({ where: { userId: target.id } })).toBe(0);
  });

  it("HR admin cannot be granted role:manage, so cannot edit grants at all", async () => {
    const hr = await hrAdminToken();
    const target = await createUser(ctx, {});
    // HR_ADMIN lacks role:manage in the default catalog, so the endpoint is closed to them.
    const res = await ctx.http().put(api(`/users/${target.id}/grants`)).set(bearer(hr)).send({ grants: [] });
    expect(res.status).toBe(403);
  });

  it("a role manager cannot mint a custom role with permissions they lack", async () => {
    const mgr = await ctx.prisma.role.create({ data: { organizationId: ctx.orgId, key: "ROLE_MANAGER", name: "Role manager" } });
    const perms = await ctx.prisma.permission.findMany({ where: { code: { in: ["role:read", "role:manage", "user:read"] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: mgr.id, permissionId: p.id })) });
    const u = await createUser(ctx, { grants: [{ roleKey: "ROLE_MANAGER", scopeType: "ORGANIZATION" }] });
    const { token } = await login(ctx, u.email);

    const forbidden = await ctx.http().post(api("/roles")).set(bearer(token)).send({ key: "SNEAKY", name: "Sneaky", permissions: ["employee:read_compensation"] });
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe("PRIVILEGE_ESCALATION");

    const fine = await ctx.http().post(api("/roles")).set(bearer(token)).send({ key: "VIEWER", name: "Viewer", permissions: ["user:read"] });
    expect(fine.status).toBe(201);

    // and cannot widen an existing role beyond what they hold
    const widen = await ctx.http().put(api(`/roles/${fine.body.id}/permissions`)).set(bearer(token)).send({ permissions: ["user:read", "audit:read"] });
    expect(widen.status).toBe(403);
    // narrowing is always fine
    const narrow = await ctx.http().put(api(`/roles/${fine.body.id}/permissions`)).set(bearer(token)).send({ permissions: [] });
    expect(narrow.status).toBe(200);
  });

  it("a centre-scoped holder cannot hand out the same role organization-wide", async () => {
    const mgr = await ctx.prisma.role.create({ data: { organizationId: ctx.orgId, key: "SCOPED_MANAGER", name: "Scoped manager" } });
    const perms = await ctx.prisma.permission.findMany({ where: { code: { in: ["role:manage", "user:manage", "user:read", "role:read", "centre:read"] } } });
    await ctx.prisma.rolePermission.createMany({ data: perms.map((p) => ({ roleId: mgr.id, permissionId: p.id })) });
    // role:manage held only for centre C1 means the organization-wide endpoints reject outright
    const u = await createUser(ctx, { grants: [{ roleKey: "SCOPED_MANAGER", scopeType: "CENTRE", centreId: s.c1.id }] });
    const { token } = await login(ctx, u.email);
    const target = await createUser(ctx, {});
    const res = await ctx.http().put(api(`/users/${target.id}/grants`)).set(bearer(token)).send({
      grants: [{ roleId: mgr.id, scopeType: "ORGANIZATION" }],
    });
    expect(res.status).toBe(403);
  });

  it("system role permissions can be edited, but Super Admin is protected", async () => {
    const superId = await roleId("SUPER_ADMIN");
    const res = await ctx.http().put(api(`/roles/${superId}/permissions`)).set(bearer(adminToken)).send({ permissions: [] });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("ROLE_PROTECTED");
    const del = await ctx.http().delete(api(`/roles/${superId}`)).set(bearer(adminToken));
    expect(del.status).toBe(409);
  });
});

describe("last Super Admin protection", () => {
  it("cannot disable or demote the only active Super Admin", async () => {
    const admin = await ctx.prisma.user.findUniqueOrThrow({ where: { email: "root@test.local" } });
    const self = await ctx.http().patch(api(`/users/${admin.id}/status`)).set(bearer(adminToken)).send({ status: "DISABLED" });
    expect(self.status).toBe(409);

    // a second super admin disabling the first is only allowed while another stays active
    const second = await createUser(ctx, { grants: [{ roleKey: "SUPER_ADMIN" }] });
    const secondToken = (await login(ctx, second.email)).token;
    expect((await ctx.http().patch(api(`/users/${admin.id}/status`)).set(bearer(secondToken)).send({ status: "DISABLED" })).status).toBe(200);
    // now `second` is the last one: demoting themselves is refused
    const demote = await ctx.http().put(api(`/users/${second.id}/grants`)).set(bearer(secondToken)).send({ grants: [] });
    expect(demote.status).toBe(409);
    expect(demote.body.error.code).toBe("LAST_SUPER_ADMIN");
    // re-enable for the remaining tests (disabling revoked the admin's sessions, so sign in again)
    await ctx.prisma.user.update({ where: { id: admin.id }, data: { status: "ACTIVE" } });
    adminToken = await loginAdmin(ctx);
  });
});

describe("account administration", () => {
  it("disabling revokes sessions and blocks sign-in; enabling restores it and clears lockout", async () => {
    const u = await createUser(ctx, {});
    const { token } = await login(ctx, u.email);
    const off = await ctx.http().patch(api(`/users/${u.id}/status`)).set(bearer(adminToken)).send({ status: "DISABLED" });
    expect(off.body.status).toBe("DISABLED");
    expect((await ctx.http().get(api("/auth/me")).set(bearer(token))).status).toBe(401);
    expect((await ctx.http().post(api("/auth/login")).send({ email: u.email, password: PASSWORD })).status).toBe(401);

    await ctx.prisma.user.update({ where: { id: u.id }, data: { lockedUntil: new Date(Date.now() + 600_000), failedLoginCount: 3 } });
    await ctx.http().patch(api(`/users/${u.id}/status`)).set(bearer(adminToken)).send({ status: "ACTIVE" });
    expect((await login(ctx, u.email)).token).toBeTruthy();
  });

  it("admin cannot disable their own account", async () => {
    const me = await ctx.prisma.user.findUniqueOrThrow({ where: { email: "root@test.local" } });
    const res = await ctx.http().patch(api(`/users/${me.id}/status`)).set(bearer(adminToken)).send({ status: "DISABLED" });
    expect(res.status).toBe(409);
  });

  it("resetting a password issues a new one-time password and signs the user out", async () => {
    const u = await createUser(ctx, {});
    const { token } = await login(ctx, u.email);
    const res = await ctx.http().post(api(`/users/${u.id}/reset-password`)).set(bearer(adminToken));
    expect(res.status).toBe(200);
    expect((await ctx.http().get(api("/auth/me")).set(bearer(token))).status).toBe(401);
    expect((await ctx.http().post(api("/auth/login")).send({ email: u.email, password: PASSWORD })).status).toBe(401);
    const again = await login(ctx, u.email, res.body.temporaryPassword);
    expect((await ctx.http().get(api("/auth/me")).set(bearer(again.token))).body.mustChangePassword).toBe(true);
  });

  it("admin can revoke all sessions and see login history", async () => {
    const u = await createUser(ctx, {});
    const a = await login(ctx, u.email);
    await login(ctx, u.email);
    const res = await ctx.http().post(api(`/users/${u.id}/revoke-sessions`)).set(bearer(adminToken));
    expect(res.body.revoked).toBe(2);
    expect((await ctx.http().get(api("/auth/me")).set(bearer(a.token))).status).toBe(401);
    const history = await ctx.http().get(api(`/users/${u.id}/login-history`)).set(bearer(adminToken));
    expect(history.body.items.filter((h: { success: boolean }) => h.success)).toHaveLength(2);
  });

  it("only holders of session:revoke_any can revoke others' sessions", async () => {
    const hr = await createUser(ctx, { grants: [{ roleKey: "HR_ADMIN" }] });
    const target = await createUser(ctx, {});
    const { token } = await login(ctx, hr.email);
    expect((await ctx.http().post(api(`/users/${target.id}/revoke-sessions`)).set(bearer(token))).status).toBe(403);
  });
});

describe("role changes take effect immediately", () => {
  it("revoking a grant removes access on the very next request", async () => {
    const u = await createUser(ctx, { grants: [{ roleKey: "AUDITOR" }] });
    const { token } = await login(ctx, u.email);
    expect((await ctx.http().get(api("/audit-logs")).set(bearer(token))).status).toBe(200);
    await ctx.http().put(api(`/users/${u.id}/grants`)).set(bearer(adminToken)).send({ grants: [] });
    expect((await ctx.http().get(api("/audit-logs")).set(bearer(token))).status).toBe(403);
  });

  it("removing a permission from a role applies to its holders immediately", async () => {
    const role = await ctx.http().post(api("/roles")).set(bearer(adminToken)).send({ key: "TEMP_AUDIT", name: "Temp audit", permissions: ["audit:read"] });
    const u = await createUser(ctx, { grants: [{ roleKey: "TEMP_AUDIT", scopeType: "ORGANIZATION" }] });
    const { token } = await login(ctx, u.email);
    expect((await ctx.http().get(api("/audit-logs")).set(bearer(token))).status).toBe(200);
    await ctx.http().put(api(`/roles/${role.body.id}/permissions`)).set(bearer(adminToken)).send({ permissions: [] });
    expect((await ctx.http().get(api("/audit-logs")).set(bearer(token))).status).toBe(403);
    // in-use roles cannot be deleted; unused custom roles can
    expect((await ctx.http().delete(api(`/roles/${role.body.id}`)).set(bearer(adminToken))).status).toBe(409);
    await ctx.prisma.userRoleAssignment.deleteMany({ where: { roleId: role.body.id } });
    expect((await ctx.http().delete(api(`/roles/${role.body.id}`)).set(bearer(adminToken))).status).toBe(204);
  });

  it("rejects unknown permission codes", async () => {
    const res = await ctx.http().post(api("/roles")).set(bearer(adminToken)).send({ key: "BAD", name: "Bad", permissions: ["made:up"] });
    expect(res.status).toBe(422);
  });
});
