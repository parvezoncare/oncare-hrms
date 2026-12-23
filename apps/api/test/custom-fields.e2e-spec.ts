import { bearer, createStructure, createTestContext, createUser, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;
let centreDept: string;
let centrePost: string;
let n = 0;

const post = (t: string, p: string, b: Record<string, unknown> = {}) => ctx.http().post(api(p)).set(bearer(t)).send(b);
const put = (t: string, p: string, b: Record<string, unknown> = {}) => ctx.http().put(api(p)).set(bearer(t)).send(b);
const get = (t: string, p: string) => ctx.http().get(api(p)).set(bearer(t));

const hire = (token: string, customFields?: Record<string, unknown>) =>
  post(token, "/employees", {
    firstName: "Asha",
    lastName: `Fields${++n}`,
    gender: "FEMALE",
    dateOfBirth: "1995-04-12",
    mobile: "9876543210",
    dateOfJoining: "2025-06-01",
    centreId: s.c1.id,
    departmentId: centreDept,
    designationId: centrePost,
    employmentType: "FULL_TIME",
    ...(customFields ? { customFields } : {}),
  });
const field = (over: Record<string, unknown>) => post(admin, "/custom-fields", { section: "Registration", ...over });

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c1.id, code: "NUR", name: "Nursing" } });
  centreDept = d.id;
  centrePost = (await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c1.id, code: "SN", name: "Nurse" } })).id;
});
afterAll(async () => {
  await ctx.close();
});

describe("defining custom fields", () => {
  it("lets HR add fields of every type, validates them and keeps the key and type fixed", async () => {
    const council = await field({ key: "council_no", label: "Council registration number", type: "TEXT", required: "false" });
    expect(council.status).toBe(201);
    expect(council.body).toMatchObject({ key: "council_no", type: "TEXT", section: "Registration", isActive: true });
    expect((await field({ key: "council_no", label: "Again", type: "TEXT" })).status).toBe(409);
    expect((await field({ key: "Bad Key", label: "Bad", type: "TEXT" })).status).toBe(422);
    expect((await field({ key: "dropdown", label: "Drop", type: "SELECT", options: "only one" })).status).toBe(422);
    const select = await field({ key: "union_member", label: "Union membership", type: "SELECT", options: "Yes\nNo\nPending" });
    expect(select.body.options).toEqual(["Yes", "No", "Pending"]);
    expect((await field({ key: "experience_years", label: "Years of experience", type: "NUMBER" })).status).toBe(201);
    expect((await field({ key: "licence_valid_till", label: "Licence valid till", type: "DATE" })).status).toBe(201);
    expect((await field({ key: "blood_donor", label: "Blood donor", type: "CHECKBOX" })).status).toBe(201);
    const updated = await put(admin, `/custom-fields/${council.body.id}`, { label: "Council reg. no.", options: "", required: "false", sensitive: "false", section: "Registration", sortOrder: 3 });
    expect(updated.body).toMatchObject({ label: "Council reg. no.", key: "council_no", type: "TEXT", sortOrder: 3 });
    const list = await get(admin, "/custom-fields?pageSize=50");
    expect(list.body.items).toHaveLength(5);
  });

  it("can be read by anyone who sees employees but changed only by HR", async () => {
    const worker = await createUser(ctx, { grants: [{ roleKey: "CENTRE_MANAGER", scopeType: "CENTRE", centreId: s.c1.id }] });
    const token = (await login(ctx, worker.email)).token;
    expect((await get(token, "/custom-fields")).status).toBe(200);
    expect((await post(token, "/custom-fields", { key: "mine", label: "Mine", type: "TEXT" })).status).toBe(403);
    const nobody = await createUser(ctx, { grants: [{ roleKey: "RECRUITER", scopeType: "ORGANIZATION" }] });
    expect((await get((await login(ctx, nobody.email)).token, "/custom-fields")).status).toBe(403);
  });
});

