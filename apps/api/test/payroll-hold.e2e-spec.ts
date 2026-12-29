import { bearer, createStructure, createTestContext, createUser, employeeFixture, login, loginAdmin, type TestContext } from "./helpers";

/**
 * Two Oncare payroll rules that need their own fresh organization: a person paid without
 * attendance (a promoter or founder), and holding the payout of someone who joins after the
 * 25th until it is released with a later month's payroll. Both need to set salaries and run
 * payroll in specific historical months, which a shared context's finalized runs would lock.
 */
let ctx: TestContext;
let s: Awaited<ReturnType<typeof createStructure>>;
let admin: string;
const api = (p: string) => `/api/v1${p}`;
const get = (token: string, path: string) => ctx.http().get(api(path)).set(bearer(token));
const post = (token: string, path: string, body: Record<string, unknown> = {}) => ctx.http().post(api(path)).set(bearer(token)).send(body);
const put = (token: string, path: string, body: Record<string, unknown>) => ctx.http().put(api(path)).set(bearer(token)).send(body);
const salary = (over: Record<string, unknown> = {}) => ({ effectiveFrom: "2024-01-01", basic: 20000, hra: 8000, other: 7000, pfApplicable: false, esiApplicable: false, ptApplicable: false, ...over });
let seq = 0;

interface Person {
  employeeId: string;
  token: string;
}

async function person(joinedOn = "2020-01-01", grants: { roleKey: string; scopeType: "ORGANIZATION" | "SELF" }[] = [{ roleKey: "EMPLOYEE", scopeType: "SELF" }]): Promise<Person> {
  const dept = await ctx.db.department.findFirstOrThrow({ where: { centreId: s.c2.id } });
  const post2 = await ctx.db.designation.findFirstOrThrow({ where: { departmentId: dept.id } });
  const e = await ctx.db.employee.create({ data: employeeFixture(ctx.orgId, `H${++seq}`, { dateOfJoining: new Date(`${joinedOn}T00:00:00Z`) }) });
  await ctx.db.employment.create({ data: { employeeId: e.id, legalEntityId: s.c2.legalEntityId, centreId: s.c2.id, departmentId: dept.id, designationId: post2.id, reportingManagerId: null, effectiveFrom: new Date(joinedOn) } });
  const u = await createUser(ctx, { employeeId: e.id, grants });
  return { employeeId: e.id, token: (await login(ctx, u.email)).token };
}

let fin: Person;

beforeAll(async () => {
  ctx = await createTestContext();
  s = await createStructure(ctx);
  admin = await loginAdmin(ctx);
  const d = await ctx.db.department.create({ data: { organizationId: ctx.orgId, centreId: s.c2.id, code: "NUR", name: "Nursing" } });
  await ctx.db.designation.create({ data: { organizationId: ctx.orgId, departmentId: d.id, centreId: s.c2.id, code: "SN", name: "Nurse" } });
  fin = await person("2020-01-01", [{ roleKey: "FINANCE_ADMIN", scopeType: "ORGANIZATION" }]);
});
afterAll(async () => {
  await ctx.close();
});

describe("a promoter paid without attendance", () => {
  it("has no loss of pay however much attendance is missing", async () => {
    const promoter = await person();
    expect((await put(fin.token, `/payroll/salaries/${promoter.employeeId}`, salary({ effectiveFrom: "2023-01-01", payWithoutAttendance: true }))).status).toBe(200);
    const made = await post(fin.token, "/payroll/runs", { month: "2023-01" });
    expect(made.status).toBe(201);
    const slip = made.body.payslips.find((x: { employee: { id: string } }) => x.employee.id === promoter.employeeId);
    // No punches at all that month would ordinarily be close to a full month of absences.
    expect(slip).toMatchObject({ lopAuto: 0, lopDays: 0, paidDays: slip.monthDays, earnedGross: 35000, held: false });
  });
});

