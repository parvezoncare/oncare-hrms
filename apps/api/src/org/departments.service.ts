import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@peopleos/database";
import type { CopyDepartmentsInput, DepartmentInput, ListQuery } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { PRISMA, type Db, type Tx } from "../infra/infra.module";
import { page, skipTake } from "./list";
import { centreVisibility } from "./scope";

const withCentre = { centre: { select: { id: true, name: true, code: true } }, parent: { select: { id: true, name: true, code: true } } } as const;

@Injectable()
export class DepartmentsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  private visibility(auth: AuthContext): Prisma.DepartmentWhereInput {
    return { centre: centreVisibility(this.access, auth, "department:read") };
  }

  async list(auth: AuthContext, q: ListQuery & { centreId?: string }) {
    const where: Prisma.DepartmentWhereInput = {
      AND: [
        { organizationId: auth.organizationId, deletedAt: null },
        this.visibility(auth),
        ...(q.centreId ? [{ centreId: q.centreId }] : []),
        ...(q.isActive !== undefined ? [{ isActive: q.isActive }] : []),
        ...(q.search ? [{ OR: [{ name: { contains: q.search, mode: "insensitive" as const } }, { code: { contains: q.search, mode: "insensitive" as const } }] }] : []),
      ],
    };
    const [total, items] = await Promise.all([
      this.prisma.department.count({ where }),
      this.prisma.department.findMany({ where, orderBy: [{ centre: { name: "asc" } }, { name: "asc" }], ...skipTake(q), include: withCentre }),
    ]);
    return page(items, total, q);
  }

  async get(auth: AuthContext, id: string) {
    const row = await this.prisma.department.findFirst({
      where: { AND: [{ id, organizationId: auth.organizationId, deletedAt: null }, this.visibility(auth)] },
      include: withCentre,
    });
    if (!row) throw AppError.notFound("Department");
    return row;
  }

  /** Loads a department with its centre and asserts the caller may manage it (404 if out of scope). */
  private async loadManaged(tx: Tx, auth: AuthContext, id: string) {
    const dept = await tx.department.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
      include: { centre: { select: { id: true, legalEntityId: true, isActive: true } } },
    });
    if (!dept) throw AppError.notFound("Department");
    this.access.assertVisible(auth, "department:manage", { centreId: dept.centreId, legalEntityId: dept.centre.legalEntityId }, "Department");
    return dept;
  }

  private async assertValidParent(tx: Tx, auth: AuthContext, centreId: string, parentId: string | null, selfId?: string) {
    if (!parentId) return;
    if (parentId === selfId) throw AppError.badRequest("INVALID_PARENT", "A department cannot be its own parent");
    const parent = await tx.department.findFirst({ where: { id: parentId, organizationId: auth.organizationId, deletedAt: null } });
    if (!parent) throw AppError.badRequest("PARENT_NOT_FOUND", "Parent department does not exist");
    if (parent.centreId !== centreId) throw AppError.badRequest("PARENT_OTHER_CENTRE", "The parent department must be in the same centre");
    // Walk up from the proposed parent; meeting `selfId` would create a cycle.
    let cursor: string | null = parent.parentId;
    for (let depth = 0; cursor && depth < 50; depth++) {
      if (cursor === selfId) throw AppError.badRequest("INVALID_PARENT", "That parent would create a loop in the hierarchy");
      const next: { parentId: string | null } | null = await tx.department.findUnique({ where: { id: cursor }, select: { parentId: true } });
      cursor = next?.parentId ?? null;
    }
  }

  private async centreForCreate(tx: Tx | Db, auth: AuthContext, centreId: string) {
    const centre = await tx.centre.findFirst({ where: { id: centreId, organizationId: auth.organizationId, deletedAt: null } });
    if (!centre) throw AppError.badRequest("CENTRE_NOT_FOUND", "Centre does not exist");
    if (!centre.isActive) throw AppError.conflict("CENTRE_INACTIVE", "Centre is inactive");
    this.access.assert(auth, "department:manage", { centreId: centre.id, legalEntityId: centre.legalEntityId });
    return centre;
  }

  async create(auth: AuthContext, input: DepartmentInput, meta: RequestMeta) {
    await this.centreForCreate(this.prisma, auth, input.centreId);
    return this.prisma.$transaction(async (tx) => {
      await this.assertValidParent(tx, auth, input.centreId, input.parentId);
      const row = await tx.department.create({ data: { ...input, organizationId: auth.organizationId } });
      await this.audit.record({ action: "department.create", entityType: "Department", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  async update(auth: AuthContext, id: string, input: Omit<DepartmentInput, "code" | "centreId">, meta: RequestMeta) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.loadManaged(tx, auth, id);
      await this.assertValidParent(tx, auth, before.centreId, input.parentId, id);
      const after = await tx.department.update({ where: { id }, data: input });
      await this.audit.record({ action: "department.update", entityType: "Department", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.loadManaged(tx, auth, id);
      if (isActive && !before.centre.isActive) throw AppError.conflict("CENTRE_INACTIVE", "Reactivate the centre first");
      if (!isActive) {
        const children = await tx.department.count({ where: { parentId: id, isActive: true, deletedAt: null } });
        if (children > 0) throw AppError.conflict("DEPARTMENT_IN_USE", `Deactivate its ${children} sub-department(s) first`, { children });
        const employments = await tx.employment.count({ where: { departmentId: id, effectiveTo: null } });
        if (employments > 0) throw AppError.conflict("DEPARTMENT_IN_USE", `${employments} employee(s) are in this department`, { employments });
      }
      const after = await tx.department.update({ where: { id }, data: { isActive } });
      await this.audit.record(
        { action: isActive ? "department.activate" : "department.deactivate", entityType: "Department", entityId: id, actor: auth, changes: diff({ isActive: before.isActive }, { isActive }), meta },
        tx,
      );
      return after;
    });
  }

  /**
   * Copies departments (and optionally their posts) from one centre to another so the nine
   * hospitals do not each need the same list typed in. Existing codes in the target are left
   * alone, so the operation is safe to repeat.
   */
  async copyFromCentre(auth: AuthContext, targetCentreId: string, input: CopyDepartmentsInput, meta: RequestMeta) {
    if (targetCentreId === input.sourceCentreId) throw AppError.badRequest("SAME_CENTRE", "Choose a different source centre");
    await this.centreForCreate(this.prisma, auth, targetCentreId);
    const source = await this.prisma.centre.findFirst({
      where: { AND: [{ id: input.sourceCentreId, organizationId: auth.organizationId, deletedAt: null }, centreVisibility(this.access, auth, "department:read")] },
    });
    if (!source) throw AppError.notFound("Source centre");

    return this.prisma.$transaction(async (tx) => {
      const sourceDepts = await tx.department.findMany({
        where: { centreId: source.id, deletedAt: null, isActive: true },
        include: { designations: { where: { deletedAt: null, isActive: true } } },
        orderBy: { createdAt: "asc" },
      });
      const existing = await tx.department.findMany({ where: { centreId: targetCentreId }, select: { id: true, code: true } });
      const targetByCode = new Map(existing.map((d) => [d.code, d.id]));
      const sourceCodeById = new Map(sourceDepts.map((d) => [d.id, d.code]));

      let departmentsCreated = 0;
      let designationsCreated = 0;
      const createdIds: string[] = [];
      for (const d of sourceDepts) {
        if (targetByCode.has(d.code)) continue;
        const row = await tx.department.create({ data: { organizationId: auth.organizationId, centreId: targetCentreId, code: d.code, name: d.name } });
        targetByCode.set(d.code, row.id);
        createdIds.push(row.id);
        departmentsCreated++;
      }
      // Second pass for hierarchy, mapping parents by code within the target centre.
      for (const d of sourceDepts) {
        const targetId = targetByCode.get(d.code)!;
        if (!createdIds.includes(targetId) || !d.parentId) continue;
        const parentCode = sourceCodeById.get(d.parentId);
        const parentTarget = parentCode ? targetByCode.get(parentCode) : undefined;
        if (parentTarget) await tx.department.update({ where: { id: targetId }, data: { parentId: parentTarget } });
      }
      if (input.includeDesignations) {
        for (const d of sourceDepts) {
          const targetId = targetByCode.get(d.code)!;
          const have = new Set((await tx.designation.findMany({ where: { departmentId: targetId }, select: { code: true } })).map((x) => x.code));
          for (const p of d.designations) {
            if (have.has(p.code)) continue;
            await tx.designation.create({ data: { organizationId: auth.organizationId, departmentId: targetId, code: p.code, name: p.name, level: p.level } });
            designationsCreated++;
          }
        }
      }
      await this.audit.record(
        { action: "department.copy", entityType: "Centre", entityId: targetCentreId, actor: auth, changes: { sourceCentreId: source.id, departmentsCreated, designationsCreated }, meta },
        tx,
      );
      return { departmentsCreated, designationsCreated, skipped: sourceDepts.length - departmentsCreated };
    });
  }
}
