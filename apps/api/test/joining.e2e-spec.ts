import { bearer, createStructure, createTestContext, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
let deptId: string;
let postId: string;
const api = (p: string) => `/api/v1${p}`;
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const hr = (method: "get" | "post", path: string, body?: Record<string, unknown>) => {
  const r = ctx.http()[method](api(path)).set(bearer(admin));
  return body ? r.send(body) : r;
};
const tokenFromOutbox = () => {
  const mail = [...ctx.outbox].reverse().find((m) => /\/join\//.test(m.text));
  return /\/join\/([A-Za-z0-9_-]+)/.exec(mail!.text)![1]!;
};
const upload = (token: string, key: string, data: Buffer, name: string, type: string) => ctx.http().post(api(`/join/${token}/documents/${key}`)).attach("file", data, { filename: name, contentType: type });
const DETAILS = {
  firstName: "Meera", lastName: "Nair", gender: "FEMALE", dateOfBirth: "1995-04-02", mobile: "9876543210", personalEmail: "meera.nair@example.com",
  currentAddress: "12 MG Road, Bengaluru", emergencyContactName: "Ravi Nair", emergencyContactRelation: "Father", emergencyContactPhone: "9876543211",
  pan: "ABCPN1234F", aadhaar: "234567890124", bankName: "HDFC Bank", bankAccountHolder: "Meera Nair", bankAccountNumber: "123456789012", bankIfsc: "HDFC0001234",
};
const REQUIRED = ["PHOTO", "AADHAAR", "PAN", "BANK_PROOF", "EDUCATION", "SIGNED_OFFER"];
async function uploadAll(token: string, skip: string[] = []) {
  for (const key of REQUIRED.filter((k) => !skip.includes(k))) {
    const r = key === "PHOTO" ? await upload(token, key, PNG, "me.png", "image/png") : await upload(token, key, PDF, `${key}.pdf`, "application/pdf");
    expect(r.status).toBe(201);
  }
}
async function invite(email: string, dateOfJoining: string) {
  ctx.outbox.length = 0;
  const r = await hr("post", "/joining-forms", { name: "Meera Nair", email, mobile: "9876543210", centreId: s.c2.id, departmentId: deptId, designationId: postId, employmentType: "FULL_TIME", dateOfJoining });
  expect(r.status).toBe(201);
  return { id: r.body.form.id as string, token: tokenFromOutbox(), link: r.body.link as string };
}

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NURJ", name: "Nursing" } });
  const p = await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SNJ", name: "Staff Nurse" } });
  deptId = d.id;
  postId = p.id;
  // Document types the employee file uses.
  for (const [code, name] of [["PHOTO", "Photo"], ["AADHAAR_CARD", "Aadhaar"], ["PAN_CARD", "PAN"], ["BANK_PROOF", "Bank"], ["EDUCATION_CERTIFICATE", "Education"], ["OFFER_LETTER", "Offer letter"]] as const) {
    if (!(await ctx.db.documentType.findFirst({ where: { organizationId: ctx.orgId, code } }))) await ctx.db.documentType.create({ data: { organizationId: ctx.orgId, code, name, required: false, hasExpiry: false, isActive: true } });
  }
});
afterAll(async () => {
  await ctx.close();
});