describe("holding the payout of someone who joins after the 25th", () => {
  const JAN = "2024-01";
  const FEB = "2024-02";
  let joiner: Person;
  let claimId: string;
  let janRunId: string;

  beforeAll(async () => {
    joiner = await person("2024-01-27");
    await put(fin.token, `/payroll/salaries/${joiner.employeeId}`, salary());
    const cats = await get(admin, "/expenses/categories?pageSize=50");
    const travel = cats.body.items.find((c: { code: string }) => c.code === "TRAVEL").id;
    const claim = await ctx.db.expenseClaim.create({
      data: { organizationId: ctx.orgId, employeeId: joiner.employeeId, centreId: s.c2.id, categoryId: travel, expenseDate: "2024-01-28", amountPaise: 50000, description: "Cab", status: "APPROVED", steps: [], step: 0, trail: [] },
    });
    claimId = claim.id;
  });

  it("holds the payout automatically, and a draft run cannot be released", async () => {
    const made = await post(fin.token, "/payroll/runs", { month: JAN });
    expect(made.status).toBe(201);
    janRunId = made.body.run.id;
    const slip = made.body.payslips.find((x: { employee: { id: string } }) => x.employee.id === joiner.employeeId);
    expect(slip).toMatchObject({ holdAuto: true, holdOverride: null, held: true, releasedAt: null });
    expect(slip.additions.map((a: { code: string }) => a.code)).toContain("REIMBURSEMENT");
    expect(made.body.run.held).toBe(1);
    expect((await post(fin.token, `/payroll/payslips/${slip.id}/release`)).body.error.code).toBe("RUN_NOT_FINAL");
  });

  it("does not pay the claim when the run is finalized, because the payout is held", async () => {
    const done = await post(fin.token, `/payroll/runs/${janRunId}/finalize`);
    expect(done.status).toBe(200);
    expect((await ctx.db.expenseClaim.findByIdOrThrow(claimId)).status).toBe("APPROVED");
  });

  it("does not count the claim again in next month's payroll while the hold is still open", async () => {
    const feb = await post(fin.token, "/payroll/runs", { month: FEB });
    expect(feb.status).toBe(201);
    const slip = feb.body.payslips.find((x: { employee: { id: string } }) => x.employee.id === joiner.employeeId);
    expect(slip.holdAuto).toBe(false);
    expect(slip.additions.map((a: { code: string }) => a.code)).not.toContain("REIMBURSEMENT");
  });

  it("is released only by someone who manages payroll, pays the claim, and cannot be released twice", async () => {
    const janSlip = (await get(fin.token, `/payroll/runs/${janRunId}`)).body.payslips.find((x: { employee: { id: string } }) => x.employee.id === joiner.employeeId);
    expect((await post(joiner.token, `/payroll/payslips/${janSlip.id}/release`)).status).toBe(403);
    const released = await post(fin.token, `/payroll/payslips/${janSlip.id}/release`);
    expect(released.status).toBe(200);
    expect(released.body).toMatchObject({ held: false, releasedAt: expect.any(String) });
    expect((await ctx.db.expenseClaim.findByIdOrThrow(claimId)).status).toBe("PAID");
    expect((await post(fin.token, `/payroll/payslips/${janSlip.id}/release`)).body.error.code).toBe("ALREADY_RELEASED");
    // Releasing a payslip that was never held makes no sense.
    const feb = (await get(fin.token, "/payroll/runs")).body.items.find((r: { month: string }) => r.month === FEB);
    const febSlip = (await get(fin.token, `/payroll/runs/${feb.id}`)).body.payslips.find((x: { employee: { id: string } }) => x.employee.id === joiner.employeeId);
    expect((await post(fin.token, `/payroll/payslips/${febSlip.id}/release`)).body.error.code).toBe("NOT_HELD");
  });

  it("can be overridden by hand either way", async () => {
    const feb = (await get(fin.token, "/payroll/runs")).body.items.find((r: { month: string }) => r.month === FEB);
    const febSlip = (await get(fin.token, `/payroll/runs/${feb.id}`)).body.payslips.find((x: { employee: { id: string } }) => x.employee.id === joiner.employeeId);
    const held = await put(fin.token, `/payroll/payslips/${febSlip.id}/adjustments`, { lopDays: "", hold: true, adjustments: [] });
    expect(held.body.payslips.find((x: { employee: { id: string } }) => x.employee.id === joiner.employeeId)).toMatchObject({ holdOverride: true, held: true });
    const unheld = await put(fin.token, `/payroll/payslips/${febSlip.id}/adjustments`, { lopDays: "", hold: false, adjustments: [] });
    expect(unheld.body.payslips.find((x: { employee: { id: string } }) => x.employee.id === joiner.employeeId)).toMatchObject({ holdOverride: false, held: false });
  });
});
