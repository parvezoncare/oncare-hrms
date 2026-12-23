import { verhoeffCheckDigit } from "@peopleos/validation";
import { bearer, createStructure, createTestContext, createUser, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;

// One department and one post per centre.
const dept: Record<string, string> = {};
const post: Record<string, string> = {};

const aadhaar = (() => {
  const body = "23412341234";
  return body + verhoeffCheckDigit(body);
})();
const aadhaar2 = (() => {
  const body = "56785678567";
  return body + verhoeffCheckDigit(body);
})();

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  for (const [key, centre] of [["c1", s.c1], ["c2", s.c2]] as const) {
    const d = await ctx.prisma.department.create({ data: { organizationId: ctx.orgId, centreId: centre.id, code: "NUR", name: `Nursing ${key}` } });
    dept[key] = d.id;
    post[key] = (await ctx.prisma.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, code: "SN", name: `Staff Nurse ${key}` } })).id;
  }
});
afterAll(async () => {
  await ctx.close();
});
beforeEach(() => {
  ctx.outbox.length = 0;
});

let n = 0;
const body = (over: Record<string, unknown> = {}, centre: "c1" | "c2" = "c1") => ({
  firstName: "Asha",
  lastName: `Verma${++n}`,
  gender: "FEMALE",
  dateOfBirth: "1995-04-12",
  mobile: "9876543210",
  dateOfJoining: "2025-06-01",
  centreId: centre === "c1" ? s.c1.id : s.c2.id,
  departmentId: dept[centre],
  designationId: post[centre],
  employmentType: "FULL_TIME",
  ...over,
});
const create = (token: string, over: Record<string, unknown> = {}, centre: "c1" | "c2" = "c1") => ctx.http().post(api("/employees")).set(bearer(token)).send(body(over, centre));

async function userWith(roleKey: string, scope: { scopeType: "ORGANIZATION" | "CENTRE" | "TEAM" | "SELF"; centreId?: string }, employeeId?: string) {
  const u = await createUser(ctx, { grants: [{ roleKey, ...scope }], employeeId });
  return { ...u, token: (await login(ctx, u.email)).token };
}