describe("new joiner form", () => {
  it("goes from a private link, through HR's checks, to an employee who is signed in on the joining day", async () => {
    const f = await invite("meera.nair@example.com", "2099-01-05");
    expect(f.link).toContain(`/join/${f.token}`);
    expect((await ctx.http().get(api("/join/not-a-real-token-at-all-1234"))).status).toBe(404);

    const first = await ctx.http().get(api(`/join/${f.token}`));
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ name: "Meera Nair", canEdit: true, status: "SENT", designation: "Staff Nurse" });
    expect(first.body.documents.map((d: { key: string }) => d.key)).toEqual(expect.arrayContaining(REQUIRED));

    // The bank name comes from the IFSC code (an outside lookup, so a network failure is tolerated).
    expect((await ctx.http().get(api(`/join/${f.token}/ifsc/NOTANIFSC`))).status).toBe(400);
    expect((await ctx.http().get(api("/join/not-a-real-token-at-all-1234/ifsc/HDFC0001234"))).status).toBe(404);
    const bank = await ctx.http().get(api(`/join/${f.token}/ifsc/hdfc0001234`));
    if (bank.status === 200) expect(bank.body).toMatchObject({ ifsc: "HDFC0001234", bank: "HDFC Bank" });
    else expect(bank.body.error.code).toBe("IFSC_LOOKUP_UNAVAILABLE");

    // Nothing filled in yet: submitting says what is missing.
    const early = await ctx.http().post(api(`/join/${f.token}/submit`));
    expect(early.status).toBe(400);
    expect(early.body.error.code).toBe("FORM_INCOMPLETE");

    const saved = await ctx.http().put(api(`/join/${f.token}`)).send(DETAILS);
    expect(saved.status).toBe(200);
    expect(saved.body.details.firstName).toBe("Meera");
    expect(saved.body.sensitive.pan).toBe("ABCPN1234F");

    // Files are checked by what they contain; the photo has to be a picture.
    expect((await upload(f.token, "PHOTO", PDF, "me.pdf", "application/pdf")).status).toBe(400);
    expect((await upload(f.token, "AADHAAR", Buffer.from("just text"), "a.pdf", "application/pdf")).status).toBe(400);
    expect((await upload(f.token, "MADE_UP", PDF, "a.pdf", "application/pdf")).status).toBe(400);
    await uploadAll(f.token, ["SIGNED_OFFER"]);
    const noOffer = await ctx.http().post(api(`/join/${f.token}/submit`));
    expect(noOffer.body.error.code).toBe("DOCUMENTS_MISSING");
    expect((await upload(f.token, "SIGNED_OFFER", PDF, "offer.pdf", "application/pdf")).status).toBe(201);

    const done = await ctx.http().post(api(`/join/${f.token}/submit`));
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: "SUBMITTED", canEdit: false });
    expect((await ctx.http().put(api(`/join/${f.token}`)).send({ firstName: "Changed" })).status).toBe(409);

    // HR cannot create the employee until every document is approved.
    const view = await hr("get", `/joining-forms/${f.id}`);
    expect(view.body).toMatchObject({ status: "SUBMITTED", canCreateEmployee: false });
    expect(view.body.sensitive.pan).toBe("ABCPN1234F");
    expect((await hr("post", `/joining-forms/${f.id}/create-employee`, { workEmail: "meera.nair@oncarecancer.com" })).status).toBe(409);

    // A rejected document sends the form back; the old link stops working.
    expect((await hr("post", `/joining-forms/${f.id}/documents/PAN/decision`, { status: "REJECTED" })).status).toBe(422);
    await hr("post", `/joining-forms/${f.id}/documents/PAN/decision`, { status: "REJECTED", reason: "The PAN card is blurry" });
    ctx.outbox.length = 0;
    const back = await hr("post", `/joining-forms/${f.id}/send-back`, { note: "Please upload a clearer PAN card" });
    expect(back.body.form.status).toBe("CHANGES_REQUESTED");
    expect(ctx.outbox[0]!.text).toContain("blurry");
    expect((await ctx.http().get(api(`/join/${f.token}`))).status).toBe(404);
    const token2 = tokenFromOutbox();
    const again = await ctx.http().get(api(`/join/${token2}`));
    expect(again.body).toMatchObject({ canEdit: true, sendBackNote: "Please upload a clearer PAN card" });
    expect((await ctx.http().post(api(`/join/${token2}/submit`))).body.error.code).toBe("REPLACE_REJECTED");
    expect((await upload(token2, "PAN", PDF, "pan2.pdf", "application/pdf")).status).toBe(201);
    expect((await ctx.http().post(api(`/join/${token2}/submit`))).status).toBe(200);

    for (const key of REQUIRED) await hr("post", `/joining-forms/${f.id}/documents/${key}/decision`, { status: "APPROVED" });
    const ready = await hr("get", `/joining-forms/${f.id}`);
    expect(ready.body).toMatchObject({ canCreateEmployee: true, blockers: [] });

    // HR creates the employee: next ONC code, official email, documents filed as verified.
    const made = await hr("post", `/joining-forms/${f.id}/create-employee`, { workEmail: "meera.nair@oncarecancer.com" });
    expect(made.status).toBe(200);
    expect(made.body.employee.employeeCode).toMatch(/^ONC\d+$/);
    expect(made.body.credentialsOn).toBe("2099-01-05");
    const emp = await ctx.db.employee.findFirstOrThrow({ where: { id: made.body.employee.id } });
    expect(emp).toMatchObject({ status: "PRE_JOINING", workEmail: "meera.nair@oncarecancer.com", personalEmail: "meera.nair@example.com", panLast4: "234F" });
    expect(emp.photoKey).toBeTruthy();
    const docs = await ctx.db.employeeDocument.findMany({ where: { employeeId: emp.id } });
    expect(docs).toHaveLength(6);
    expect(docs.every((d) => d.status === "VERIFIED")).toBe(true);
    expect((await hr("get", `/joining-forms/${f.id}`)).body).toMatchObject({ status: "CONVERTED", employee: { employeeCode: made.body.employee.employeeCode } });

    // Before the joining day nothing is sent. On the day the employee turns active and gets the sign-in email.
    expect(await ctx.db.user.findFirst({ where: { employeeId: emp.id } })).toBeNull();
    expect((await hr("post", "/joining-forms/activate-due")).body).toMatchObject({ activated: 0 });
    await ctx.db.employee.update({ where: { id: emp.id }, data: { dateOfJoining: new Date(Date.now() - 86_400_000) } });
    ctx.outbox.length = 0;
    const day = await hr("post", "/joining-forms/activate-due");
    expect(day.body.activated).toBe(1);
    expect((await ctx.db.employee.findByIdOrThrow(emp.id)).status).toBe("ACTIVE");
    const user = await ctx.db.user.findFirstOrThrow({ where: { employeeId: emp.id } });
    expect(user.email).toBe("meera.nair@oncarecancer.com");
    expect(ctx.outbox.find((m) => m.to === "meera.nair@oncarecancer.com")?.subject).toContain("set your password");
    // Running it again does nothing more.
    expect((await hr("post", "/joining-forms/activate-due")).body).toMatchObject({ activated: 0 });
  });

  it("starts the sign-in straight away when the joining day is today or already passed, and keeps the form HR-only", async () => {
    const f = await invite("late.joiner@example.com", new Date().toISOString().slice(0, 10));
    await ctx.http().put(api(`/join/${f.token}`)).send({ ...DETAILS, personalEmail: "late.joiner@example.com", pan: "ABCPL1234F", aadhaar: "345678901238", firstName: "Late", lastName: "Joiner" });
    await uploadAll(f.token);
    expect((await ctx.http().post(api(`/join/${f.token}/submit`))).status).toBe(200);
    for (const key of REQUIRED) await hr("post", `/joining-forms/${f.id}/documents/${key}/decision`, { status: "APPROVED" });
    ctx.outbox.length = 0;
    const made = await hr("post", `/joining-forms/${f.id}/create-employee`, { workEmail: "late.joiner@oncarecancer.com" });
    expect(made.status).toBe(200);
    expect((await ctx.db.employee.findByIdOrThrow(made.body.employee.id)).status).toBe("ACTIVE");
    expect(await ctx.db.user.findFirst({ where: { employeeId: made.body.employee.id } })).not.toBeNull();
    expect((await ctx.http().get(api("/joining-forms"))).status).toBe(401);
    expect((await ctx.http().get(api(`/joining-forms/${f.id}`))).status).toBe(401);
    expect((await hr("post", "/joining-forms", { name: "Dup", email: "other@example.com", centreId: s.c2.id, departmentId: deptId, designationId: postId, employmentType: "FULL_TIME", dateOfJoining: "2099-02-01" })).status).toBe(201);
  });
});
