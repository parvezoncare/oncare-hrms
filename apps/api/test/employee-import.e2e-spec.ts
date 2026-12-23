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

  it("imports the valid rows, skips the bad ones, and numbers the new people ONC-001, ONC-002", async () => {
    const res = await send(admin, file(row(), row({ mobile: "bad" }), row({ firstName: "Ravi", gender: "m" })), false);
    expect(res.body).toMatchObject({ dryRun: false, imported: 2, failed: 1 });
    expect(res.body.rows.map((r: { status: string }) => r.status)).toEqual(["IMPORTED", "ERROR", "IMPORTED"]);
    expect(res.body.rows[0].employeeCode).toBe("ONC-001");
    expect(res.body.rows[2].employeeCode).toBe("ONC-002");
    const ravi = await ctx.db.employee.findFirstOrThrow({ where: { firstName: "Ravi" } });
    expect(ravi.gender).toBe("MALE");
    const emp = await ctx.db.employment.findFirstOrThrow({ where: { employeeId: ravi.id, effectiveTo: null } });
    expect(emp.centreId).toBe(s.c1.id);
    expect(await ctx.db.auditLog.count({ where: { action: "employee.bulk_import" } })).toBe(1);
    expect(await ctx.db.auditLog.count({ where: { action: "employee.create" } })).toBe(2);
  });

  it("keeps codes from the old system and moves the counter past them", async () => {
    const res = await send(admin, file(row({ employeeCode: "onc-050" }), row({ employeeCode: "ONC-050" })), false);
    expect(res.body).toMatchObject({ imported: 1, failed: 1 });
    expect(res.body.rows[0].employeeCode).toBe("ONC-050");
    expect(res.body.rows[1].errors[0]).toMatchObject({ column: "employeeCode" });
    const next = await send(admin, file(row()), false);
    expect(next.body.rows[0].employeeCode).toBe("ONC-051");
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
    expect(meera.dateOfBirth.toISOString().slice(0, 10)).toBe("1985-11-02");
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
