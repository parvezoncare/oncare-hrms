import { Inject, Injectable } from "@nestjs/common";
import { contains } from "@peopleos/database";
import { hasPermission } from "@peopleos/business-rules";
import type { LeaveTypeInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";
import { page } from "../org/list";

@Injectable()
export class LeaveTypesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** Anyone who can apply for leave needs the list; administrators manage it. */
  async list(auth: AuthContext, q: { page: number; pageSize: number; search?: string; isActive?: boolean }) {
    if (!hasPermission(auth.grants, "leave:apply") && !hasPermission(auth.grants, "leave:manage")) throw AppError.forbidden();
    const where = {
      organizationId: auth.organizationId,
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(q.search ? { $or: [{ name: contains(q.search) }, { code: contains(q.search) }] } : {}),
    };
    const [total, items] = await Promise.all([
      this.db.leaveType.count({ where }),
      this.db.leaveType.findMany({ where, orderBy: [{ isActive: "desc" }, { name: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return page(items, total, q);
  }

  private normalise(input: LeaveTypeInput): Omit<LeaveTypeInput, "code"> {
    const { code: _code, ...rest } = input;
    void _code;
    if (rest.encashable && rest.maxEncashDays <= 0) throw AppError.badRequest("ENCASH_LIMIT_REQUIRED", "Say how many days can be encashed in a leave year.");
    // Work from home never uses a balance; compensatory off is credited from claims, not by a quota.
    if (rest.kind === "WFH") return { ...rest, unlimited: true, daysPerYear: 0, carryForwardMax: 0, encashable: false, maxEncashDays: 0 };
    if (rest.kind === "COMP_OFF") return { ...rest, unlimited: false, daysPerYear: 0, accrual: "YEARLY", encashable: false, maxEncashDays: 0 };
    // A type with no limit has no quota to carry or accrue, and nothing to encash.
    return rest.unlimited ? { ...rest, daysPerYear: 0, carryForwardMax: 0, encashable: false, maxEncashDays: 0 } : { ...rest, maxEncashDays: rest.encashable ? rest.maxEncashDays : 0 };
  }

  async create(auth: AuthContext, input: LeaveTypeInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "leave:manage");
    return this.db.transaction(async (tx) => {
      const row = await this.db.leaveType.create({ data: { ...this.normalise(input), code: input.code, organizationId: auth.organizationId }, tx });
      await this.audit.record({ action: "leave_type.create", entityType: "LeaveType", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  async update(auth: AuthContext, id: string, input: Omit<LeaveTypeInput, "code">, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "leave:manage");
    return this.db.transaction(async (tx) => {
      const before = await this.db.leaveType.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Leave type");
      const after = await this.db.leaveType.update({ where: { id }, data: this.normalise({ ...input, code: before.code }), tx });
      await this.audit.record({ action: "leave_type.update", entityType: "LeaveType", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "leave:manage");
    return this.db.transaction(async (tx) => {
      const before = await this.db.leaveType.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Leave type");
      const after = await this.db.leaveType.update({ where: { id }, data: { isActive }, tx });
      await this.audit.record({ action: isActive ? "leave_type.activate" : "leave_type.deactivate", entityType: "LeaveType", entityId: id, actor: auth, changes: diff({ isActive: before.isActive }, { isActive }), meta }, tx);
      return after;
    });
  }
}