describe("creating employees", () => {
  it("generates ONC-001, ONC-002 ... and stores the joining terms as the first employment", async () => {
    const a = await create(admin);
    const b = await create(admin);
    expect(a.status).toBe(201);
    expect(a.body.employeeCode).toBe("ONC-001");
    expect(b.body.employeeCode).toBe("ONC-002");
    expect(a.body.employment).toMatchObject({ effectiveFrom: "2025-06-01", effectiveTo: null, employmentType: "FULL_TIME", centre: { id: s.c1.id } });
    expect(a.body.mobile).toBe("9876543210");
    expect(a.body.missingForPayroll).toEqual(["PAN", "Aadhaar", "Bank account"]);
  });

  it("gives concurrent hires distinct, gap-free codes", async () => {
    const before = await ctx.prisma.employee.count();
    const results = await Promise.all(Array.from({ length: 6 }, () => create(admin)));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const codes = results.map((r) => r.body.employeeCode as string);
    expect(new Set(codes).size).toBe(6);
    const nums = codes.map((c) => Number(c.slice(4))).sort((x, y) => x - y);
    expect(nums).toEqual(Array.from({ length: 6 }, (_, i) => before + 1 + i));
  });

  it("follows the organization's code settings", async () => {
    await ctx.prisma.organization.update({ where: { id: ctx.orgId }, data: { employeeCodePrefix: "HO-", employeeCodePadding: 4 } });
    const r = await create(admin);
    expect(r.body.employeeCode).toMatch(/^HO-\d{4}$/);
    await ctx.prisma.organization.update({ where: { id: ctx.orgId }, data: { employeeCodePrefix: "ONC-", employeeCodePadding: 3 } });
  });

  it("rejects missing mandatory details, bad dates and under-age employees", async () => {
    const res = await ctx.http().post(api("/employees")).set(bearer(admin)).send({ firstName: "Only" });
    expect(res.status).toBe(422);
    const missing = res.body.error.details.map((d: { path: string }) => d.path);
    expect(missing).toEqual(expect.arrayContaining(["lastName", "gender", "dateOfBirth", "mobile", "dateOfJoining", "centreId", "departmentId", "designationId", "employmentType"]));

    expect((await create(admin, { mobile: "12345" })).status).toBe(422);
    expect((await create(admin, { dateOfBirth: "2015-01-01" })).status).toBe(422);
    expect((await create(admin, { dateOfBirth: "1995-02-31" })).status).toBe(422);
  });

  it("keeps centre, department and post consistent", async () => {
    const wrongDept = await create(admin, { departmentId: dept.c2 });
    expect(wrongDept.status).toBe(400);
    expect(wrongDept.body.error.code).toBe("DEPARTMENT_NOT_IN_CENTRE");
    const wrongPost = await create(admin, { designationId: post.c2 });
    expect(wrongPost.body.error.code).toBe("POST_NOT_IN_DEPARTMENT");
    const ghostManager = await create(admin, { reportingManagerId: "0190a5d2-7b1c-7cc0-8f4e-3b2f5a1d9e10" });
    expect(ghostManager.body.error.code).toBe("MANAGER_NOT_FOUND");
  });

  it("does not create a half-finished record when validation fails (no code is wasted)", async () => {
    const before = await ctx.prisma.organization.findUniqueOrThrow({ where: { id: ctx.orgId } });
    await create(admin, { departmentId: dept.c2 });
    const after = await ctx.prisma.organization.findUniqueOrThrow({ where: { id: ctx.orgId } });
    expect(after.employeeCodeNext).toBe(before.employeeCodeNext);
  });

  it("rejects a duplicate work email", async () => {
    await create(admin, { workEmail: "dup@oncare.test" });
    const dup = await create(admin, { workEmail: "DUP@oncare.test" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("EMAIL_IN_USE");
  });

  it("records the hire in the audit log without identity numbers", async () => {
    const r = await create(admin, { pan: "PQRST6789K", aadhaar: aadhaar2, workEmail: "audit1@oncare.test" });
    expect(r.status).toBe(201);
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: "employee.create", entityId: r.body.id } });
    const dump = JSON.stringify(log.changes);
    expect(dump).not.toContain("PQRST6789K");
    expect(dump).not.toContain(aadhaar2);
    expect(log.changes).toMatchObject({ employeeCode: r.body.employeeCode, sensitiveFieldsProvided: ["pan", "aadhaar"] });
  });
});

