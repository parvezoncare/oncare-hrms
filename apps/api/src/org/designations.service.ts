import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@peopleos/database";
import type { DesignationInput, ListQuery } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { PRISMA, type Db, type Tx } from "../infra/infra.module";
import { page, skipTake } from "./list";
import { centreVisibility } from "./scope";

const withDepartment = {
  department: { select: { id: true, name: true, code: true, centre: { select: { id: true, name: true, code: true } } } },
} as const;

@Injectable()
export class DesignationsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  private visibility(auth: AuthContext): Prisma.DesignationWhereInput {
    return { department: { centre: centreVisibility(this.access, auth, "designation:read") } };
  }

  async list(auth: AuthContext, q: ListQuery & { centreId?: string; departmentId?: string }) {
    const where: Prisma.DesignationWhereInput = {
      AND: [
        { organizationId: auth.organizationId, deletedAt: null },
        this.visibility(auth),
        ...(q.departmentId ? [{ departmentId: q.departmentId }] : []),
        ...(q.centreId ? [{ department: { centreId: q.centreId } }] : []),
        ...(q.isActive !== undefined ? [{ isActive: q.isActive }] : []),
        ...(q.search ? [{ OR: [{ name: { contains: q.search, mode: "insensitive" as const } }, { code: { contains: q.search, mode: "insensitive" as const } }] }] : []),
      ],
    };
    const [total, items] = await Promise.all([
      this.prisma.designation.count({ where }),
      this.prisma.designation.findMany({
        where,
        orderBy: [{ department: { centre: { name: "asc" } } }, { department: { name: "asc" } }, { level: "asc" }, { name: "asc" }],
        ...skipTake(q),
        include: withDepartment,
      }),
    ]);
    return page(items, total, q);
  }

  async get(auth: AuthContext, id: string) {
    const row = await this.prisma.designation.findFirst({
      where: { AND: [{ id, organizationId: auth.organizationId, deletedAt: null }, this.visibility(auth)] },
      include: withDepartment,
    });
    if (!row) throw AppError.notFound("Designation");
    return row;
  }

  /** Posts are managed with the scope of the centre that owns their department. */
  private async loadManaged(tx: Tx | Db, auth: AuthContext, id: string) {
    const row = await tx.designation.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
      include: { department: { select: { id: true, isActive: true, centreId: true, centre: { select: { legalEntityId: true } } } } },
    });
    if (!row) throw AppError.notFound("Designation");
    this.access.assertVisible(auth, "designation:manage", { centreId: row.department.centreId, legalEntityId: row.department.centre.legalEntityId }, "Designation");
    return row;
  }

  async create(auth: AuthContext, input: DesignationInput, meta: RequestMeta) {
    const dept = await this.prisma.department.findFirst({
      where: { id: input.departmentId, organizationId: auth.organizationId, deletedAt: null },
      include: { centre: { select: { legalEntityId: true } } },
    });
    if (!dept) throw AppError.badRequest("DEPARTMENT_NOT_FOUND", "Department does not exist");
    this.access.assert(auth, "designation:manage", { centreId: dept.centreId, legalEntityId: dept.centre.legalEntityId });
    if (!dept.isActive) throw AppError.conflict("DEPARTMENT_INACTIVE", "Department is inactive");
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.designation.create({ data: { ...input, organizationId: auth.organizationId } });
      await this.audit.record({ action: "designation.create", entityType: "Designation", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  /** A post cannot move to another department: employment history refers to the pair. */
  async update(auth: AuthContext, id: string, input: Omit<DesignationInput, "code" | "departmentId">, meta: RequestMeta) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.loadManaged(tx, auth, id);
      const after = await tx.designation.update({ where: { id }, data: input });
      await this.audit.record({ action: "designation.update", entityType: "Designation", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.loadManaged(tx, auth, id);
      if (isActive && !before.department.isActive) throw AppError.conflict("DEPARTMENT_INACTIVE", "Reactivate the department first");
      if (!isActive) {
        const employments = await tx.employment.count({ where: { designationId: id, effectiveTo: null } });
        if (employments > 0) throw AppError.conflict("DESIGNATION_IN_USE", `${employments} employee(s) hold this designation`, { employments });
      }
      const after = await tx.designation.update({ where: { id }, data: { isActive } });
      await this.audit.record(
        { action: isActive ? "designation.activate" : "designation.deactivate", entityType: "Designation", entityId: id, actor: auth, changes: diff({ isActive: before.isActive }, { isActive }), meta },
        tx,
      );
      return after;
    });
  }
}
