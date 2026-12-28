import { istDateKey } from "@peopleos/business-rules";
import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
const api = (p: string) => `/api/v1${p}`;
interface Person {
  employeeId: string;
  token: string;
}
let seq = 0;
type Grant = { roleKey: string; scopeType: "ORGANIZATION" | "SELF" };
const EMPLOYEE: Grant[] = [{ roleKey: "EMPLOYEE", scopeType: "SELF" }];
let deptId: string;
let postId: string;
const today = istDateKey(new Date());
async function person(grants: Grant[] = EMPLOYEE, joined = new Date("2020-01-01T00:00:00Z")): Promise<Person> {
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `Q${++seq}`, { dateOfJoining: joined }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: deptId, designationId: postId, reportingManagerId: null, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants });
  return { employeeId: e.id, token: (await login(ctx, u.email)).token };
}
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);

let hr: Person;
let finance: Person;
let emp: Person;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  const p = await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Nurse" } });
  deptId = d.id;
  postId = p.id;
  hr = await person([{ roleKey: "HR_ADMIN", scopeType: "ORGANIZATION" }, ...EMPLOYEE]);
  finance = await person([{ roleKey: "FINANCE_ADMIN", scopeType: "ORGANIZATION" }, ...EMPLOYEE]);
  emp = await person([...EMPLOYEE], new Date(`${today}T00:00:00Z`));
});
afterAll(async () => {
  await ctx.close();
});

const keys = (r: { body: { items: { key: string }[] } }) => r.body.items.map((i) => i.key).sort();

