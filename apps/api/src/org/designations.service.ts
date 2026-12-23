import { Inject, Injectable } from "@nestjs/common";
import { attach, contains } from "@peopleos/database";
import type { DesignationInput, ListQuery } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db, type Tx } from "../infra/infra.module";
import { page } from "./list";
import { centreIdFilter, visibleCentreIds } from "./scope";

const byText = (a: string | undefined, b: string | undefined) => (a ?? "").localeCompare(b ?? "", undefined, { sensitivity: "base" });

@Injectable()
export class DesignationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** Adds `department` (id, name, code) with its `centre` (id, name, code) to each post. */
  private async decorate<T extends { departmentId: string }>(items: T[]) {
    const withDept = await attach(items, "departmentId", this.db.department, "department", ["id", "name", "code", "centreId"]);
    const centres = await attach(
      withDept.map((i) => ({ ...i, _centreId: (i.department as { centreId?: string } | null)?.centreId ?? "" })),
      "_centreId",
      this.db.centre,
      "_centre",
      ["id", "name", "code"],
    );
    return centres.map(({ _centreId, _centre, ...rest }) => {
      void _centreId;
      const d = rest.department as { id: string; name: string; code: string } | null;
      return { ...rest, department: d ? { id: d.id, name: d.name, code: d.code, centre: _centre } : null };
    });
  }

  async list(auth: AuthContext, q: ListQuery & { centreId?: string; departmentId?: string }) {
    const visible = await visibleCentreIds(this.db, this.access, auth, "designation:read");
    const where = {
      $and: [
        { organizationId: auth.organizationId, deletedAt: null },
        centreIdFilter(visible),
        ...(q.departmentId ? [{ departmentId: q.departmentId }] : []),
        ...(q.centreId ? [{ centreId: q.centreId }] : []),
        ...(q.isActive !== undefined ? [{ isActive: q.isActive }] : []),
        ...(q.search ? [{ $or: [{ name: contains(q.search) }, { code: contains(q.search) }] }] : []),
      ],
    };
    // Sorted by centre, department, level, then name. The centre and department names need joins,
    // and the set is small, so it is sorted in memory and then paged.
    const rows = await this.decorate(await this.db.designation.findMany({ where }));
    rows.sort(
      (a, b) =>
        byText(a.department?.centre?.name, b.department?.centre?.name) ||
        byText(a.department?.name, b.department?.name) ||
        a.level - b.level ||
        byText(a.name, b.name),
    );
    const start = (q.page - 1) * q.pageSize;
    return page(rows.slice(start, start + q.pageSize), rows.length, q);
  }

  async get(auth: AuthContext, id: string) {
    const visible = await visibleCentreIds(this.db, this.access, auth, "designation:read");
    const row = await this.db.designation.findFirst({ where: { $and: [{ id, organizationId: auth.organizationId, deletedAt: null }, centreIdFilter(visible)] } });
    if (!row) throw AppError.notFound("Designation");
    return (await this.decorate([row]))[0]!;
  }

  /** Posts are managed with the scope of the centre that owns their department. */
  private async loadManaged(tx: Tx, auth: AuthContext, id: string) {
    const row = await this.db.designation.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!row) throw AppError.notFound("Designation");
    const department = await this.db.department.findByIdOrThrow(row.departmentId, tx);
    const centre = await this.db.centre.findByIdOrThrow(department.centreId, tx);
    this.access.assertVisible(auth, "designation:manage", { centreId: department.centreId, legalEntityId: centre.legalEntityId }, "Designation");
    return { ...row, department };
  }

  async create(auth: AuthContext, input: DesignationInput, meta: RequestMeta) {
    const dept = await this.db.department.findFirst({ where: { id: input.departmentId, organizationId: auth.organizationId, deletedAt: null } });
    if (!dept) throw AppError.badRequest("DEPARTMENT_NOT_FOUND", "Department does not exist");
    const centre = await this.db.centre.findByIdOrThrow(dept.centreId);
    this.access.assert(auth, "designation:manage", { centreId: dept.centreId, legalEntityId: centre.legalEntityId });
    if (!dept.isActive) throw AppError.conflict("DEPARTMENT_INACTIVE", "Department is inactive");
    return this.db.transaction(async (tx) => {
      const row = await this.db.designation.create({ data: { ...input, centreId: dept.centreId, organizationId: auth.organizationId }, tx });
      await this.audit.record({ action: "designation.create", entityType: "Designation", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  /** A post cannot move to another department: employment history refers to the pair. */
  async update(auth: AuthContext, id: string, input: Omit<DesignationInput, "code" | "departmentId">, meta: RequestMeta) {
    return this.db.transaction(async (tx) => {
      const { department: _department, ...before } = await this.loadManaged(tx, auth, id);
      void _department;
      const after = await this.db.designation.update({ where: { id }, data: input, tx });
      await this.audit.record({ action: "designation.update", entityType: "Designation", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    return this.db.transaction(async (tx) => {
      const before = await this.loadManaged(tx, auth, id);
      if (isActive && !before.department.isActive) throw AppError.conflict("DEPARTMENT_INACTIVE", "Reactivate the department first");
      if (!isActive) {
        const employments = await this.db.employment.count({ where: { designationId: id, effectiveTo: null }, tx });
        if (employments > 0) throw AppError.conflict("DESIGNATION_IN_USE", `${employments} employee(s) hold this designation`, { employments });
      }
      const after = await this.db.designation.update({ where: { id }, data: { isActive }, tx });
      await this.audit.record(
        { action: isActive ? "designation.activate" : "designation.deactivate", entityType: "Designation", entityId: id, actor: auth, changes: diff({ isActive: before.isActive }, { isActive }), meta },
        tx,
      );
      return after;
    });
  }
}
