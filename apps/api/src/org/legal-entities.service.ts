import { Inject, Injectable } from "@nestjs/common";
import { contains } from "@peopleos/database";
import type { LegalEntityInput, ListQuery } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";
import { page, skipTake } from "./list";

@Injectable()
export class LegalEntitiesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Visible legal entities: all for organization scope, the granted entities for LEGAL_ENTITY
   * scope, and the entities hosting the caller's centres for CENTRE scope.
   */
  private async visibility(auth: AuthContext): Promise<Record<string, unknown>> {
    const s = this.access.scope(auth, "legal_entity:read");
    if (s.organization) return {};
    const hosting = s.centreIds.length ? await this.db.centre.distinct("legalEntityId", { id: { $in: s.centreIds } }) : [];
    const ids = [...new Set([...s.legalEntityIds, ...hosting])];
    return { id: { $in: ids } };
  }

  private async withCounts<T extends { id: string }>(items: T[]) {
    const counts = new Map<string, number>();
    for (const id of items.map((i) => i.id)) counts.set(id, await this.db.centre.count({ where: { legalEntityId: id } }));
    return items.map((i) => ({ ...i, _count: { centres: counts.get(i.id) ?? 0 } }));
  }

  async list(auth: AuthContext, q: ListQuery) {
    const where = {
      $and: [
        { organizationId: auth.organizationId, deletedAt: null },
        await this.visibility(auth),
        ...(q.isActive !== undefined ? [{ isActive: q.isActive }] : []),
        ...(q.search ? [{ $or: [{ name: contains(q.search) }, { code: contains(q.search) }, { legalName: contains(q.search) }] }] : []),
      ],
    };
    const [total, items] = await Promise.all([
      this.db.legalEntity.count({ where }),
      this.db.legalEntity.findMany({ where, orderBy: { name: "asc" }, ...skipTake(q) }),
    ]);
    return page(await this.withCounts(items), total, q);
  }

  async get(auth: AuthContext, id: string) {
    const row = await this.db.legalEntity.findFirst({ where: { $and: [{ id, organizationId: auth.organizationId, deletedAt: null }, await this.visibility(auth)] } });
    if (!row) throw AppError.notFound("Legal entity");
    return (await this.withCounts([row]))[0]!;
  }

  async create(auth: AuthContext, input: LegalEntityInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "legal_entity:manage");
    return this.db.transaction(async (tx) => {
      const row = await this.db.legalEntity.create({ data: { ...input, organizationId: auth.organizationId }, tx });
      await this.audit.record({ action: "legal_entity.create", entityType: "LegalEntity", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  async update(auth: AuthContext, id: string, input: Omit<LegalEntityInput, "code">, meta: RequestMeta) {
    return this.db.transaction(async (tx) => {
      const before = await this.db.legalEntity.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, tx });
      if (!before) throw AppError.notFound("Legal entity");
      this.access.assertVisible(auth, "legal_entity:manage", { legalEntityId: before.id }, "Legal entity");
      const after = await this.db.legalEntity.update({ where: { id }, data: input, tx });
      await this.audit.record({ action: "legal_entity.update", entityType: "LegalEntity", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    return this.db.transaction(async (tx) => {
      const before = await this.db.legalEntity.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, tx });
      if (!before) throw AppError.notFound("Legal entity");
      this.access.assertVisible(auth, "legal_entity:manage", { legalEntityId: before.id }, "Legal entity");
      if (!isActive) {
        const activeCentres = await this.db.centre.count({ where: { legalEntityId: id, isActive: true, deletedAt: null }, tx });
        if (activeCentres > 0) {
          throw AppError.conflict("LEGAL_ENTITY_IN_USE", `Deactivate its ${activeCentres} active centre(s) first`, { activeCentres });
        }
        const employments = await this.db.employment.count({ where: { legalEntityId: id, effectiveTo: null }, tx });
        if (employments > 0) throw AppError.conflict("LEGAL_ENTITY_IN_USE", `${employments} employee(s) are employed under this entity`, { employments });
      }
      const after = await this.db.legalEntity.update({ where: { id }, data: { isActive }, tx });
      await this.audit.record(
        { action: isActive ? "legal_entity.activate" : "legal_entity.deactivate", entityType: "LegalEntity", entityId: id, actor: auth, changes: diff(before, after), meta },
        tx,
      );
      return after;
    });
  }
}