describe("reports", () => {
  it("are listed only for what the caller may see", async () => {
    expect((await get(emp.token, "/reports")).status).toBe(403);
    expect(keys(await get(hr.token, "/reports"))).toEqual(["assets", "expenses", "headcount", "helpdesk", "leave", "movement", "recruitment"]);
    expect(keys(await get(finance.token, "/reports"))).toEqual(["expenses", "headcount", "leave", "movement", "payroll"]);
    expect((await get(hr.token, "/reports/payroll")).status).toBe(404);
    expect((await get(hr.token, "/reports/nonsense")).status).toBe(404);
    expect((await get(emp.token, "/reports/headcount")).status).toBe(403);
  });

  it("count the current headcount by centre, with totals that add up", async () => {
    const r = await get(hr.token, "/reports/headcount");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ key: "headcount", title: "Headcount", scope: "as of today, all centres" });
    const row = r.body.rows.find((x: { centre: string }) => x.centre === s.c2.name);
    expect(row.total).toBe(3);
    expect(row.FULL_TIME).toBe(3);
    expect(row.male + row.female + row.other).toBe(3);
    expect(r.body.totals.total).toBe(r.body.rows.reduce((t: number, x: { total: number }) => t + x.total, 0));
    expect((await get(hr.token, `/reports/headcount?centreId=${s.c1.id}`)).body.rows).toEqual([]);
    expect((await get(hr.token, "/reports/headcount?centreId=00000000-0000-7000-8000-000000000000")).body.error.code).toBe("CENTRE_NOT_FOUND");
  });

  it("list joiners and leavers in a period, with the attrition rate", async () => {
    const left = await person();
    await ctx.db.separation.create({ data: { organizationId: ctx.orgId, employeeId: left.employeeId, centreId: s.c2.id, type: "RESIGNATION", reason: "Moving", noticeDate: today, lastWorkingDate: today, status: "COMPLETED", requestedById: left.employeeId, steps: [], step: 0, trail: [], checklist: [] } });
    const r = await get(hr.token, `/reports/movement?from=${today}&to=${today}`);
    expect(r.body.rows.map((x: { event: string }) => x.event).sort()).toEqual(["Joined", "Left"]);
    expect(r.body.rows.find((x: { event: string }) => x.event === "Left")).toMatchObject({ detail: "resignation" });
    expect(r.body.notes[0]).toMatch(/1 joined and 1 left\. Attrition for the period is \d+\.\d% of an average headcount/);
    expect((await get(hr.token, `/reports/movement?from=${today}&to=2000-01-01`)).status).toBe(422);
  });

  it("add up leave, expenses, the hiring pipeline, assets and tickets", async () => {
    const lt = await post(hr.token, "/leave-types", { code: "RPT", name: "Report leave", daysPerYear: 12, accrual: "MONTHLY" });
    expect(lt.status).toBe(201);
    await ctx.db.leaveRequest.create({ data: { organizationId: ctx.orgId, employeeId: emp.employeeId, centreId: s.c2.id, leaveTypeId: lt.body.id, kind: "LEAVE", fromDate: today, toDate: today, days: 2, reason: "x", status: "APPROVED", steps: [], step: 0, trail: [] } });
    const leave = await get(hr.token, `/reports/leave?from=${today}&to=${today}`);
    expect(leave.body.rows).toEqual([{ type: "Report leave", requests: 1, people: 1, days: 2 }]);
    expect(leave.body.totals).toMatchObject({ days: 2, people: 1 });

    const cats = await get(hr.token, "/expenses/categories?pageSize=50");
    const travel = cats.body.items.find((c: { code: string }) => c.code === "TRAVEL").id;
    for (const [status, paise] of [["PAID", 50000], ["APPROVED", 25000], ["REJECTED", 10000], ["CANCELLED", 99900]] as const)
      await ctx.db.expenseClaim.create({ data: { organizationId: ctx.orgId, employeeId: emp.employeeId, centreId: s.c2.id, categoryId: travel, expenseDate: today, amountPaise: paise, description: "Cab", status, steps: [], step: 0, trail: [] } });
    const exp = await get(finance.token, `/reports/expenses?from=${today}&to=${today}`);
    expect(exp.body.rows).toEqual([{ category: "Travel", claims: 4, claimed: 850, approved: 250, paid: 500, rejected: 100 }]);

    const job = await ctx.db.jobOpening.create({ data: { organizationId: ctx.orgId, title: "Nurse", openings: 2 } });
    for (const [i, stage] of (["APPLIED", "APPLIED", "INTERVIEW", "HIRED"] as const).entries())
      await ctx.db.jobApplication.create({ data: { organizationId: ctx.orgId, jobId: job.id, firstName: "C", lastName: String(i), email: `c${i}@example.com`, stage } });
    const rec = await get(hr.token, "/reports/recruitment");
    expect(rec.body.rows[0]).toMatchObject({ job: "Nurse", openings: 2, APPLIED: 2, INTERVIEW: 1, HIRED: 1, total: 4 });

    await ctx.db.asset.create({ data: { organizationId: ctx.orgId, assetTag: "A1", name: "Laptop", category: "LAPTOP", status: "ASSIGNED", purchaseCostPaise: 6500000 } });
    await ctx.db.asset.create({ data: { organizationId: ctx.orgId, assetTag: "A2", name: "Laptop 2", category: "LAPTOP", status: "IN_REPAIR", purchaseCostPaise: 5000000 } });
    expect((await get(hr.token, "/reports/assets")).body.rows[0]).toMatchObject({ category: "Laptop", total: 2, assigned: 1, repair: 1, value: 115000 });

    expect((await post(emp.token, "/helpdesk/tickets", { subject: "Parking", description: "Where do I park?", category: "FACILITIES", priority: "LOW" })).status).toBe(201);
    const hd = await get(hr.token, `/reports/helpdesk?from=${today}&to=${today}`);
    expect(hd.body.rows[0]).toMatchObject({ category: "Facilities", raised: 1, open: 1, resolved: 0, hours: null });
  });

  it("show payroll cost for final months only, to people who manage payroll", async () => {
    const month = today.slice(0, 7);
    const run = await ctx.db.payrollRun.create({ data: { organizationId: ctx.orgId, month, status: "FINALIZED" } });
    const draft = await ctx.db.payrollRun.create({ data: { organizationId: ctx.orgId, month: "2020-01", status: "DRAFT" } });
    const slip = (runId: string, over: Record<string, unknown>) => ctx.db.payslip.create({ data: { organizationId: ctx.orgId, runId, employeeId: emp.employeeId, month, monthDays: 30, paidDays: 30, lopDays: 0, lopAuto: 0, earnedGrossPaise: 0, grossPaise: 0, totalDeductionsPaise: 0, netPaise: 0, ...over } });
    await slip(run.id, { grossPaise: 3500000, totalDeductionsPaise: 200000, netPaise: 3300000, employer: [{ code: "PF_EMPLOYER", label: "PF", paise: 180000 }] });
    await slip(draft.id, { grossPaise: 9900000, month: "2020-01" });
    const r = await get(finance.token, `/reports/payroll?from=2019-12-01&to=${today}`);
    expect(r.body.rows).toHaveLength(1);
    expect(r.body.rows[0]).toMatchObject({ people: 1, gross: 35000, deductions: 2000, net: 33000, employer: 1800, cost: 36800 });
    expect(r.body.totals).toMatchObject({ gross: 35000, cost: 36800 });
  });

  it("download as a spreadsheet", async () => {
    const csv = await get(hr.token, "/reports/headcount?format=csv");
    expect(csv.status).toBe(200);
    expect(csv.headers["content-disposition"]).toContain(`headcount-${today}.csv`);
    const text = csv.text.replace(/^\uFEFF/, "");
    expect(text.split("\r\n")[0]).toBe("Centre,Total,Full time,Part time,Contract,Intern,Consultant,Men,Women,Other or not set");
    expect(text).toContain(s.c2.name);
    expect(text.trimEnd().split("\r\n").pop()!.startsWith("All,")).toBe(true);
  });
});