describe("identity and bank details", () => {
  let id: string;
  beforeAll(async () => {
    const r = await create(admin, { pan: "abcde1234f", aadhaar, uan: "100200300400", bankName: "SBI", bankAccountHolder: "Asha Verma", bankAccountNumber: "123456789012", bankIfsc: "sbin0001234", workEmail: "sens@oncare.test" });
    expect(r.status).toBe(201);
    id = r.body.id;
  });

  it("encrypts them at rest and keeps only the last four characters in the clear", async () => {
    const row = await ctx.prisma.employee.findUniqueOrThrow({ where: { id } });
    expect(row.panEnc).toMatch(/^v1\./);
    expect(row.aadhaarEnc).toMatch(/^v1\./);
    expect(row.bankAccountEnc).toMatch(/^v1\./);
    const raw = JSON.stringify(row);
    for (const secret of ["ABCDE1234F", aadhaar, "123456789012"]) expect(raw).not.toContain(secret);
    expect([row.panLast4, row.aadhaarLast4, row.bankAccountLast4]).toEqual(["234F", aadhaar.slice(-4), "9012"]);
    expect(row.panHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("shows full values only to holders of employee:read_sensitive", async () => {
    const full = await ctx.http().get(api(`/employees/${id}`)).set(bearer(admin));
    expect(full.body.sensitive).toMatchObject({ revealed: true, pan: "ABCDE1234F", aadhaar, bankAccountNumber: "123456789012", bankIfsc: "SBIN0001234", bankName: "SBI" });
    expect(full.body.missingForPayroll).toEqual([]);

    const auditor = await userWith("AUDITOR", { scopeType: "ORGANIZATION" });
    const masked = await ctx.http().get(api(`/employees/${id}`)).set(bearer(auditor.token));
    expect(masked.status).toBe(200);
    expect(masked.body.sensitive.revealed).toBe(false);
    expect(masked.body.sensitive).toMatchObject({ pan: "XXXXXX234F", aadhaar: `XXXXXXXX${aadhaar.slice(-4)}`, bankAccountNumber: "XXXXXXXX9012", bankName: null, bankIfsc: null });
    const text = JSON.stringify(masked.body);
    for (const secret of ["ABCDE1234F", aadhaar, "123456789012", "SBIN0001234", "100200300400"]) expect(text).not.toContain(secret);
  });

  it("is not exposed in list responses", async () => {
    const list = await ctx.http().get(api("/employees?pageSize=100")).set(bearer(admin));
    const text = JSON.stringify(list.body);
    for (const secret of ["ABCDE1234F", aadhaar, "123456789012"]) expect(text).not.toContain(secret);
  });

  it("detects duplicate PAN and Aadhaar without revealing them", async () => {
    const dupPan = await create(admin, { pan: "ABCDE1234F" });
    expect(dupPan.status).toBe(409);
    expect(dupPan.body.error.code).toBe("PAN_IN_USE");
    const dupAadhaar = await create(admin, { aadhaar });
    expect(dupAadhaar.body.error.code).toBe("AADHAAR_IN_USE");
  });

  it("rejects an Aadhaar with a bad checksum and an incomplete bank pair", async () => {
    const wrong = aadhaar.slice(0, 11) + ((Number(aadhaar[11]) + 1) % 10);
    expect((await create(admin, { aadhaar: wrong })).status).toBe(422);
    expect((await create(admin, { bankAccountNumber: "123456789012" })).status).toBe(422);
  });

  it("lets an HR executive hire people but not enter identity numbers", async () => {
    const hr = await userWith("HR_EXECUTIVE", { scopeType: "CENTRE", centreId: s.c1.id });
    expect((await create(hr.token)).status).toBe(201);
    expect((await create(hr.token, { pan: "LMNOP4321Q" })).status).toBe(403);
  });
});

describe("updating", () => {
  it("replaces personal details, keeps stored identity numbers when left blank, and audits only field names", async () => {
    const created = await create(admin, { pan: "ZYXWV9876U", workEmail: "upd@oncare.test" });
    const id = created.body.id as string;
    const payload = {
      firstName: "Asha",
      lastName: "Verma-Singh",
      gender: "FEMALE",
      dateOfBirth: "1995-04-12",
      mobile: "9000000001",
      maritalStatus: "MARRIED",
      workEmail: "upd@oncare.test",
      emergencyContactName: "Ravi",
      emergencyContactRelation: "Husband",
      emergencyContactPhone: "9000000002",
    };
    const res = await ctx.http().put(api(`/employees/${id}`)).set(bearer(admin)).send(payload);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ lastName: "Verma-Singh", mobile: "9000000001", maritalStatus: "MARRIED", emergencyContactName: "Ravi" });
    expect(res.body.sensitive.pan).toBe("ZYXWV9876U"); // untouched

    const changed = await ctx.http().put(api(`/employees/${id}`)).set(bearer(admin)).send({ ...payload, pan: "ZYXWV9876V" });
    expect(changed.body.sensitive.pan).toBe("ZYXWV9876V");
    const log = await ctx.prisma.auditLog.findFirstOrThrow({ where: { action: "employee.update", entityId: id }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(log.changes)).not.toContain("ZYXWV9876");
    expect(log.changes).toMatchObject({ sensitiveFieldsChanged: ["pan"] });
  });

  it("refuses to change identity numbers without the sensitive permission", async () => {
    const created = await create(admin, { workEmail: "upd2@oncare.test" });
    const hr = await userWith("HR_EXECUTIVE", { scopeType: "CENTRE", centreId: s.c1.id });
    const payload = { firstName: "A", lastName: "B", gender: "FEMALE", dateOfBirth: "1995-04-12", mobile: "9000000003" };
    expect((await ctx.http().put(api(`/employees/${created.body.id}`)).set(bearer(hr.token)).send({ ...payload, pan: "ZYXWV9876T" })).status).toBe(403);
    expect((await ctx.http().put(api(`/employees/${created.body.id}`)).set(bearer(hr.token)).send(payload)).status).toBe(200);
  });
});

describe("centre scope", () => {
  it("shows an HR executive only their centre and answers 404 for others", async () => {
    const mine = await create(admin, { workEmail: "mine@oncare.test" }, "c1");
    const theirs = await create(admin, { workEmail: "theirs@oncare.test" }, "c2");
    const hr = await userWith("HR_EXECUTIVE", { scopeType: "CENTRE", centreId: s.c1.id });

    const list = await ctx.http().get(api("/employees?pageSize=100")).set(bearer(hr.token));
    const centres = new Set(list.body.items.map((e: { employment: { centre: { code: string } } }) => e.employment.centre.code));
    expect([...centres]).toEqual(["C1"]);
    expect((await ctx.http().get(api(`/employees/${mine.body.id}`)).set(bearer(hr.token))).status).toBe(200);
    expect((await ctx.http().get(api(`/employees/${theirs.body.id}`)).set(bearer(hr.token))).status).toBe(404);
    expect((await ctx.http().get(api(`/employees/${theirs.body.id}/employment-history`)).set(bearer(hr.token))).status).toBe(404);
    expect((await ctx.http().put(api(`/employees/${theirs.body.id}`)).set(bearer(hr.token)).send({ firstName: "X", lastName: "Y", gender: "MALE", dateOfBirth: "1990-01-01", mobile: "9000000004" })).status).toBe(404);
    expect((await ctx.http().patch(api(`/employees/${theirs.body.id}/status`)).set(bearer(hr.token)).send({ status: "ARCHIVED" })).status).toBe(403);
    expect((await create(hr.token, {}, "c2")).status).toBe(403);
  });

  it("cannot move someone into a centre outside the caller's scope", async () => {
    const e = await create(admin, { workEmail: "mover@oncare.test" }, "c1");
    const hr = await userWith("HR_EXECUTIVE", { scopeType: "CENTRE", centreId: s.c1.id });
    const res = await ctx.http().post(api(`/employees/${e.body.id}/transfer`)).set(bearer(hr.token)).send({
      effectiveFrom: "2026-01-01",
      centreId: s.c2.id,
      departmentId: dept.c2,
      designationId: post.c2,
      employmentType: "FULL_TIME",
    });
    expect(res.status).toBe(403);
    expect((await ctx.prisma.employment.count({ where: { employeeId: e.body.id } }))).toBe(1);
  });

  it("employees without any employee-read permission get nothing", async () => {
    const u = await userWith("RECRUITER", { scopeType: "ORGANIZATION" });
    expect((await ctx.http().get(api("/employees")).set(bearer(u.token))).status).toBe(403);
  });
});

describe("team and self scope", () => {
  let manager: { id: string };
  let report: { id: string };
  let grand: { id: string };
  let peer: { id: string };
  beforeAll(async () => {
    manager = (await create(admin, { workEmail: "mgr@oncare.test" })).body;
    report = (await create(admin, { workEmail: "rep@oncare.test", reportingManagerId: manager.id })).body;
    grand = (await create(admin, { workEmail: "grand@oncare.test", reportingManagerId: report.id })).body;
    peer = (await create(admin, { workEmail: "peer@oncare.test" })).body;
  });

  it("a reporting manager sees direct and indirect reports, not peers or themself unless linked", async () => {
    const m = await userWith("REPORTING_MANAGER", { scopeType: "TEAM" }, manager.id);
    const list = await ctx.http().get(api("/employees?pageSize=100")).set(bearer(m.token));
    const ids = list.body.items.map((e: { id: string }) => e.id).sort();
    expect(ids).toEqual([report.id, grand.id].sort());
    expect((await ctx.http().get(api(`/employees/${grand.id}`)).set(bearer(m.token))).status).toBe(200);
    expect((await ctx.http().get(api(`/employees/${peer.id}`)).set(bearer(m.token))).status).toBe(404);
  });

  it("an employee with self scope sees only their own record", async () => {
    const me = await userWith("EMPLOYEE", { scopeType: "SELF" }, report.id);
    const list = await ctx.http().get(api("/employees")).set(bearer(me.token));
    expect(list.body.items.map((e: { id: string }) => e.id)).toEqual([report.id]);
    expect((await ctx.http().get(api(`/employees/${manager.id}`)).set(bearer(me.token))).status).toBe(404);
    // self scope never reveals identity numbers
    expect((await ctx.http().get(api(`/employees/${report.id}`)).set(bearer(me.token))).body.sensitive.revealed).toBe(false);
  });

  it("a self-scoped account that is not linked to an employee sees an empty list", async () => {
    const lonely = await userWith("EMPLOYEE", { scopeType: "SELF" });
    const list = await ctx.http().get(api("/employees")).set(bearer(lonely.token));
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(0);
  });
});

describe("transfers and history", () => {
  it("closes the old terms the day before and keeps both in the history", async () => {
    const e = (await create(admin, { workEmail: "hist@oncare.test" })).body;
    const res = await ctx.http().post(api(`/employees/${e.id}/transfer`)).set(bearer(admin)).send({
      effectiveFrom: "2026-02-01",
      centreId: s.c2.id,
      departmentId: dept.c2,
      designationId: post.c2,
      employmentType: "CONTRACT",
      reason: "Transfer to Centre Two",
    });
    expect(res.status).toBe(200);
    expect(res.body.employment).toMatchObject({ effectiveFrom: "2026-02-01", employmentType: "CONTRACT", centre: { id: s.c2.id } });

    const history = await ctx.http().get(api(`/employees/${e.id}/employment-history`)).set(bearer(admin));
    expect(history.body.items.map((h: { centre: { code: string }; effectiveFrom: string; effectiveTo: string | null }) => [h.centre.code, h.effectiveFrom, h.effectiveTo])).toEqual([
      ["C2", "2026-02-01", null],
      ["C1", "2025-06-01", "2026-01-31"],
    ]);
    expect(await ctx.prisma.auditLog.count({ where: { action: "employee.transfer", entityId: e.id } })).toBe(1);
  });

  it("rejects dates that do not move forward, and inconsistent terms", async () => {
    const e = (await create(admin, { workEmail: "hist2@oncare.test" })).body;
    const terms = { centreId: s.c1.id, departmentId: dept.c1, designationId: post.c1, employmentType: "FULL_TIME" };
    const same = await ctx.http().post(api(`/employees/${e.id}/transfer`)).set(bearer(admin)).send({ effectiveFrom: "2025-06-01", ...terms });
    expect(same.body.error.code).toBe("TRANSFER_DATE_INVALID");
    const bad = await ctx.http().post(api(`/employees/${e.id}/transfer`)).set(bearer(admin)).send({ effectiveFrom: "2026-03-01", ...terms, departmentId: dept.c2 });
    expect(bad.body.error.code).toBe("DEPARTMENT_NOT_IN_CENTRE");
    expect(await ctx.prisma.employment.count({ where: { employeeId: e.id } })).toBe(1);
  });

  it("prevents reporting loops and self-reporting", async () => {
    const a = (await create(admin, { workEmail: "loopa@oncare.test" })).body;
    const b = (await create(admin, { workEmail: "loopb@oncare.test", reportingManagerId: a.id })).body;
    const c = (await create(admin, { workEmail: "loopc@oncare.test", reportingManagerId: b.id })).body;
    const terms = { effectiveFrom: "2026-04-01", centreId: s.c1.id, departmentId: dept.c1, designationId: post.c1, employmentType: "FULL_TIME" };
    const loop = await ctx.http().post(api(`/employees/${a.id}/transfer`)).set(bearer(admin)).send({ ...terms, reportingManagerId: c.id });
    expect(loop.body.error.code).toBe("MANAGER_CYCLE");
    const self = await ctx.http().post(api(`/employees/${a.id}/transfer`)).set(bearer(admin)).send({ ...terms, reportingManagerId: a.id });
    expect(self.body.error.code).toBe("MANAGER_IS_SELF");
  });
});

describe("archive and login", () => {
  it("cannot archive a manager who still has active reports", async () => {
    const m = (await create(admin, { workEmail: "boss@oncare.test" })).body;
    await create(admin, { workEmail: "sub@oncare.test", reportingManagerId: m.id });
    const res = await ctx.http().patch(api(`/employees/${m.id}/status`)).set(bearer(admin)).send({ status: "ARCHIVED" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("HAS_ACTIVE_REPORTS");
  });

  it("gives an employee a sign-in, emails an invitation, and scopes it to their own record", async () => {
    const e = (await create(admin, { workEmail: "login@oncare.test" })).body;
    const res = await ctx.http().post(api(`/employees/${e.id}/login`)).set(bearer(admin)).send({});
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: "login@oncare.test", employeeId: e.id, mustChangePassword: true });
    expect(res.body.user.grants[0]).toMatchObject({ scopeType: "SELF", role: { key: "EMPLOYEE" } });
    expect(ctx.outbox.find((m) => m.to === "login@oncare.test")?.subject).toBe("Welcome to Oncare HRMS: set your password");

    const { token } = await login(ctx, "login@oncare.test", res.body.temporaryPassword).catch(() => ({ token: "" }));
    expect(token).toBeTruthy();
    expect((await ctx.http().post(api(`/employees/${e.id}/login`)).set(bearer(admin)).send({})).body.error.code).toBe("LOGIN_EXISTS");
    expect((await ctx.http().get(api(`/employees/${e.id}`)).set(bearer(admin))).body.hasLogin).toBe(true);
  });

  it("needs an email address before a sign-in can be created", async () => {
    const e = (await create(admin)).body;
    const res = await ctx.http().post(api(`/employees/${e.id}/login`)).set(bearer(admin)).send({});
    expect(res.body.error.code).toBe("EMAIL_REQUIRED");
  });

  it("archiving signs the person out and disables their login; restoring does not re-enable it", async () => {
    const e = (await create(admin, { workEmail: "leaver@oncare.test" })).body;
    const made = await ctx.http().post(api(`/employees/${e.id}/login`)).set(bearer(admin)).send({ sendInvite: false });
    const session = await ctx.http().post(api("/auth/login")).send({ email: "leaver@oncare.test", password: made.body.temporaryPassword, clientType: "MOBILE" });
    const archived = await ctx.http().patch(api(`/employees/${e.id}/status`)).set(bearer(admin)).send({ status: "ARCHIVED" });
    expect(archived.body.status).toBe("ARCHIVED");
    expect((await ctx.http().get(api("/auth/me")).set(bearer(session.body.accessToken))).status).toBe(401);
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { email: "leaver@oncare.test" } })).status).toBe("DISABLED");
    const restored = await ctx.http().patch(api(`/employees/${e.id}/status`)).set(bearer(admin)).send({ status: "ACTIVE" });
    expect(restored.body.status).toBe("ACTIVE");
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { email: "leaver@oncare.test" } })).status).toBe("DISABLED");
    // archived employees cannot be transferred
    await ctx.http().patch(api(`/employees/${e.id}/status`)).set(bearer(admin)).send({ status: "ARCHIVED" });
    const t = await ctx.http().post(api(`/employees/${e.id}/transfer`)).set(bearer(admin)).send({ effectiveFrom: "2027-01-01", centreId: s.c1.id, departmentId: dept.c1, designationId: post.c1, employmentType: "FULL_TIME" });
    expect(t.body.error.code).toBe("EMPLOYEE_INACTIVE");
  });
});

