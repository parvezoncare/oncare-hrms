import { toCsv } from "../src/employees/csv";
import { IMPORT_COLUMNS } from "../src/employees/employee-import.service";
import { bearer, createStructure, createTestContext, createUser, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  for (const [key, centre] of [["c1", s.c1], ["c2", s.c2]] as const) {
    const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: centre.id, code: "NUR", name: `Nursing ${key}` } });
    await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: centre.id, code: "SN", name: `Staff Nurse ${key}` } });
  }
});
afterAll(async () => {
  await ctx.close();
});

let n = 0;
/** One CSV row with sensible defaults; `over` replaces columns by name. */
const row = (over: Record<string, string> = {}): string[] => {
  const base: Record<string, string> = {
    firstName: "Asha",
    lastName: `Import${++n}`,
    gender: "FEMALE",
    dateOfBirth: "1994-03-15",
    mobile: "9876543210",
    dateOfJoining: "2025-04-01",
    centreCode: "C1",
    departmentCode: "NUR",
    postCode: "SN",
    employmentType: "FULL_TIME",
    ...over,
  };
  return IMPORT_COLUMNS.map((c) => base[c] ?? "");
};
const file = (...rows: string[][]) => toCsv([[...IMPORT_COLUMNS], ...rows]);
const send = (token: string, csv: string, dryRun: boolean) => ctx.http().post(api("/employees/import")).set(bearer(token)).send({ csv, dryRun });

