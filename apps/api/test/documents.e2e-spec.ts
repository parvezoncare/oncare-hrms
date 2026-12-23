import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;

interface Person {
  employeeId: string;
  token: string;
}
let seq = 0;
async function person(centre: "c1" | "c2", grants?: { roleKey: string; scopeType: "ORGANIZATION" | "CENTRE" | "TEAM" | "SELF"; centreId?: string }[]): Promise<Person> {
  const row = centre === "c1" ? s.c1 : s.c2;
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: row.id } });
  const post = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `D${++seq}`, { dateOfJoining: new Date("2020-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: row.legalEntityId, centreId: row.id, departmentId: dept.id, designationId: post.id, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants: grants ?? [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
  return { employeeId: e.id, token: (await login(ctx, u.email)).token };
}

const pdf = (extra = "") => Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n${extra}\n%%EOF`);
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const get = (t: string, p: string) => ctx.http().get(api(p)).set(bearer(t));
const typeId = async (code: string) => (await ctx.db.documentType.findFirstOrThrow({ where: { code } })).id;

function upload(token: string, employeeId: string, file: Buffer | null, fields: Record<string, string>, filename = "scan.pdf", contentType = "application/pdf") {
  let req = ctx.http().post(api(`/employees/${employeeId}/documents`)).set(bearer(token));
  for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
  if (file) req = req.attach("file", file, { filename, contentType });
  return req;
}

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  for (const [key, centre] of [["c1", s.c1], ["c2", s.c2]] as const) {
    const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: centre.id, code: "NUR", name: `Nursing ${key}` } });
    await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: centre.id, code: "SN", name: `Nurse ${key}` } });
  }
});
afterAll(async () => {
  await ctx.close();
});

describe("document types", () => {
  it("start with a hospital baseline, can be extended by HR, and cannot be changed by employees", async () => {
    const list = await get(admin, "/document-types?pageSize=50");
    expect(list.body.items.map((t: { code: string }) => t.code)).toEqual(expect.arrayContaining(["AADHAAR_CARD", "PAN_CARD", "COUNCIL_REGISTRATION"]));
    const created = await ctx.http().post(api("/document-types")).set(bearer(admin)).send({ code: "vaccination", name: "Vaccination record", required: "true", hasExpiry: "false" });
    expect(created.body).toMatchObject({ code: "VACCINATION", required: true });
    expect((await ctx.http().post(api("/document-types")).set(bearer(admin)).send({ code: "VACCINATION", name: "Again" })).status).toBe(409);
    const worker = await person("c2");
    expect((await get(worker.token, "/document-types")).status).toBe(200);
    expect((await ctx.http().post(api("/document-types")).set(bearer(worker.token)).send({ code: "MINE", name: "Mine" })).status).toBe(403);
  });
});

describe("uploading and reading documents", () => {
  it("stores a PDF privately, lists it as waiting for verification and tracks what is still missing", async () => {
    const p = await person("c2");
    const before = await get(p.token, `/employees/${p.employeeId}/documents`);
    expect(before.body.items).toEqual([]);
    expect(before.body.missingRequired.map((m: { name: string }) => m.name)).toEqual(expect.arrayContaining(["Aadhaar card", "PAN card"]));
    expect(before.body.can.upload).toBe(true);

    const res = await upload(p.token, p.employeeId, pdf(), { documentTypeId: await typeId("AADHAAR_CARD"), title: "Front and back" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: "PENDING", fileName: "scan.pdf", mimeType: "application/pdf", title: "Front and back", type: { code: "AADHAAR_CARD" }, can: { verify: false, remove: true } });
    const stored = await ctx.db.employeeDocument.findByIdOrThrow(res.body.id);
    expect(stored.fileKey).toMatch(/^documents\/\d{4}\/[0-9a-f-]{36}\.pdf$/);
    const after = await get(p.token, `/employees/${p.employeeId}/documents`);
    expect(after.body.items).toHaveLength(1);
    expect(after.body.missingRequired.map((m: { name: string }) => m.name)).not.toContain("Aadhaar card");
  });

  it("checks the real file type, the size, the document type and the expiry date", async () => {
    const p = await person("c2");
    const aadhaar = await typeId("AADHAAR_CARD");
    expect((await upload(p.token, p.employeeId, null, { documentTypeId: aadhaar })).body.error.code).toBe("FILE_REQUIRED");
    const fake = await upload(p.token, p.employeeId, Buffer.from("just some text, not a pdf"), { documentTypeId: aadhaar }, "scan.pdf");
    expect(fake.status).toBe(400);
    expect(fake.body.error.code).toBe("FILE_TYPE_NOT_ALLOWED");
    expect((await upload(p.token, p.employeeId, Buffer.from("MZ executable"), { documentTypeId: aadhaar }, "photo.png", "image/png")).body.error.code).toBe("FILE_TYPE_NOT_ALLOWED");
    expect((await upload(p.token, p.employeeId, pdf(), { documentTypeId: "00000000-0000-7000-8000-000000000000" })).body.error.code).toBe("DOCUMENT_TYPE_NOT_FOUND");
    const registration = await typeId("COUNCIL_REGISTRATION");
    expect((await upload(p.token, p.employeeId, pdf(), { documentTypeId: registration })).body.error.code).toBe("EXPIRY_REQUIRED");
    const ok = await upload(p.token, p.employeeId, png(), { documentTypeId: registration, expiryDate: "2999-01-01" }, "reg.png", "image/png");
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ mimeType: "image/png", expiryDate: "2999-01-01", expired: false, expiringSoon: false });
    const soon = new Date(Date.now() + 330 * 60_000 + 10 * 86_400_000).toISOString().slice(0, 10);
    const expiring = await upload(p.token, p.employeeId, pdf(), { documentTypeId: registration, expiryDate: soon });
    expect(expiring.body).toMatchObject({ expiringSoon: true, expired: false });
    const past = await upload(p.token, p.employeeId, pdf(), { documentTypeId: registration, expiryDate: "2020-01-01" });
    expect(past.body.expired).toBe(true);
    const big = await upload(p.token, p.employeeId, Buffer.concat([pdf(), Buffer.alloc(9 * 1024 * 1024)]), { documentTypeId: aadhaar });
    expect(big.status).toBe(413);
  });

  it("is limited to the owner, people who manage them and HR; downloads are audited", async () => {
    const owner = await person("c2");
    const colleague = await person("c2");
    const res = await upload(owner.token, owner.employeeId, pdf("owner copy"), { documentTypeId: await typeId("PAN_CARD") });
    const docId = res.body.id;

    const own = await get(owner.token, `/documents/${docId}/file`);
    expect(own.status).toBe(200);
    expect(own.headers["content-type"]).toContain("application/pdf");
    expect(own.headers["content-disposition"]).toContain("attachment");
    expect(own.headers["cache-control"]).toContain("no-store");
    expect(own.body.toString()).toContain("owner copy");
    expect((await get(admin, `/documents/${docId}/file`)).status).toBe(200);
    expect((await get(colleague.token, `/documents/${docId}/file`)).status).toBe(404);
    expect((await get(colleague.token, `/employees/${owner.employeeId}/documents`)).status).toBe(404);
    expect((await upload(colleague.token, owner.employeeId, pdf(), { documentTypeId: await typeId("PAN_CARD") })).status).toBe(404);
    expect((await ctx.http().get(api(`/documents/${docId}/file`))).status).toBe(401);
    expect(await ctx.db.auditLog.count({ where: { action: "document.download", entityId: docId } })).toBe(2);

    const c1Manager = await person("c1", [{ roleKey: "CENTRE_MANAGER", scopeType: "CENTRE", centreId: s.c1.id }]);
    expect((await get(c1Manager.token, `/employees/${owner.employeeId}/documents`)).status).toBe(404);
    const c2Manager = await person("c2", [{ roleKey: "CENTRE_MANAGER", scopeType: "CENTRE", centreId: s.c2.id }]);
    expect((await get(c2Manager.token, `/employees/${owner.employeeId}/documents`)).status).toBe(200);
  });

  it("hides one person's documents from a manager who has no document permission", async () => {
    const owner = await person("c2");
    const boss = await person("c2", [{ roleKey: "REPORTING_MANAGER", scopeType: "TEAM" }]);
    expect((await get(boss.token, `/employees/${owner.employeeId}/documents`)).status).toBe(403);
  });
});

describe("verifying and removing", () => {
  it("lets HR verify or reject (with a reason), but never your own document, and not employees", async () => {
    const owner = await person("c2");
    const doc = (await upload(owner.token, owner.employeeId, pdf(), { documentTypeId: await typeId("PAN_CARD") })).body.id;
    const verify = (t: string, id: string, body: Record<string, unknown>) => ctx.http().post(api(`/documents/${id}/verify`)).set(bearer(t)).send(body);
    expect((await verify(owner.token, doc, { status: "VERIFIED" })).status).toBe(403);
    expect((await verify(admin, doc, { status: "REJECTED" })).status).toBe(422);
    const rejected = await verify(admin, doc, { status: "REJECTED", reason: "Photo is blurred" });
    expect(rejected.body).toMatchObject({ status: "REJECTED", rejectionReason: "Photo is blurred" });
    // a rejected document no longer counts as provided
    expect((await get(owner.token, `/employees/${owner.employeeId}/documents`)).body.missingRequired.map((m: { name: string }) => m.name)).toContain("PAN card");
    const again = (await upload(owner.token, owner.employeeId, pdf("clear"), { documentTypeId: await typeId("PAN_CARD") })).body.id;
    const verified = await verify(admin, again, { status: "VERIFIED" });
    expect(verified.body).toMatchObject({ status: "VERIFIED", rejectionReason: null });
    expect(verified.body.verifiedBy).toBeTruthy();

    const hr = await person("c2", [{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }]);
    const mine = (await upload(hr.token, hr.employeeId, pdf(), { documentTypeId: await typeId("AADHAAR_CARD") })).body.id;
    const self = await verify(hr.token, mine, { status: "VERIFIED" });
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe("SELF_VERIFICATION");
  });

  it("lets the owner remove an unverified document, but only HR a verified one", async () => {
    const owner = await person("c2");
    const first = (await upload(owner.token, owner.employeeId, pdf(), { documentTypeId: await typeId("RESUME") })).body.id;
    expect((await ctx.http().delete(api(`/documents/${first}`)).set(bearer(owner.token))).status).toBe(204);
    expect((await get(owner.token, `/employees/${owner.employeeId}/documents`)).body.items).toHaveLength(0);
    expect((await ctx.http().delete(api(`/documents/${first}`)).set(bearer(owner.token))).status).toBe(404);
    const second = (await upload(owner.token, owner.employeeId, pdf(), { documentTypeId: await typeId("RESUME") })).body.id;
    await ctx.http().post(api(`/documents/${second}/verify`)).set(bearer(admin)).send({ status: "VERIFIED" });
    const refused = await ctx.http().delete(api(`/documents/${second}`)).set(bearer(owner.token));
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("ALREADY_VERIFIED");
    expect((await ctx.http().delete(api(`/documents/${second}`)).set(bearer(admin))).status).toBe(204);
    expect(await ctx.db.auditLog.count({ where: { action: "document.delete" } })).toBe(2);
  });
});