describe("searching and filtering", () => {
  it("filters by text, centre, status and paginates", async () => {
    const x = (await create(admin, { firstName: "Zubin", lastName: "Searchable", workEmail: "zubin@oncare.test", mobile: "9111111111" }, "c2")).body;
    const byName = await ctx.http().get(api("/employees?search=zubin%20searchable")).set(bearer(admin));
    expect(byName.body.items.map((e: { id: string }) => e.id)).toEqual([x.id]);
    expect((await ctx.http().get(api("/employees?search=9111111111")).set(bearer(admin))).body.total).toBe(1);
    expect((await ctx.http().get(api(`/employees?search=${x.employeeCode}`)).set(bearer(admin))).body.items[0].id).toBe(x.id);

    const c2 = await ctx.http().get(api(`/employees?centreId=${s.c2.id}&pageSize=100`)).set(bearer(admin));
    expect(c2.body.items.every((e: { employment: { centre: { id: string } } }) => e.employment.centre.id === s.c2.id)).toBe(true);
    const page1 = await ctx.http().get(api("/employees?pageSize=5&page=1")).set(bearer(admin));
    const page2 = await ctx.http().get(api("/employees?pageSize=5&page=2")).set(bearer(admin));
    expect(page1.body.items).toHaveLength(5);
    expect(page1.body.items[0].id).not.toBe(page2.body.items[0].id);
    expect((await ctx.http().get(api("/employees?status=ARCHIVED")).set(bearer(admin))).body.items.every((e: { status: string }) => e.status === "ARCHIVED")).toBe(true);
    expect((await ctx.http().get(api("/employees?pageSize=1000")).set(bearer(admin))).status).toBe(422);
  });
});