describe("employee bulk import", () => {
  it("serves a template with every column and example rows from the real structure", async () => {
    const res = await ctx.http().get(api("/employees/import/template")).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.filename).toMatch(/\.csv$/);
    expect(res.body.csv.split("\r\n")[0]).toBe(IMPORT_COLUMNS.join(","));
    expect(res.body.csv).toContain("C1");
    expect(res.body.notes.length).toBeGreaterThan(2);
  });

  it("a preview reports problems per line and saves nothing", async () => {
    const before = await ctx.db.employee.count();
    const csv = file(
      row({ workEmail: "good@import.test" }),
      row({ mobile: "12345" }),
      row({ centreCode: "NOPE" }),
      row({ workEmail: "good@import.test" }),
      row({ dateOfBirth: "2015-01-01" }),
    );
    const res = await send(admin, csv, true);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ dryRun: true, total: 5, valid: 1, imported: 0, failed: 4 });
    const by = (i: number) => res.body.rows[i];
    expect(by(0).status).toBe("VALID");
    expect(by(1).errors[0]).toMatchObject({ column: "mobile" });
    expect(by(2).errors[0]).toEqual({ column: "centreCode", message: 'No centre "NOPE"' });
    expect(by(3).errors).toEqual(expect.arrayContaining([expect.objectContaining({ column: "workEmail", message: expect.stringContaining("twice") })]));
    expect(by(4).errors[0].column).toBe("dateOfBirth");
    expect(by(1).line).toBe(3);
    expect(await ctx.db.employee.count()).toBe(before);
  });

  it("imports the valid rows, skips the bad ones, and numbers the new people ONC001, ONC002", async () => {
    const res = await send(admin, file(row(), row({ mobile: "bad" }), row({ firstName: "Ravi", gender: "m" })), false);
    expect(res.body).toMatchObject({ dryRun: false, imported: 2, failed: 1 });
    expect(res.body.rows.map((r: { status: string }) => r.status)).toEqual(["IMPORTED", "ERROR", "IMPORTED"]);
    expect(res.body.rows[0].employeeCode).toBe("ONC001");
    expect(res.body.rows[2].employeeCode).toBe("ONC002");
    const ravi = await ctx.db.employee.findFirstOrThrow({ where: { firstName: "Ravi" } });
    expect(ravi.gender).toBe("MALE");
    const emp = await ctx.db.employment.findFirstOrThrow({ where: { employeeId: ravi.id, effectiveTo: null } });
    expect(emp.centreId).toBe(s.c1.id);
    expect(await ctx.db.auditLog.count({ where: { action: "employee.bulk_import" } })).toBe(1);
    expect(await ctx.db.auditLog.count({ where: { action: "employee.create" } })).toBe(2);
  });

  it("keeps codes from the old system and moves the counter past them", async () => {
    const res = await send(admin, file(row({ employeeCode: "onc050" }), row({ employeeCode: "ONC050" })), false);
    expect(res.body).toMatchObject({ imported: 1, failed: 1 });
    expect(res.body.rows[0].employeeCode).toBe("ONC050");
    expect(res.body.rows[1].errors[0]).toMatchObject({ column: "employeeCode" });
    const next = await send(admin, file(row()), false);
    expect(next.body.rows[0].employeeCode).toBe("ONC051");
  });

  it("accepts DD/MM/YYYY dates, names instead of codes, and a manager from an earlier row", async () => {
    const csv = file(
      row({ employeeCode: "MGR-1", firstName: "Meera", dateOfBirth: "02/11/1985", dateOfJoining: "01-01-2020", centreCode: "Centre Two", departmentCode: "Nursing c2", postCode: "Staff Nurse c2" }),
      row({ employeeCode: "STF-1", firstName: "Sunil", centreCode: "C2", reportingManagerCode: "MGR-1" }),
      row({ firstName: "Ghost", centreCode: "C2", reportingManagerCode: "NOBODY" }),
    );
    const preview = await send(admin, csv, true);
    expect(preview.body.rows.map((r: { status: string }) => r.status)).toEqual(["VALID", "VALID", "ERROR"]);
    expect(preview.body.rows[2].errors[0].column).toBe("reportingManagerCode");
    const res = await send(admin, csv, false);
    expect(res.body.imported).toBe(2);
    const meera = await ctx.db.employee.findFirstOrThrow({ where: { employeeCode: "MGR-1" } });
    expect(meera.dateOfBirth!.toISOString().slice(0, 10)).toBe("1985-11-02");
    const sunil = await ctx.db.employee.findFirstOrThrow({ where: { employeeCode: "STF-1" } });
    const sunilEmployment = await ctx.db.employment.findFirstOrThrow({ where: { employeeId: sunil.id, effectiveTo: null } });
    expect(sunilEmployment.reportingManagerId).toBe(meera.id);
  });

  it("stores PAN and bank details encrypted, and rejects duplicates of existing employees", async () => {
    const csv = file(row({ firstName: "Pan", pan: "abcde1234f", bankAccountNumber: "123456789012", bankIfsc: "hdfc0001234", workEmail: "pan@import.test" }));
    const ok = await send(admin, csv, false);
    expect(ok.body.imported).toBe(1);
    const stored = await ctx.db.employee.findFirstOrThrow({ where: { workEmail: "pan@import.test" } });
    expect(stored.panEnc).toBeTruthy();
    expect(stored.panEnc).not.toContain("ABCDE1234F");
    expect(stored.panLast4).toBe("234F");
    const again = await send(admin, file(row({ firstName: "Other", pan: "ABCDE1234F" }), row({ workEmail: "pan@import.test" })), true);
    expect(again.body.rows[0].errors[0]).toMatchObject({ column: "pan" });
    expect(again.body.rows[1].errors[0]).toMatchObject({ column: "workEmail" });
  });

  it("refuses a file without the required columns, an empty file and an oversized one", async () => {
    const missing = await send(admin, "firstName,lastName\r\nA,B\r\n", true);
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe("MISSING_COLUMNS");
    const empty = await send(admin, toCsv([[...IMPORT_COLUMNS]]), true);
    expect(empty.body.error.code).toBe("EMPTY_FILE");
    const big = await send(admin, file(...Array.from({ length: 2001 }, () => row())), true);
    expect(big.body.error.code).toBe("TOO_MANY_ROWS");
  });

  it("copes with quoted commas and a spreadsheet byte-order mark, and reports unknown columns", async () => {
    const csv = "\uFEFF" + toCsv([[...IMPORT_COLUMNS, "Remarks"], [...row({ currentAddress: "12, Main Road, \"Block A\"", firstName: "Quoted" }), "ignore me"]]);
    const res = await send(admin, csv, false);
    expect(res.body).toMatchObject({ imported: 1, unknownColumns: ["Remarks"] });
    const e = await ctx.db.employee.findFirstOrThrow({ where: { firstName: "Quoted" } });
    expect(e.currentAddress).toBe('12, Main Road, "Block A"');
  });

  it("applies the caller's scope row by row", async () => {
    const hr = await createUser(ctx, { grants: [{ roleKey: "HR_EXECUTIVE", scopeType: "CENTRE", centreId: s.c1.id }] });
    const { token } = await login(ctx, hr.email);
    const res = await send(token, file(row({ firstName: "Mine" }), row({ firstName: "Theirs", centreCode: "C2" })), false);
    expect(res.body.rows.map((r: { status: string }) => r.status)).toEqual(["IMPORTED", "ERROR"]);
    expect(res.body.rows[1].errors[0]).toMatchObject({ column: "centreCode" });
    expect(await ctx.db.employee.count({ where: { firstName: "Theirs" } })).toBe(0);
  });

  it("is closed to people who may not add employees", async () => {
    const emp = await createUser(ctx, { grants: [{ roleKey: "EMPLOYEE", scopeType: "SELF" }] });
    const { token } = await login(ctx, emp.email);
    expect((await send(token, file(row()), true)).status).toBe(403);
    expect((await ctx.http().get(api("/employees/import/template")).set(bearer(token))).status).toBe(403);
    expect((await ctx.http().post(api("/employees/import")).send({ csv: file(row()), dryRun: true })).status).toBe(401);
  });
});

