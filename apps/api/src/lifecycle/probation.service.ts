import { Inject, Injectable } from "@nestjs/common";
import { istDateKey } from "@peopleos/business-rules";
import type { ProbationItemDto } from "@peopleos/shared-types";
import type { ProbationActionInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { DB, type Db } from "../infra/infra.module";
import { NotificationsService } from "../notifications/notifications.service";

const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const addDays = (d: string, n: number) => iso(new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000));

/** People still on probation, soonest first, and what HR does about them: confirm, or give more time. */
@Injectable()
export class ProbationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Probation that ends within `withinDays` (or has already ended without confirmation). */
  async list(auth: AuthContext, withinDays: number): Promise<{ items: ProbationItemDto[] }> {
    const today = istDateKey(new Date());
    const where = {
      $and: [
        { organizationId: auth.organizationId, deletedAt: null, status: "ACTIVE", confirmationDate: null, probationEndDate: { $ne: null, $lte: toDate(addDays(today, withinDays)) } },
        await this.employees.visibility(auth, "employee:read"),
      ],
    };
    const rows = await this.db.employee.findMany({ where, orderBy: [{ probationEndDate: "asc" }, { id: "asc" }], take: 500 });
    const employments = rows.length ? await this.db.employment.findMany({ where: { employeeId: { $in: rows.map((r) => r.id) }, effectiveTo: null } }) : [];
    const [centres, departments, posts] = await Promise.all([
      this.db.centre.findMany({ where: { id: { $in: [...new Set(employments.map((e) => e.centreId))] } } }),
      this.db.department.findMany({ where: { id: { $in: [...new Set(employments.map((e) => e.departmentId))] } } }),
      this.db.designation.findMany({ where: { id: { $in: [...new Set(employments.map((e) => e.designationId))] } } }),
    ]);
    const by = <T extends { id: string; name: string }>(list: T[]) => new Map(list.map((x) => [x.id, x.name]));
    const [c, d, p] = [by(centres), by(departments), by(posts)];
    const emp = new Map(employments.map((e) => [e.employeeId, e]));
    return {
      items: rows.map((r) => {
        const e = emp.get(r.id);
        const end = iso(r.probationEndDate!);
        return {
          employee: { id: r.id, employeeCode: r.employeeCode, name: `${r.firstName} ${r.lastName}`, designation: e ? (p.get(e.designationId) ?? null) : null, department: e ? (d.get(e.departmentId) ?? null) : null, centre: e ? (c.get(e.centreId) ?? null) : null, hasPhoto: !!r.photoKey },
          dateOfJoining: r.dateOfJoining ? iso(r.dateOfJoining) : null,
          probationEndDate: end,
          probationStatus: r.probationExtended ? "EXTENDED" : "ONGOING",
          daysLeft: daysBetween(today, end),
        };
      }),
    };
  }

  /** Confirms the person from a day, or moves the end of probation later. */
  async act(auth: AuthContext, employeeId: string, input: ProbationActionInput, meta: RequestMeta): Promise<ProbationItemDto | { confirmed: true; confirmationDate: string }> {
    const employee = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null } });
    if (!employee) throw AppError.notFound("Employee");
    const ctx = await this.employees.contextFor(employeeId);
    this.access.assertVisible(auth, "employee:read", ctx, "Employee");
    this.access.assert(auth, "employee:update", ctx);
    if (employee.status !== "ACTIVE") throw AppError.conflict("EMPLOYEE_INACTIVE", "Only active employees can be confirmed.");
    if (employee.confirmationDate) throw AppError.conflict("ALREADY_CONFIRMED", "This person is already confirmed.");
    if (!employee.probationEndDate) throw AppError.conflict("NO_PROBATION", "This person has no probation period set.");
    const today = istDateKey(new Date());
    let confirmed = false;
    let result: Date;
    if (input.action === "CONFIRM") {
      const date = input.date ?? today;
      if (employee.dateOfJoining && toDate(date) < employee.dateOfJoining) throw AppError.badRequest("BEFORE_JOINING", "The confirmation date cannot be before the joining date.");
      confirmed = true;
      result = toDate(date);
      await this.db.transaction(async (tx) => {
        await this.db.employee.update({ where: { id: employeeId }, data: { confirmationDate: result }, tx });
        await this.audit.record({ action: "employee.confirm", entityType: "Employee", entityId: employeeId, actor: auth, changes: { confirmationDate: date, note: input.note }, meta }, tx);
      });
    } else {
      const to = toDate(input.extendTo!);
      if (to <= employee.probationEndDate) throw AppError.badRequest("NOT_LATER", `The new end date must be after ${iso(employee.probationEndDate)}.`);
      result = to;
      await this.db.transaction(async (tx) => {
        await this.db.employee.update({ where: { id: employeeId }, data: { probationEndDate: to, probationExtended: true }, tx });
        await this.audit.record({ action: "employee.probation_extend", entityType: "Employee", entityId: employeeId, actor: auth, changes: { from: iso(employee.probationEndDate!), to: input.extendTo, note: input.note }, meta }, tx);
      });
    }
    const user = await this.db.user.findFirst({ where: { employeeId } });
    if (user) {
      await this.notifications.notify([user.id], {
        organizationId: auth.organizationId,
        kind: "probation.decided",
        title: confirmed ? "You have been confirmed" : "Your probation has been extended",
        body: confirmed ? `Your employment is confirmed from ${iso(result)}.${input.note ? ` ${input.note}` : ""}` : `Your probation now ends on ${iso(result)}.${input.note ? ` ${input.note}` : ""}`,
        link: "/",
        email: { buttonLabel: "Open Oncare HRMS" },
      });
    }
    if (confirmed) return { confirmed: true, confirmationDate: iso(result) };
    return (await this.list(auth, 3650)).items.find((i) => i.employee.id === employeeId)!;
  }
}