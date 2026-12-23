import { Inject, Injectable } from "@nestjs/common";
import { attach, contains } from "@peopleos/database";
import type { CentreInput, ListQuery } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";
import { page, skipTake } from "./list";
import { ensureCompanyEntity } from "./company";
import { centreVisibility } from "./scope";

@Injectable()
export class CentresService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** Database-level scope filter: a restricted caller never even loads other centres. */
  private visibility(auth: AuthContext) {
    return centreVisibility(this.access, auth, "centre:read");
  }

  /** Rules that span several fields of the attendance settings. */
  private assertPolicy(i: Pick<CentreInput, "latitude" | "longitude" | "halfDayMinutes" | "fullDayMinutes" | "workStart" | "workEnd">) {
    if ((i.latitude === null) !== (i.longitude === null)) throw AppError.badRequest("GEOFENCE_INCOMPLETE", "Enter both latitude and longitude, or leave both blank.");
    if (i.halfDayMinutes > i.fullDayMinutes) throw AppError.badRequest("HALF_DAY_TOO_LONG", "A half day cannot need more minutes than a full day.");
    if (i.workEnd <= i.workStart) throw AppError.badRequest("WORK_HOURS_INVALID", "Work end must be after work start.");
  }

  private withEntity<T extends { legalEntityId: string }>(items: T[]) {
    return attach(items, "legalEntityId", this.db.legalEntity, "legalEntity", ["id", "name", "code"]);
  }

  async list(auth: AuthContext, q: ListQuery & { legalEntityId?: string }) {
    const where = {
      $and: [
        { organizationId: auth.organizationId, deletedAt: null },
        this.visibility(auth),
        ...(q.isActive !== undefined ? [{ isActive: q.isActive }] : []),
        ...(q.legalEntityId ? [{ legalEntityId: q.legalEntityId }] : []),
        ...(q.search ? [{ $or: [{ name: contains(q.search) }, { code: contains(q.search) }, { city: contains(q.search) }] }] : []),
      ],
    };
    const [total, items] = await Promise.all([
      this.db.centre.count({ where }),
      this.db.centre.findMany({ where, orderBy: { name: "asc" }, ...skipTake(q) }),
    ]);
    return page(await this.withEntity(items), total, q);
  }

  async get(auth: AuthContext, id: string) {
    const row = await this.db.centre.findFirst({ where: { $and: [{ id, organizationId: auth.organizationId, deletedAt: null }, this.visibility(auth)] } });
    if (!row) throw AppError.notFound("Centre");
    return (await this.withEntity([row]))[0]!;
  }

  async create(auth: AuthContext, input: CentreInput, meta: RequestMeta) {
    this.assertPolicy(input);
    // Oncare is one company: unless a legal entity is given explicitly, use the company's entity.
    const legalEntityId = input.legalEntityId ?? (await ensureCompanyEntity(this.db, auth.organizationId)).id;
    // Creating a centre is allowed for organization scope or for the owning legal entity's scope.
    this.access.assert(auth, "centre:manage", { legalEntityId });
    return this.db.transaction(async (tx) => {
      const le = await this.db.legalEntity.findFirst({ where: { id: legalEntityId, organizationId: auth.organizationId, deletedAt: null }, tx });
      if (!le) throw AppError.badRequest("LEGAL_ENTITY_NOT_FOUND", "Legal entity does not exist");
      if (!le.isActive) throw AppError.conflict("LEGAL_ENTITY_INACTIVE", "Legal entity is inactive");
      const row = await this.db.centre.create({ data: { ...input, legalEntityId, organizationId: auth.organizationId }, tx });
      await this.audit.record({ action: "centre.create", entityType: "Centre", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  /** The legal entity of a centre is fixed after creation: moving it would rewrite payroll history. */
  async update(auth: AuthContext, id: string, input: Omit<CentreInput, "code" | "legalEntityId">, meta: RequestMeta) {
    this.assertPolicy(input);
    return this.db.transaction(async (tx) => {
      const before = await this.db.centre.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, tx });
      if (!before) throw AppError.notFound("Centre");
      this.access.assertVisible(auth, "centre:manage", { legalEntityId: before.legalEntityId, centreId: before.id }, "Centre");
      const after = await this.db.centre.update({ where: { id }, data: input, tx });
      await this.audit.record({ action: "centre.update", entityType: "Centre", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    return this.db.transaction(async (tx) => {
      const before = await this.db.centre.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, tx });
      if (!before) throw AppError.notFound("Centre");
      this.access.assertVisible(auth, "centre:manage", { legalEntityId: before.legalEntityId, centreId: before.id }, "Centre");
      if (isActive) {
        const entity = await this.db.legalEntity.findById(before.legalEntityId, tx);
        if (entity && !entity.isActive) throw AppError.conflict("LEGAL_ENTITY_INACTIVE", "Reactivate the legal entity first");
      } else {
        const employments = await this.db.employment.count({ where: { centreId: id, effectiveTo: null }, tx });
        if (employments > 0) throw AppError.conflict("CENTRE_IN_USE", `${employments} employee(s) currently work at this centre. Transfer them first.`, { employments });
      }
      const after = await this.db.centre.update({ where: { id }, data: { isActive }, tx });
      await this.audit.record(
        { action: isActive ? "centre.activate" : "centre.deactivate", entityType: "Centre", entityId: id, actor: auth, changes: diff({ isActive: before.isActive }, { isActive }), meta },
        tx,
      );
      return after;
    });
  }
}
