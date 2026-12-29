import { daysInMonth, istDateKey } from "@peopleos/business-rules";
import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;
const thisMonth = istDateKey(new Date()).slice(0, 7);
const prevMonth = (() => {
  const [y, m] = thisMonth.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
})();
const nextMonth = (() => {
  const [y, m] = thisMonth.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
})();
interface Person {
  employeeId: string;
  userId: string;
  token: string;
}
let seq = 0;
const FINANCE = [{ roleKey: "FINANCE_ADMIN", scopeType: "ORGANIZATION" as const }];
async function person(grants: { roleKey: string; scopeType: "ORGANIZATION" | "SELF" }[] = [{ roleKey: "EMPLOYEE", scopeType: "SELF" }]): Promise<Person> {
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: s.c2.id } });
  const post = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `P${++seq}`, { dateOfJoining: new Date("2020-01-01T00:00:00Z") }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: dept.id, designationId: post.id, reportingManagerId: null, effectiveFrom: new Date("2020-01-01") } });
  const u = await createUser(ctx, { employeeId: e.id, grants });
  return { employeeId: e.id, userId: u.id, token: (await login(ctx, u.email)).token };
}
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);
const put = (token: string, path: string, body: Record<string, unknown>) => ctx.http().put(api(path)).set(bearer(token)).send(body);
const salary = (over: Record<string, unknown> = {}) => ({ effectiveFrom: "2024-01-01", basic: 20000, hra: 8000, other: 7000, pfApplicable: true, esiApplicable: false, ptApplicable: true, ...over });

let fin: Person;
let worker: Person;
let nobody: Person;
let runId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Nurse" } });
  fin = await person(FINANCE);
  worker = await person();
  nobody = await person();
});
afterAll(async () => {
  await ctx.close();
});