describe("values on employees", () => {
  it("are checked against the field type and stored, shown on the profile and merged on update", async () => {
    const bad = async (values: Record<string, unknown>, code: string) => {
      const r = await hire(admin, values);
      expect(r.status).toBe(422);
      expect(r.body.error.code).toBe(code);
    };
    await bad({ nope: "x" }, "CUSTOM_FIELD_UNKNOWN");
    await bad({ experience_years: "many" }, "CUSTOM_FIELD_INVALID");
    await bad({ union_member: "Maybe" }, "CUSTOM_FIELD_INVALID");
    await bad({ licence_valid_till: "31/12/2030" }, "CUSTOM_FIELD_INVALID");
    await bad({ blood_donor: "perhaps" }, "CUSTOM_FIELD_INVALID");

    const created = await hire(admin, { council_no: "KMC-12345", union_member: "Yes", experience_years: "7.5", licence_valid_till: "2030-12-31", blood_donor: true });
    expect(created.status).toBe(201);
    expect(created.body.customFields).toEqual({ council_no: "KMC-12345", union_member: "Yes", experience_years: 7.5, licence_valid_till: "2030-12-31", blood_donor: true });

    const id = created.body.id;
    const profile = await get(admin, `/employees/${id}`);
    expect(profile.body.customFields.council_no).toBe("KMC-12345");
    const base = { firstName: "Asha", lastName: created.body.lastName, gender: "FEMALE", dateOfBirth: "1995-04-12", mobile: "9876543210" };
    const merged = await put(admin, `/employees/${id}`, { ...base, customFields: { experience_years: 8, union_member: null } });
    expect(merged.body.customFields).toEqual({ council_no: "KMC-12345", experience_years: 8, licence_valid_till: "2030-12-31", blood_donor: true });
    const untouched = await put(admin, `/employees/${id}`, { ...base });
    expect(untouched.body.customFields.council_no).toBe("KMC-12345");
    const log = await ctx.db.auditLog.findFirstOrThrow({ where: { action: "employee.update", entityId: id }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(log.changes)).not.toContain("KMC-12345");
  });

  it("enforce required fields on a new employee and refuse to blank one on update", async () => {
    const req = await field({ key: "joining_kit", label: "Joining kit issued", type: "CHECKBOX", required: "true" });
    const missing = await hire(admin);
    expect(missing.status).toBe(422);
    expect(missing.body.error.code).toBe("CUSTOM_FIELD_REQUIRED");
    expect(missing.body.error.message).toContain("Joining kit issued");
    const ok = await hire(admin, { joining_kit: false });
    expect(ok.status).toBe(201);
    const base = { firstName: "Asha", lastName: ok.body.lastName, gender: "FEMALE", dateOfBirth: "1995-04-12", mobile: "9876543210" };
    expect((await put(admin, `/employees/${ok.body.id}`, { ...base, customFields: { joining_kit: null } })).body.error.code).toBe("CUSTOM_FIELD_REQUIRED");
    // retiring the field removes the requirement and hides its values
    await ctx.http().patch(api(`/custom-fields/${req.body.id}/active`)).set(bearer(admin)).send({ isActive: false });
    const after = await hire(admin);
    expect(after.status).toBe(201);
    expect((await get(admin, `/employees/${ok.body.id}`)).body.customFields.joining_kit).toBeUndefined();
    expect((await hire(admin, { joining_kit: true })).body.error.code).toBe("CUSTOM_FIELD_UNKNOWN");
  });

  it("keeps sensitive fields from people who may not see identity details", async () => {
    await field({ key: "visa_no", label: "Visa number", type: "TEXT", sensitive: "true" });
    const created = await hire(admin, { visa_no: "V-998877" });
    expect(created.body.customFields.visa_no).toBe("V-998877");
    const hrExec = await createUser(ctx, { grants: [{ roleKey: "HR_EXECUTIVE", scopeType: "CENTRE", centreId: s.c1.id }] });
    const token = (await login(ctx, hrExec.email)).token;
    const seen = await get(token, `/employees/${created.body.id}`);
    expect(seen.status).toBe(200);
    expect(seen.body.customFields.visa_no).toBeUndefined();
    const base = { firstName: "Asha", lastName: created.body.lastName, gender: "FEMALE", dateOfBirth: "1995-04-12", mobile: "9876543210" };
    const denied = await put(token, `/employees/${created.body.id}`, { ...base, customFields: { visa_no: "changed" } });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("CUSTOM_FIELD_SENSITIVE");
    expect((await get(admin, `/employees/${created.body.id}`)).body.customFields.visa_no).toBe("V-998877");
  });
});
