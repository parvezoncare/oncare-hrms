import { Inject, Injectable } from "@nestjs/common";
import { attach, contains } from "@peopleos/database";
import type { CopyDepartmentsInput, DepartmentInput, ListQuery } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db, type Tx } from "../infra/infra.module";
import { page } from "./list";
import { centreIdFilter, centreVisibility, visibleCentreIds } from "./scope";

const byText = (a: string | undefined, b: string | undefined) => (a ?? "").localeCompare(b ?? "", undefined, { sensitivity: "base" });

@Injectable()
export class DepartmentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** Adds `centre` and `parent` (id, name, code) to each department. */
  private async decorate<T extends { centreId: string; parentId: string | null }>(items: T[]) {
    const withCentre = await attach(items, "centreId", this.db.centre, "centre", ["id", "name", "code"]);
    return attach(withCentre, "parentId", this.db.department, "parent", ["id", "name", "code"]);
  }

  async list(auth: AuthContext, q: ListQuery & { centreId?: string }) {
    const visible = await visibleCentreIds(this.db, this.access, auth, "department:read");
    const where = {
      $and: [
        { organizationId: auth.organizationId, deletedAt: null },
        centreIdFilter(visible),
        ...(q.centreId ? [{ centreId: q.centreId }] : []),
        ...(q.isActive !== undefined ? [{ isActive: q.isActive }] : []),
        ...(q.search ? [{ $or: [{ name: contains(q.search) }, { code: contains(q.search) }] }] : []),
      ],
    };
    // Sorted by centre name then department name, which needs the joined centre: the set is small
    // (tens to a few hundred rows), so it is sorted in memory and then paged.
    const rows = await this.decorate(await this.db.department.findMany({ where }));
    rows.sort((a, b) => byText(a.centre?.name, b.centre?.name) || byText(a.name, b.name));
    const start = (q.page - 1) * q.pageSize;
    return page(rows.slice(start, start + q.pageSize), rows.length, q);
  }

  async get(auth: AuthContext, id: string) {
    const visible = await visibleCentreIds(this.db, this.access, auth, "department:read");
    const row = await this.db.department.findFirst({ where: { $and: [{ id, organizationId: auth.organizationId, deletedAt: null }, centreIdFilter(visible)] } });
    if (!row) throw AppError.notFound("Department");
    return (await this.decorate([row]))[0]!;
  }

  /** Loads a department with its centre and asserts the caller may manage it (404 if out of scope). */
  private async loadManaged(tx: Tx, auth: AuthContext, id: string) {
    const dept = await this.db.department.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!dept) throw AppError.notFound("Department");
    const centre = await this.db.centre.findByIdOrThrow(dept.centreId, tx);
    this.access.assertVisible(auth, "department:manage", { centreId: dept.centreId, legalEntityId: centre.legalEntityId }, "Department");
    return { ...dept, centre };
  }

  private async assertValidParent(tx: Tx, auth: AuthContext, centreId: string, parentId: string | null, selfId?: string) {
    if (!parentId) return;
    if (parentId === selfId) throw AppError.badRequest("INVALID_PARENT", "A department cannot be its own parent");
    const parent = await this.db.department.findFirst({ where: { id: parentId, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!parent) throw AppError.badRequest("PARENT_NOT_FOUND", "Parent department does not exist");
    if (parent.centreId !== centreId) throw AppError.badRequest("PARENT_OTHER_CENTRE", "The parent department must be in the same centre");
    // Walk up from the proposed parent; meeting `selfId` would create a cycle.
    let cursor: string | null = parent.parentId;
    for (let depth = 0; cursor && depth < 50; depth++) {
      if (cursor === selfId) throw AppError.badRequest("INVALID_PARENT", "That parent would create a loop in the hierarchy");
      const next = await this.db.department.findById(cursor, tx);
      cursor = next?.parentId ?? null;
    }
  }

  private async centreForCreate(auth: AuthContext, centreId: string, tx?: Tx) {
    const centre = await this.db.centre.findFirst({ where: { id: centreId, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!centre) throw AppError.badRequest("CENTRE_NOT_FOUND", "Centre does not exist");
    if (!centre.isActive) throw AppError.conflict("CENTRE_INACTIVE", "Centre is inactive");
    this.access.assert(auth, "department:manage", { centreId: centre.id, legalEntityId: centre.legalEntityId });
    return centre;
  }

  async create(auth: AuthContext, input: DepartmentInput, meta: RequestMeta) {
    await this.centreForCreate(auth, input.centreId);
    return this.db.transaction(async (tx) => {
      await this.assertValidParent(tx, auth, input.centreId, input.parentId);
      const row = await this.db.department.create({ data: { ...input, organizationId: auth.organizationId }, tx });
      await this.audit.record({ action: "department.create", entityType: "Department", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  async update(auth: AuthContext, id: string, input: Omit<DepartmentInput, "code" | "centreId">, meta: RequestMeta) {
    return this.db.transaction(async (tx) => {
      const { centre: _centre, ...before } = await this.loadManaged(tx, auth, id);
      void _centre;
      await this.assertValidParent(tx, auth, before.centreId, input.parentId, id);
      const after = await this.db.department.update({ where: { id }, data: input, tx });
      await this.audit.record({ action: "department.update", entityType: "Department", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    return this.db.transaction(async (tx) => {
      const before = await this.loadManaged(tx, auth, id);
      if (isActive && !before.centre.isActive) throw AppError.conflict("CENTRE_INACTIVE", "Reactivate the centre first");
      if (!isActive) {
        const children = await this.db.department.count({ where: { parentId: id, isActive: true, deletedAt: null }, tx });
        if (children > 0) throw AppError.conflict("DEPARTMENT_IN_USE", `Deactivate its ${children} sub-department(s) first`, { children });
        const employments = await this.db.employment.count({ where: { departmentId: id, effectiveTo: null }, tx });
        if (employments > 0) throw AppError.conflict("DEPARTMENT_IN_USE", `${employments} employee(s) are in this department`, { employments });
      }
      const after = await this.db.department.update({ where: { id }, data: { isActive }, tx });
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
    await this.centreForCreate(auth, targetCentreId);
    const source = await this.db.centre.findFirst({
      where: { $and: [{ id: input.sourceCentreId, organizationId: auth.organizationId, deletedAt: null }, centreVisibility(this.access, auth, "department:read")] },
    });
    if (!source) throw AppError.notFound("Source centre");

    return this.db.transaction(async (tx) => {
      const sourceDepts = await this.db.department.findMany({ where: { centreId: source.id, deletedAt: null, isActive: true }, orderBy: { createdAt: "asc" }, tx });
      const existing = await this.db.department.findMany({ where: { centreId: targetCentreId }, tx });
      const targetByCode = new Map(existing.map((d) => [d.code, d.id]));
      const sourceCodeById = new Map(sourceDepts.map((d) => [d.id, d.code]));

      let departmentsCreated = 0;
      let designationsCreated = 0;
      const createdIds: string[] = [];
      for (const d of sourceDepts) {
        if (targetByCode.has(d.code)) continue;
        const row = await this.db.department.create({ data: { organizationId: auth.organizationId, centreId: targetCentreId, code: d.code, name: d.name }, tx });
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
        if (parentTarget) await this.db.department.update({ where: { id: targetId }, data: { parentId: parentTarget }, tx });
      }
      if (input.includeDesignations) {
        for (const d of sourceDepts) {
          const targetId = targetByCode.get(d.code)!;
          const have = new Set((await this.db.designation.findMany({ where: { departmentId: targetId }, tx })).map((x) => x.code));
          const posts = await this.db.designation.findMany({ where: { departmentId: d.id, deletedAt: null, isActive: true }, tx });
          for (const p of posts) {
            if (have.has(p.code)) continue;
            await this.db.designation.create({
              data: { organizationId: auth.organizationId, departmentId: targetId, centreId: targetCentreId, code: p.code, name: p.name, level: p.level },
              tx,
            });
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
