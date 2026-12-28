import { Inject, Injectable } from "@nestjs/common";
import { hasPermission, istDateKey } from "@peopleos/business-rules";
import type { PermissionCode, ReportCell, ReportColumnDto, ReportDto, ReportInfoDto } from "@peopleos/shared-types";
import type { ReportQuery } from "@peopleos/validation";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rupees = (paise: number) => Math.round(paise) / 100;
const TYPES = ["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN", "CONSULTANT"] as const;
const TYPE_LABEL: Record<string, string> = { FULL_TIME: "Full time", PART_TIME: "Part time", CONTRACT: "Contract", INTERN: "Intern", CONSULTANT: "Consultant" };
const TICKET_LABEL: Record<string, string> = { HR_QUERY: "HR question", PAYROLL: "Payroll", LEAVE_ATTENDANCE: "Leave or attendance", IT_SUPPORT: "IT support", ASSET: "Asset", FACILITIES: "Facilities", OTHER: "Other" };
const ASSET_LABEL: Record<string, string> = { LAPTOP: "Laptop", DESKTOP: "Desktop", PHONE: "Phone", SIM_CARD: "SIM card", ID_CARD: "ID card", ACCESS_CARD: "Access card", UNIFORM: "Uniform", EQUIPMENT: "Equipment", FURNITURE: "Furniture", OTHER: "Other" };const csvCell = (v: ReportCell): string => {
  const s = v === null ? "" : String(v);
  // A spreadsheet reads a cell starting with = + - or @ as a formula.
  const safe = typeof v === "string" && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

interface Spec {
  info: ReportInfoDto;
  /** The permissions needed on top of reading reports. */
  needs: PermissionCode[];
  run: (ctx: Ctx) => Promise<Omit<ReportDto, "key" | "title" | "description" | "generatedAt" | "scope">>;
}
interface Ctx {
  org: string;
  from: string;
  to: string;
  centreId: string | null;
}

/**
 * Reports for HR and finance: each is a small table computed from live data, which can also be
 * downloaded as a spreadsheet. A report that shows pay or claims needs the permission for that area too.
 */
@Injectable()
export class ReportsService {
  private readonly specs: Spec[];

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {
    this.specs = [
      { info: { key: "headcount", title: "Headcount", description: "Current employees by centre, with employment type and gender.", filters: ["centre"] }, needs: ["employee:read"], run: (c) => this.headcount(c) },
      { info: { key: "movement", title: "Joiners and leavers", description: "Who joined and who left in a period, and the attrition rate.", filters: ["range", "centre"] }, needs: ["employee:read"], run: (c) => this.movement(c) },
      { info: { key: "leave", title: "Leave taken", description: "Approved leave days by leave type in a period.", filters: ["range", "centre"] }, needs: ["leave:read"], run: (c) => this.leave(c) },
      { info: { key: "payroll", title: "Payroll cost", description: "Gross pay, deductions, net pay and the company's PF and ESI for each final month.", filters: ["range"] }, needs: ["payroll:manage"], run: (c) => this.payroll(c) },
      { info: { key: "expenses", title: "Expense claims", description: "Claims by category in a period: how many, how much, how much is paid.", filters: ["range", "centre"] }, needs: ["expense:manage"], run: (c) => this.expenses(c) },
      { info: { key: "recruitment", title: "Hiring pipeline", description: "Candidates at each stage for every job opening.", filters: [] }, needs: ["recruitment:read"], run: (c) => this.recruitment(c) },
      { info: { key: "assets", title: "Assets", description: "Assets by category: how many exist, are in use, in repair or retired.", filters: ["centre"] }, needs: ["asset:manage"], run: (c) => this.assets(c) },
      { info: { key: "helpdesk", title: "Helpdesk", description: "Tickets raised in a period by category, with how many are still open.", filters: ["range"] }, needs: ["helpdesk:manage"], run: (c) => this.helpdesk(c) },
    ];
  }

  private allowed(auth: AuthContext, s: Spec) {
    return hasPermission(auth.grants, "report:read") && s.needs.every((p) => hasPermission(auth.grants, p));
  }

  list(auth: AuthContext): { items: ReportInfoDto[] } {
    return { items: this.specs.filter((s) => this.allowed(auth, s)).map((s) => s.info) };
  }

  async run(auth: AuthContext, key: string, q: ReportQuery, meta: RequestMeta): Promise<ReportDto> {
    const spec = this.specs.find((s) => s.info.key === key);
    if (!spec || !this.allowed(auth, spec)) throw AppError.notFound("Report");
    const today = istDateKey(new Date());
    const to = q.to ?? today;
    const from = q.from ?? addDays(to, -90);
    if (q.centreId && !(await this.db.centre.findFirst({ where: { id: q.centreId, organizationId: auth.organizationId } }))) throw AppError.badRequest("CENTRE_NOT_FOUND", "That centre does not exist.");
    const centre = q.centreId ? await this.db.centre.findById(q.centreId) : null;
    const body = await spec.run({ org: auth.organizationId, from, to, centreId: q.centreId ?? null });
    const uses = spec.info.filters;
    const scope = [uses.includes("range") ? `${from} to ${to}` : "as of today", uses.includes("centre") ? (centre ? centre.name : "all centres") : null].filter(Boolean).join(", ");
    await this.audit.record({ action: q.format === "csv" ? "report.download" : "report.view", entityType: "Report", entityId: null, actor: auth, changes: { report: key, from, to, centreId: q.centreId ?? null }, meta });
    return { key, title: spec.info.title, description: spec.info.description, generatedAt: new Date().toISOString(), scope, ...body };
  }

  csv(r: ReportDto): { name: string; text: string } {
    const lines = [r.columns.map((c) => csvCell(c.label)).join(",")];
    for (const row of r.rows) lines.push(r.columns.map((c) => csvCell(row[c.key] ?? null)).join(","));
    if (r.totals) lines.push(r.columns.map((c) => csvCell(r.totals![c.key] ?? null)).join(","));
    return { name: `${r.key}-${istDateKey(new Date())}.csv`, text: `\uFEFF${lines.join("\r\n")}\r\n` };
  }

  // ------------------------------------------------------------------- helpers
  private totalsOf(columns: ReportColumnDto[], rows: Record<string, ReportCell>[], label: string): Record<string, ReportCell> {
    const t: Record<string, ReportCell> = { [columns[0]!.key]: label };
    for (const c of columns.slice(1)) if (c.type === "number" || c.type === "money") t[c.key] = Math.round(rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0) * 100) / 100;
    return t;
  }

  /** Current employment of the people who work here now. */
  private async current(ctx: Ctx) {
    const people = await this.db.employee.findMany({ where: { organizationId: ctx.org, deletedAt: null, status: { $in: ["ACTIVE", "ON_NOTICE"] } } });
    const employments = await this.db.employment.findMany({ where: { employeeId: { $in: people.map((p) => p.id) }, effectiveTo: null, ...(ctx.centreId ? { centreId: ctx.centreId } : {}) } });
    const byEmp = new Map(employments.map((m) => [m.employeeId, m]));
    const centres = new Map((await this.db.centre.findMany({ where: { organizationId: ctx.org } })).map((c) => [c.id, c.name]));
    return { people: people.filter((p) => byEmp.has(p.id)), byEmp, centres };
  }

  // ------------------------------------------------------------------- reports
  private async headcount(ctx: Ctx) {
    const { people, byEmp, centres } = await this.current(ctx);
    const columns: ReportColumnDto[] = [{ key: "centre", label: "Centre", type: "text" }, { key: "total", label: "Total", type: "number" }, ...TYPES.map((t) => ({ key: t, label: TYPE_LABEL[t]!, type: "number" as const })), { key: "male", label: "Men", type: "number" }, { key: "female", label: "Women", type: "number" }, { key: "other", label: "Other or not set", type: "number" }];
    const rows = new Map<string, Record<string, ReportCell>>();
    for (const p of people) {
      const m = byEmp.get(p.id)!;
      const name = centres.get(m.centreId) ?? "Unknown";
      const r = rows.get(name) ?? { centre: name, total: 0, ...Object.fromEntries(TYPES.map((t) => [t, 0])), male: 0, female: 0, other: 0 };
      r.total = (r.total as number) + 1;
      r[m.employmentType] = ((r[m.employmentType] as number) ?? 0) + 1;
      const g = p.gender === "MALE" ? "male" : p.gender === "FEMALE" ? "female" : "other";
      r[g] = (r[g] as number) + 1;
      rows.set(name, r);
    }
    const list = [...rows.values()].sort((a, b) => (b.total as number) - (a.total as number) || String(a.centre).localeCompare(String(b.centre)));
    const notes = [`${people.filter((p) => !p.gender).length} people have no gender recorded yet.`];
    return { columns, rows: list, totals: this.totalsOf(columns, list, "All"), notes };
  }

  private async movement(ctx: Ctx) {
    const people = await this.db.employee.findMany({ where: { organizationId: ctx.org, deletedAt: null } });
    const emp = await this.db.employment.findMany({ where: { employeeId: { $in: people.map((p) => p.id) } }, orderBy: [{ effectiveFrom: "asc" }] });
    const lastCentre = new Map<string, string>();
    for (const m of emp) lastCentre.set(m.employeeId, m.centreId);
    const centres = new Map((await this.db.centre.findMany({ where: { organizationId: ctx.org } })).map((c) => [c.id, c.name]));
    const inCentre = (id: string) => !ctx.centreId || lastCentre.get(id) === ctx.centreId;
    const joined = people.filter((p) => p.dateOfJoining && inCentre(p.id) && istDateKey(p.dateOfJoining) >= ctx.from && istDateKey(p.dateOfJoining) <= ctx.to);
    const seps = (await this.db.separation.findMany({ where: { organizationId: ctx.org, status: "COMPLETED", lastWorkingDate: { $gte: ctx.from, $lte: ctx.to } } })).filter((s) => inCentre(s.employeeId));
    const byId = new Map(people.map((p) => [p.id, p]));
    const columns: ReportColumnDto[] = [{ key: "event", label: "Event", type: "text" }, { key: "date", label: "Date", type: "date" }, { key: "code", label: "Code", type: "text" }, { key: "name", label: "Name", type: "text" }, { key: "centre", label: "Centre", type: "text" }, { key: "detail", label: "Detail", type: "text" }];
    const rows: Record<string, ReportCell>[] = [
      ...joined.map((p) => ({ event: "Joined", date: istDateKey(p.dateOfJoining!), code: p.employeeCode, name: `${p.firstName} ${p.lastName}`, centre: centres.get(lastCentre.get(p.id) ?? "") ?? null, detail: null })),
      ...seps.map((s) => {
        const p = byId.get(s.employeeId);
        return { event: "Left", date: s.lastWorkingDate, code: p?.employeeCode ?? null, name: p ? `${p.firstName} ${p.lastName}` : "Former employee", centre: centres.get(s.centreId) ?? null, detail: s.type.replace(/_/g, " ").toLowerCase() };
      }),
    ].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    // Average of the headcount at the start and the end of the period.
    const leftBefore = new Set((await this.db.separation.findMany({ where: { organizationId: ctx.org, status: "COMPLETED", lastWorkingDate: { $lt: ctx.from } } })).map((s) => s.employeeId));
    const startCount = people.filter((p) => inCentre(p.id) && p.dateOfJoining && istDateKey(p.dateOfJoining) < ctx.from && !leftBefore.has(p.id)).length;
    const endCount = startCount + joined.length - seps.length;
    const avg = (Math.max(startCount, 0) + Math.max(endCount, 0)) / 2;
    const notes = [`${joined.length} joined and ${seps.length} left. ${avg > 0 ? `Attrition for the period is ${((seps.length / avg) * 100).toFixed(1)}% of an average headcount of ${avg.toFixed(1)}.` : "There is no headcount to work an attrition rate from."}`, "People with no joining date recorded are not counted as joiners."];
    return { columns, rows, totals: null, notes };
  }

  private async leave(ctx: Ctx) {
    const reqs = await this.db.leaveRequest.findMany({ where: { organizationId: ctx.org, kind: "LEAVE", status: "APPROVED", fromDate: { $lte: ctx.to }, toDate: { $gte: ctx.from }, ...(ctx.centreId ? { centreId: ctx.centreId } : {}) } });
    const types = new Map((await this.db.leaveType.findMany({ where: { organizationId: ctx.org } })).map((t) => [t.id, t]));
    const columns: ReportColumnDto[] = [{ key: "type", label: "Leave type", type: "text" }, { key: "requests", label: "Requests", type: "number" }, { key: "people", label: "People", type: "number" }, { key: "days", label: "Days", type: "number" }];
    const acc = new Map<string, { n: number; people: Set<string>; days: number }>();
    for (const r of reqs) {
      const a = acc.get(r.leaveTypeId) ?? { n: 0, people: new Set<string>(), days: 0 };
      a.n++;
      a.people.add(r.employeeId);
      a.days += r.days;
      acc.set(r.leaveTypeId, a);
    }
    const rows = [...acc].map(([id, a]) => ({ type: types.get(id)?.name ?? "Unknown", requests: a.n, people: a.people.size, days: a.days })).sort((a, b) => b.days - a.days);
    const totals = this.totalsOf(columns, rows, "All types");
    totals.people = new Set(reqs.map((r) => r.employeeId)).size;
    return { columns, rows, totals, notes: ["A request that crosses the period's edge is counted in full."] };
  }

  private async payroll(ctx: Ctx) {
    const months = { from: ctx.from.slice(0, 7), to: ctx.to.slice(0, 7) };
    const runs = await this.db.payrollRun.findMany({ where: { organizationId: ctx.org, status: "FINALIZED", month: { $gte: months.from, $lte: months.to } }, orderBy: [{ month: "asc" }] });
    const slips = runs.length ? await this.db.payslip.findMany({ where: { runId: { $in: runs.map((r) => r.id) } } }) : [];
    const columns: ReportColumnDto[] = [{ key: "month", label: "Month", type: "text" }, { key: "people", label: "People", type: "number" }, { key: "gross", label: "Gross pay", type: "money" }, { key: "deductions", label: "Deductions", type: "money" }, { key: "net", label: "Net pay", type: "money" }, { key: "employer", label: "PF and ESI by the company", type: "money" }, { key: "cost", label: "Total cost to the company", type: "money" }];
    const rows = runs.map((r) => {
      const mine = slips.filter((s) => s.runId === r.id);
      const sum = (f: (s: (typeof slips)[number]) => number) => rupees(mine.reduce((t, s) => t + f(s), 0));
      const employer = sum((s) => s.employer.reduce((t, l) => t + l.paise, 0));
      const gross = sum((s) => s.grossPaise);
      return { month: monthLabel(r.month), people: mine.length, gross, deductions: sum((s) => s.totalDeductionsPaise), net: sum((s) => s.netPaise), employer, cost: Math.round((gross + employer) * 100) / 100 };
    });
    const totals = this.totalsOf(columns, rows, "All months");
    delete totals.people;
    return { columns, rows, totals, notes: ["Only final payroll runs are counted. The cost is gross pay plus the company's PF and ESI."] };
  }

  private async expenses(ctx: Ctx) {
    const claims = await this.db.expenseClaim.findMany({ where: { organizationId: ctx.org, expenseDate: { $gte: ctx.from, $lte: ctx.to }, ...(ctx.centreId ? { centreId: ctx.centreId } : {}) } });
    const cats = new Map((await this.db.expenseCategory.findMany({ where: { organizationId: ctx.org } })).map((c) => [c.id, c.name]));
    const columns: ReportColumnDto[] = [{ key: "category", label: "Category", type: "text" }, { key: "claims", label: "Claims", type: "number" }, { key: "claimed", label: "Claimed", type: "money" }, { key: "approved", label: "Approved, to be paid", type: "money" }, { key: "paid", label: "Paid", type: "money" }, { key: "rejected", label: "Rejected", type: "money" }];
    const acc = new Map<string, Record<string, number>>();
    for (const c of claims) {
      const a = acc.get(c.categoryId) ?? { claims: 0, claimed: 0, approved: 0, paid: 0, rejected: 0 };
      a.claims!++;
      if (c.status !== "CANCELLED") a.claimed! += c.amountPaise;
      if (c.status === "APPROVED") a.approved! += c.amountPaise;
      if (c.status === "PAID") a.paid! += c.amountPaise;
      if (c.status === "REJECTED") a.rejected! += c.amountPaise;
      acc.set(c.categoryId, a);
    }
    const rows = [...acc].map(([id, a]) => ({ category: cats.get(id) ?? "Unknown", claims: a.claims!, claimed: rupees(a.claimed!), approved: rupees(a.approved!), paid: rupees(a.paid!), rejected: rupees(a.rejected!) })).sort((a, b) => b.claimed - a.claimed);
    return { columns, rows, totals: this.totalsOf(columns, rows, "All categories"), notes: ["Claims are counted by the date of the expense. Cancelled claims are not in the amount claimed."] };
  }

  private async recruitment(ctx: Ctx) {
    const jobs = await this.db.jobOpening.findMany({ where: { organizationId: ctx.org }, orderBy: [{ createdAt: "desc" }] });
    const apps = jobs.length ? await this.db.jobApplication.findMany({ where: { jobId: { $in: jobs.map((j) => j.id) } } }) : [];
    const stages = ["APPLIED", "SCREENING", "INTERVIEW", "OFFER", "HIRED", "REJECTED", "WITHDRAWN"] as const;
    const columns: ReportColumnDto[] = [{ key: "job", label: "Opening", type: "text" }, { key: "status", label: "Status", type: "text" }, { key: "openings", label: "Positions", type: "number" }, ...stages.map((s) => ({ key: s, label: s.charAt(0) + s.slice(1).toLowerCase(), type: "number" as const })), { key: "total", label: "All candidates", type: "number" }];
    const rows = jobs.map((j) => {
      const mine = apps.filter((a) => a.jobId === j.id);
      return { job: j.title, status: j.status.replace("_", " ").toLowerCase(), openings: j.openings, ...Object.fromEntries(stages.map((s) => [s, mine.filter((a) => a.stage === s).length])), total: mine.length };
    });
    const totals = this.totalsOf(columns, rows, "All openings");
    return { columns, rows, totals, notes: [] };
  }

  private async assets(ctx: Ctx) {
    const rows0 = await this.db.asset.findMany({ where: { organizationId: ctx.org, ...(ctx.centreId ? { centreId: ctx.centreId } : {}) } });
    const columns: ReportColumnDto[] = [{ key: "category", label: "Category", type: "text" }, { key: "total", label: "Total", type: "number" }, { key: "assigned", label: "In use", type: "number" }, { key: "available", label: "Available", type: "number" }, { key: "repair", label: "In repair", type: "number" }, { key: "retired", label: "Retired", type: "number" }, { key: "value", label: "Purchase value", type: "money" }];
    const acc = new Map<string, Record<string, number>>();
    for (const a of rows0) {
      const r = acc.get(a.category) ?? { total: 0, assigned: 0, available: 0, repair: 0, retired: 0, value: 0 };
      r.total!++;
      if (a.status === "ASSIGNED") r.assigned!++;
      if (a.status === "AVAILABLE") r.available!++;
      if (a.status === "IN_REPAIR") r.repair!++;
      if (a.status === "RETIRED") r.retired!++;
      r.value! += a.purchaseCostPaise ?? 0;
      acc.set(a.category, r);
    }
    const rows: Record<string, ReportCell>[] = [...acc].map(([category, r]) => ({ category: ASSET_LABEL[category] ?? category, ...r, value: rupees(r.value!) }) as Record<string, ReportCell>).sort((a, b) => Number(b.total) - Number(a.total));
    return { columns, rows, totals: this.totalsOf(columns, rows, "All assets"), notes: [] };
  }

  private async helpdesk(ctx: Ctx) {
    const from = new Date(`${ctx.from}T00:00:00+05:30`);
    const to = new Date(`${ctx.to}T23:59:59+05:30`);
    const tickets = await this.db.ticket.findMany({ where: { organizationId: ctx.org, createdAt: { $gte: from, $lte: to } } });
    const columns: ReportColumnDto[] = [{ key: "category", label: "Category", type: "text" }, { key: "raised", label: "Raised", type: "number" }, { key: "open", label: "Still open", type: "number" }, { key: "resolved", label: "Resolved or closed", type: "number" }, { key: "hours", label: "Average hours to first reply", type: "number" }];
    const acc = new Map<string, { raised: number; open: number; resolved: number; replies: number[] }>();
    for (const t of tickets) {
      const a = acc.get(t.category) ?? { raised: 0, open: 0, resolved: 0, replies: [] };
      a.raised++;
      if (["OPEN", "IN_PROGRESS", "WAITING"].includes(t.status)) a.open++;
      else a.resolved++;
      if (t.firstResponseAt) a.replies.push((t.firstResponseAt.getTime() - t.createdAt.getTime()) / 3_600_000);
      acc.set(t.category, a);
    }
    const rows = [...acc].map(([category, a]) => ({ category: TICKET_LABEL[category] ?? category, raised: a.raised, open: a.open, resolved: a.resolved, hours: a.replies.length ? Math.round((a.replies.reduce((s, x) => s + x, 0) / a.replies.length) * 10) / 10 : null })).sort((a, b) => b.raised - a.raised);
    const totals = this.totalsOf(columns, rows, "All categories");
    delete totals.hours;
    return { columns, rows, totals, notes: [] };
  }
}