describe("payroll", () => {
  it("is for people who manage payroll; everyone else sees only their own payslips", async () => {
    expect((await get(worker.token, "/payroll/salaries")).status).toBe(403);
    expect((await get(worker.token, "/payroll/runs")).status).toBe(403);
    expect((await post(worker.token, "/payroll/runs", { month: prevMonth })).status).toBe(403);
    expect((await get(worker.token, "/payroll/me")).body.items).toEqual([]);
    expect((await get(fin.token, "/payroll/salaries")).status).toBe(200);
  });

  it("keeps a salary structure with its history, and checks the amounts", async () => {
    expect((await put(fin.token, `/payroll/salaries/${worker.employeeId}`, salary({ basic: 0 }))).status).toBe(422);
    expect((await put(fin.token, `/payroll/salaries/${worker.employeeId}`, salary({ hra: -5 }))).status).toBe(422);
    expect((await put(fin.token, `/payroll/salaries/${worker.employeeId}`, salary({ basic: 100.555 }))).status).toBe(422);
    expect((await get(fin.token, `/payroll/salaries/${worker.employeeId}`)).body.current).toBeNull();
    const first = await put(fin.token, `/payroll/salaries/${worker.employeeId}`, salary());
    expect(first.status).toBe(200);
    expect(first.body.current).toMatchObject({ basic: 20000, hra: 8000, other: 7000, gross: 35000, pfApplicable: true, ptApplicable: true });
    await put(fin.token, `/payroll/salaries/${worker.employeeId}`, salary({ effectiveFrom: "2024-06-01", basic: 22000 }));
    const now = await get(fin.token, `/payroll/salaries/${worker.employeeId}`);
    expect(now.body.history.map((h: { effectiveFrom: string }) => h.effectiveFrom)).toEqual(["2024-06-01", "2024-01-01"]);
    expect(now.body.current.basic).toBe(22000);
    // Put it back so the rest of the file uses round numbers.
    await put(fin.token, `/payroll/salaries/${worker.employeeId}`, salary({ effectiveFrom: "2024-06-01" }));
    const list = await get(fin.token, "/payroll/salaries?missing=true&pageSize=100");
    const codes = list.body.items.map((i: { employee: { id: string } }) => i.employee.id);
    expect(codes).toContain(nobody.employeeId);
    expect(codes).not.toContain(worker.employeeId);
  });

  it("works out a month from attendance, encashment and expense claims, and leaves out people with no salary", async () => {
    const day = (n: number) => `${prevMonth}-${String(n).padStart(2, "0")}`;
    // A leave encashment and an expense claim that have been approved and are waiting to be paid.
    const leaveType = await post(admin, "/leave-types", { code: "ENC", name: "Encashable leave", daysPerYear: 10, accrual: "YEARLY", encashable: true, maxEncashDays: 5 });
    await ctx.db.leaveRequest.create({ data: { organizationId: ctx.orgId, employeeId: worker.employeeId, centreId: s.c2.id, leaveTypeId: leaveType.body.id, kind: "ENCASHMENT", fromDate: day(10), toDate: day(10), days: 3, reason: "Cash", status: "APPROVED", steps: [], step: 0, trail: [] } });
    const cats = await get(admin, "/expenses/categories?pageSize=50");
    const travel = cats.body.items.find((c: { code: string }) => c.code === "TRAVEL").id;
    const claim = await ctx.db.expenseClaim.create({ data: { organizationId: ctx.orgId, employeeId: worker.employeeId, centreId: s.c2.id, categoryId: travel, expenseDate: day(5), amountPaise: 125050, description: "Cab", status: "APPROVED", steps: [], step: 0, trail: [] } });

    expect((await post(fin.token, "/payroll/runs", { month: nextMonth })).status).toBe(400);
    expect((await post(fin.token, "/payroll/runs", { month: "June" })).status).toBe(422);
    const made = await post(fin.token, "/payroll/runs", { month: prevMonth });
    expect(made.status).toBe(201);
    runId = made.body.run.id;
    expect(made.body.run).toMatchObject({ month: prevMonth, status: "DRAFT" });
    expect((await post(fin.token, "/payroll/runs", { month: prevMonth })).body.error.code).toBe("RUN_EXISTS");

    expect(made.body.payslips.map((p: { employee: { id: string } }) => p.employee.id)).toEqual([worker.employeeId]);
    expect(made.body.skipped.map((x: { reason: string }) => x.reason)).toContain("No salary set");
    const slip = made.body.payslips[0];
    expect(slip.monthDays).toBe(daysInMonth(prevMonth));

    // Loss of pay follows attendance over the 26th-to-25th cycle, not the calendar month.
    const prevPrevMonth = (() => {
      const [y, m] = prevMonth.split("-").map(Number) as [number, number];
      return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    })();
    const lop = (days: { date: string; status: string | null }[]) => days.filter((d) => d.status === "ABSENT").length + days.filter((d) => d.status === "HALF_DAY").length * 0.5;
    const early = await get(fin.token, `/attendance/employees/${worker.employeeId}?month=${prevPrevMonth}`);
    const late = await get(fin.token, `/attendance/employees/${worker.employeeId}?month=${prevMonth}`);
    const cycleLop = lop(early.body.days.filter((d: { date: string }) => Number(d.date.slice(8, 10)) >= 26)) + lop(late.body.days.filter((d: { date: string }) => Number(d.date.slice(8, 10)) <= 25));
    expect(slip.lopAuto).toBe(cycleLop);
    expect(slip.paidDays).toBe(slip.monthDays - slip.lopDays);
    expect(slip.additions.map((a: { code: string }) => a.code)).toEqual(expect.arrayContaining(["ENCASHMENT", "REIMBURSEMENT"]));
    expect(slip.additions.find((a: { code: string }) => a.code === "ENCASHMENT").amount).toBe(2000); // 3 days of 20,000 / 30
    expect(slip.additions.find((a: { code: string }) => a.code === "REIMBURSEMENT").amount).toBe(1250.5);

    // HR sets the days paid and adds a bonus; the figures are then known.
    const adjusted = await put(fin.token, `/payroll/payslips/${slip.id}/adjustments`, { lopDays: 0, adjustments: [{ kind: "ADD", label: "Bonus", amount: 1000 }] });
    expect(adjusted.status).toBe(200);
    const p = adjusted.body.payslips[0];
    expect(p).toMatchObject({ lopDays: 0, lopOverride: 0, paidDays: daysInMonth(prevMonth), earnedGross: 35000, gross: 35000 + 2000 + 1250.5 + 1000, totalDeductions: 2000, net: 35000 + 2000 + 1250.5 + 1000 - 2000 });
    expect(p.deductions.map((d: { code: string; amount: number }) => [d.code, d.amount])).toEqual([["PF", 1800], ["PT", 200]]);
    expect(p.employer.map((d: { code: string }) => d.code)).toEqual(["PF_EMPLOYER"]);
    expect(adjusted.body.run).toMatchObject({ employees: 1, net: p.net });

    // Nothing is paid or visible yet.
    expect((await ctx.db.expenseClaim.findByIdOrThrow(claim.id)).status).toBe("APPROVED");
    expect((await get(worker.token, "/payroll/me")).body.items).toEqual([]);
    expect((await get(worker.token, `/payroll/payslips/${p.id}`)).status).toBe(404);

    // Recalculating keeps what HR typed.
    const again = await post(fin.token, `/payroll/runs/${runId}/calculate`);
    expect(again.body.payslips[0]).toMatchObject({ lopOverride: 0, net: p.net });
    expect(again.body.payslips[0].adjustments).toEqual([{ kind: "ADD", label: "Bonus", amount: 1000 }]);
  });

  it("refuses an adjustment that leaves less than nothing to pay", async () => {
    const detail = await get(fin.token, `/payroll/runs/${runId}`);
    const slip = detail.body.payslips[0];
    expect((await put(fin.token, `/payroll/payslips/${slip.id}/adjustments`, { lopDays: 0, adjustments: [{ kind: "DEDUCT", label: "Recovery", amount: 99999 }] })).status).toBe(200);
    expect((await post(fin.token, `/payroll/runs/${runId}/finalize`)).body.error.code).toBe("NEGATIVE_NET");
    expect((await put(fin.token, `/payroll/payslips/${slip.id}/adjustments`, { lopDays: 0, adjustments: [{ kind: "ADD", label: "Bonus", amount: 1000 }] })).status).toBe(200);
  });

  it("locks the month when finalized: pays the claim and encashment, tells the employee, and shows the payslip only to them", async () => {
    expect((await post(worker.token, `/payroll/runs/${runId}/finalize`)).status).toBe(403);
    const done = await post(fin.token, `/payroll/runs/${runId}/finalize`);
    expect(done.status).toBe(200);
    expect(done.body.run.status).toBe("FINALIZED");

    const claims = await ctx.db.expenseClaim.findMany({ where: { employeeId: worker.employeeId } });
    expect(claims[0]).toMatchObject({ status: "PAID", paymentReference: `Payroll ${prevMonth}` });
    const enc = await ctx.db.leaveRequest.findMany({ where: { employeeId: worker.employeeId, kind: "ENCASHMENT" } });
    expect(enc[0]!.payrollMonth).toBe(prevMonth);

    const mine = await get(worker.token, "/payroll/me");
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0]).toMatchObject({ month: prevMonth, net: 37250.5, runStatus: "FINALIZED" });
    expect((await get(worker.token, `/payroll/payslips/${mine.body.items[0].id}`)).status).toBe(200);
    expect((await get(nobody.token, `/payroll/payslips/${mine.body.items[0].id}`)).status).toBe(404);
    expect((await get(fin.token, `/payroll/payslips/${mine.body.items[0].id}`)).status).toBe(200);
    expect((await get(worker.token, "/notifications")).body.items[0].title).toContain("payslip");

    expect((await post(fin.token, `/payroll/runs/${runId}/finalize`)).body.error.code).toBe("RUN_FINAL");
    expect((await post(fin.token, `/payroll/runs/${runId}/calculate`)).body.error.code).toBe("RUN_FINAL");
    expect((await ctx.http().delete(api(`/payroll/runs/${runId}`)).set(bearer(fin.token))).status).toBe(409);
    expect((await put(fin.token, `/payroll/payslips/${mine.body.items[0].id}/adjustments`, { adjustments: [] })).status).toBe(409);
    expect((await put(fin.token, `/payroll/salaries/${worker.employeeId}`, salary({ effectiveFrom: `${prevMonth}-15`, basic: 50000 }))).body.error.code).toBe("PAYROLL_LOCKED");

    // The same encashment and claim are never paid twice.
    const next = await post(fin.token, "/payroll/runs", { month: thisMonth });
    expect(next.status).toBe(201);
    const nextSlip = next.body.payslips.find((x: { employee: { id: string } }) => x.employee.id === worker.employeeId);
    expect(nextSlip.additions.map((a: { code: string }) => a.code)).not.toContain("ENCASHMENT");
    expect(nextSlip.additions.map((a: { code: string }) => a.code)).not.toContain("REIMBURSEMENT");
  });

  it("pays a new joiner only from the day they joined", async () => {
    const joiner = await person();
    const today = istDateKey(new Date());
    await ctx.db.employee.update({ where: { id: joiner.employeeId }, data: { dateOfJoining: new Date(`${today}T00:00:00Z`) } });
    await put(fin.token, `/payroll/salaries/${joiner.employeeId}`, salary({ effectiveFrom: today, pfApplicable: false, ptApplicable: false }));
    const draft = (await get(fin.token, "/payroll/runs")).body.items.find((r: { month: string }) => r.month === thisMonth);
    const res = await post(fin.token, `/payroll/runs/${draft.id}/calculate`);
    const slip = res.body.payslips.find((x: { employee: { id: string } }) => x.employee.id === joiner.employeeId);
    const att = await get(fin.token, `/attendance/employees/${joiner.employeeId}?month=${thisMonth}`);
    const before = Number(today.slice(8, 10)) - 1;
    expect(slip.lopAuto).toBe(before + att.body.summary.absent + att.body.summary.halfDay * 0.5);
    expect(slip.paidDays).toBe(slip.monthDays - slip.lopDays);
    if (before > 0) expect(slip.earnedGross).toBeLessThan(35000);
  });
  it("exports a spreadsheet for finance, and a draft can be thrown away", async () => {
    const csv = await get(fin.token, `/payroll/runs/${runId}/export`);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-disposition"]).toContain(`payroll-${prevMonth}.csv`);
    const text = csv.text.replace(/^\uFEFF/, "");
    expect(text.split("\r\n")[0]).toContain("Employee code,Name,Paid days");
    expect(text).toContain("37250.50");
    expect((await get(worker.token, `/payroll/runs/${runId}/export`)).status).toBe(403);

    const draft = (await get(fin.token, "/payroll/runs")).body.items.find((r: { month: string }) => r.month === thisMonth);
    expect(draft.status).toBe("DRAFT");
    expect((await ctx.http().delete(api(`/payroll/runs/${draft.id}`)).set(bearer(fin.token))).status).toBe(204);
    expect((await get(fin.token, "/payroll/runs")).body.items.map((r: { month: string }) => r.month)).not.toContain(thisMonth);
  });
});
