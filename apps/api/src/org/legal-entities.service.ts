import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@peopleos/database";
import type { LegalEntityInput, ListQuery } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { PRISMA, type Db } from "../infra/infra.module";
import { page, skipTake } from "./list";

@Injectable()
export class LegalEntitiesService {
  constructor(
    @Inject(PRISMA) private readonly prisma: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Visible legal entities: all for organization scope, the granted entities for LEGAL_ENTITY
   * scope, and the entities hosting the caller's centres for CENTRE scope.
   */
  private visibility(auth: AuthContext): Prisma.LegalEntityWhereInput {
    const s = this.access.scope(auth, "legal_entity:read");
    if (s.organization) return {};
    return {
      OR: [
        ...(s.legalEntityIds.length ? [{ id: { in: s.legalEntityIds } }] : []),
        ...(s.centreIds.length ? [{ centres: { some: { id: { in: s.centreIds } } } }] : []),
      ],
    };
  }

  async list(auth: AuthContext, q: ListQuery) {
    const where: Prisma.LegalEntityWhereInput = {
      AND: [
        { organizationId: auth.organizationId, deletedAt: null },
        this.visibility(auth),
        ...(q.isActive !== undefined ? [{ isActive: q.isActive }] : []),
        ...(q.search
          ? [{ OR: [{ name: { contains: q.search, mode: "insensitive" as const } }, { code: { contains: q.search, mode: "insensitive" as const } }, { legalName: { contains: q.search, mode: "insensitive" as const } }] }]
          : []),
      ],
    };
    const [total, items] = await Promise.all([
      this.prisma.legalEntity.count({ where }),
      this.prisma.legalEntity.findMany({ where, orderBy: { name: "asc" }, ...skipTake(q), include: { _count: { select: { centres: true } } } }),
    ]);
    return page(items, total, q);
  }

  async get(auth: AuthContext, id: string) {
    const row = await this.prisma.legalEntity.findFirst({
      where: { AND: [{ id, organizationId: auth.organizationId, deletedAt: null }, this.visibility(auth)] },
      include: { _count: { select: { centres: true } } },
    });
    if (!row) throw AppError.notFound("Legal entity");
    return row;
  }

  async create(auth: AuthContext, input: LegalEntityInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "legal_entity:manage");
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.legalEntity.create({ data: { ...input, organizationId: auth.organizationId } });
      await this.audit.record({ action: "legal_entity.create", entityType: "LegalEntity", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  async update(auth: AuthContext, id: string, input: Omit<LegalEntityInput, "code">, meta: RequestMeta) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.legalEntity.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
      if (!before) throw AppError.notFound("Legal entity");
      this.access.assertVisible(auth, "legal_entity:manage", { legalEntityId: before.id }, "Legal entity");
      const after = await tx.legalEntity.update({ where: { id }, data: input });
      await this.audit.record({ action: "legal_entity.update", entityType: "LegalEntity", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.legalEntity.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
      if (!before) throw AppError.notFound("Legal entity");
      this.access.assertVisible(auth, "legal_entity:manage", { legalEntityId: before.id }, "Legal entity");
      if (!isActive) {
        const activeCentres = await tx.centre.count({ where: { legalEntityId: id, isActive: true, deletedAt: null } });
        if (activeCentres > 0) {
          throw AppError.conflict("LEGAL_ENTITY_IN_USE", `Deactivate its ${activeCentres} active centre(s) first`, { activeCentres });
        }
        const employments = await tx.employment.count({ where: { legalEntityId: id, effectiveTo: null } });
        if (employments > 0) throw AppError.conflict("LEGAL_ENTITY_IN_USE", `${employments} employee(s) are employed under this entity`, { employments });
      }
      const after = await tx.legalEntity.update({ where: { id }, data: { isActive } });
      await this.audit.record(
        { action: isActive ? "legal_entity.activate" : "legal_entity.deactivate", entityType: "LegalEntity", entityId: id, actor: auth, changes: diff(before, after), meta },
        tx,
      );
      return after;
    });
  }
}