describe("incomplete profiles and the Frappe HR export", () => {
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  let ho: Awaited<ReturnType<typeof ctx.db.centre.create>>;

  beforeAll(async () => {
    ho = await ctx.db.centre.create({ data: { organizationId: ctx.orgId, legalEntityId: s.le.id, code: "HO", name: "Head Office", type: "HEAD_OFFICE" } });
    const noida = await ctx.db.centre.create({ data: { organizationId: ctx.orgId, legalEntityId: s.le.id, code: "NOI", name: "Noida", type: "HOSPITAL" } });
    const bd = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: ho.id, code: "SALES", name: "Sales" } });
    await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: bd.id, centreId: ho.id, code: "business_development_manager", name: "Business Development Manager" } });
    const ins = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: ho.id, code: "INS", name: "Insurance" } });
    await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: ins.id, centreId: ho.id, code: "manager", name: "Manager" } });
    const nurs = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: noida.id, code: "NURS", name: "Nursing" } });
    await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: nurs.id, centreId: noida.id, code: "nursing_executive", name: "Nursing Executive" } });
  });

  it("adds people with only a name and their place, shows what is missing, and a later import with the same code completes them", async () => {
    const blank = { gender: "", dateOfBirth: "", mobile: "", dateOfJoining: "" };
    const first = await send(admin, file(row({ employeeCode: "INC001", firstName: "Late", lastName: "Profile", ...blank })), false);
    expect(first.body).toMatchObject({ imported: 1, failed: 0 });
    const stored = await ctx.db.employee.findFirstOrThrow({ where: { employeeCode: "INC001" } });
    expect([stored.gender, stored.dateOfBirth, stored.mobile, stored.dateOfJoining]).toEqual([null, null, null, null]);
    const shown = await ctx.http().get(api(`/employees/${stored.id}`)).set(bearer(admin));
    expect(shown.body).toMatchObject({ gender: null, dateOfBirth: null, mobile: null, dateOfJoining: null, missingProfile: ["Gender", "Date of birth", "Mobile", "Date of joining"] });

    const completion = file(row({ employeeCode: "INC001", firstName: "", lastName: "", centreCode: "", departmentCode: "", postCode: "", employmentType: "", gender: "FEMALE", dateOfBirth: "1991-05-05", mobile: "9000000001", dateOfJoining: "2025-02-03" }));
    const preview = await send(admin, completion, true);
    expect(preview.body.rows[0]).toMatchObject({ action: "UPDATE", status: "VALID" });
    expect(iso((await ctx.db.employee.findFirstOrThrow({ where: { employeeCode: "INC001" } })).dateOfBirth)).toBeNull();

    const done = await send(admin, completion, false);
    expect(done.body).toMatchObject({ updated: 1, imported: 0, failed: 0 });
    const after = await ctx.db.employee.findFirstOrThrow({ where: { employeeCode: "INC001" } });
    expect(after).toMatchObject({ firstName: "Late", lastName: "Profile", gender: "FEMALE", mobile: "9000000001" });
    expect(iso(after.dateOfBirth)).toBe("1991-05-05");
    expect(iso(after.dateOfJoining)).toBe("2025-02-03");
    const employment = await ctx.db.employment.findFirstOrThrow({ where: { employeeId: after.id, effectiveTo: null } });
    expect(iso(employment.effectiveFrom)).toBe("2025-02-03");
    const complete = await ctx.http().get(api(`/employees/${after.id}`)).set(bearer(admin));
    expect(complete.body.missingProfile).toEqual([]);

    // The same file again changes nothing; a blank cell never erases what is stored.
    expect((await send(admin, completion, false)).body).toMatchObject({ updated: 0, unchanged: 1 });
    const blanks = await send(admin, file(row({ employeeCode: "INC001", firstName: "", lastName: "", centreCode: "", departmentCode: "", postCode: "", employmentType: "", ...blank, workEmail: "late@import.test" })), false);
    expect(blanks.body).toMatchObject({ updated: 1 });
    expect(await ctx.db.employee.findFirstOrThrow({ where: { employeeCode: "INC001" } })).toMatchObject({ mobile: "9000000001", workEmail: "late@import.test" });
    expect(await ctx.db.auditLog.count({ where: { action: "employee.import_update" } })).toBeGreaterThanOrEqual(2);
  });

  it("reads a Frappe HR export as it is: its column names, branches, departments, managers in any order, and skipped people", async () => {
    const head = ["ID", "First Name", "Last Name", "Company Email", "Branch", "Department", "Designation", "Reports To", "Status", "Employment Type"];
    const csv = toCsv([
      head,
      ["ONC901", "Staff", "Member", "staff@frappe.test", "Registered Office", "Sales - AHSPL", "BDM", "ONC900", "Active", "Full-time"],
      ["ONC900", "Boss", "Person", "boss@frappe.test", "Corporate Office", "Sales - AHSPL", "Business Development Manager", "", "Active", "Full-time"],
      ["ONC902", "Nina", "Nurse", "nina@frappe.test", "Noida", "Clinic Affairs - AHSPL", "Nursing Executive", "ONC900", "Active", "Full-time"],
      ["ONC903", "Gone", "Person", "gone@frappe.test", "Registered Office", "Sales - AHSPL", "BDM", "", "Left", "Full-time"],
      ["ONC904", "In", "Surance", "ins@frappe.test", "Registered Office", "Insurance - AHSPL", "Manager", "", "Active", "Full-time"],
      ["ONC905", "Under", "Insurance", "under@frappe.test", "Registered Office", "Sales - AHSPL", "BDM", "ONC904", "Active", "Full-time"],
    ]);
    const res = await send(admin, csv, false);
    expect(res.body).toMatchObject({ imported: 5, skipped: 1, failed: 0 });
    expect(res.body.rows.map((r: { line: number }) => r.line)).toEqual([2, 3, 4, 5, 6, 7]);
    const by = async (code: string) => {
      const e = await ctx.db.employee.findFirstOrThrow({ where: { employeeCode: code } });
      return { e, emp: await ctx.db.employment.findFirstOrThrow({ where: { employeeId: e.id, effectiveTo: null } }) };
    };
    const boss = await by("ONC900");
    const staff = await by("ONC901");
    expect(staff.emp.reportingManagerId).toBe(boss.e.id);
    expect(staff.emp.centreId).toBe(ho.id);
    expect(boss.emp.centreId).toBe(ho.id);
    expect(staff.e.gender).toBeNull();
    const nina = await by("ONC902");
    expect(nina.emp.reportingManagerId).toBe(boss.e.id);
    expect((await ctx.db.centre.findByIdOrThrow(nina.emp.centreId)).code).toBe("NOI");
    expect((await ctx.db.designation.findByIdOrThrow(nina.emp.designationId)).name).toBe("Nursing Executive");
    expect(await ctx.db.employee.count({ where: { employeeCode: "ONC903" } })).toBe(0);
    const under = await by("ONC905");
    expect(under.emp.reportingManagerId).toBe((await by("ONC904")).e.id);
    expect(res.body.rows[5].warnings ?? []).toEqual([]);
    expect(res.body.rows[3]).toMatchObject({ status: "SKIPPED", action: "SKIP" });
  });
});