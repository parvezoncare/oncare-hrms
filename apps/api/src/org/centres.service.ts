import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@peopleos/database";
import type { CentreInput, ListQuery } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { PRISMA, type Db } from "../infra/infra.module";
import { page, skipTake } from "./list";
import { ensureCompanyEntity } from "./company";
import { centreVisibility } from "./scope";

@Injectable()
export class CentresService {
  constructor(
    @Inject(PRISMA) private readonly prisma: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** Database-level scope filter: a restricted caller never even loads other centres. */
  private visibility(auth: AuthContext): Prisma.CentreWhereInput {
    return centreVisibility(this.access, auth, "centre:read");
  }

  async list(auth: AuthContext, q: ListQuery & { legalEntityId?: string }) {
    const where: Prisma.CentreWhereInput = {
      AND: [
        { organizationId: auth.organizationId, deletedAt: null },
        this.visibility(auth),
        ...(q.isActive !== undefined ? [{ isActive: q.isActive }] : []),
        ...(q.legalEntityId ? [{ legalEntityId: q.legalEntityId }] : []),
        ...(q.search
          ? [{ OR: [{ name: { contains: q.search, mode: "insensitive" as const } }, { code: { contains: q.search, mode: "insensitive" as const } }, { city: { contains: q.search, mode: "insensitive" as const } }] }]
          : []),
      ],
    };
    const [total, items] = await Promise.all([
      this.prisma.centre.count({ where }),
      this.prisma.centre.findMany({ where, orderBy: { name: "asc" }, ...skipTake(q), include: { legalEntity: { select: { id: true, name: true, code: true } } } }),
    ]);
    return page(items, total, q);
  }

  async get(auth: AuthContext, id: string) {
    const row = await this.prisma.centre.findFirst({
      where: { AND: [{ id, organizationId: auth.organizationId, deletedAt: null }, this.visibility(auth)] },
      include: { legalEntity: { select: { id: true, name: true, code: true } } },
    });
    if (!row) throw AppError.notFound("Centre");
    return row;
  }

  async create(auth: AuthContext, input: CentreInput, meta: RequestMeta) {
    // Oncare is one company: unless a legal entity is given explicitly, use the company's entity.
    const legalEntityId = input.legalEntityId ?? (await ensureCompanyEntity(this.prisma, auth.organizationId)).id;
    // Creating a centre is allowed for organization scope or for the owning legal entity's scope.
    this.access.assert(auth, "centre:manage", { legalEntityId });
    return this.prisma.$transaction(async (tx) => {
      const le = await tx.legalEntity.findFirst({ where: { id: legalEntityId, organizationId: auth.organizationId, deletedAt: null } });
      if (!le) throw AppError.badRequest("LEGAL_ENTITY_NOT_FOUND", "Legal entity does not exist");
      if (!le.isActive) throw AppError.conflict("LEGAL_ENTITY_INACTIVE", "Legal entity is inactive");
      const row = await tx.centre.create({ data: { ...input, legalEntityId, organizationId: auth.organizationId } });
      await this.audit.record({ action: "centre.create", entityType: "Centre", entityId: row.id, actor: auth, changes: diff(null, row), meta }, tx);
      return row;
    });
  }

  /** The legal entity of a centre is fixed after creation: moving it would rewrite payroll history. */
  async update(auth: AuthContext, id: string, input: Omit<CentreInput, "code" | "legalEntityId">, meta: RequestMeta) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.centre.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
      if (!before) throw AppError.notFound("Centre");
      this.access.assertVisible(auth, "centre:manage", { legalEntityId: before.legalEntityId, centreId: before.id }, "Centre");
      const after = await tx.centre.update({ where: { id }, data: input });
      await this.audit.record({ action: "centre.update", entityType: "Centre", entityId: id, actor: auth, changes: diff(before, after), meta }, tx);
      return after;
    });
  }

  async setActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.centre.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, include: { legalEntity: true } });
      if (!before) throw AppError.notFound("Centre");
      this.access.assertVisible(auth, "centre:manage", { legalEntityId: before.legalEntityId, centreId: before.id }, "Centre");
      if (isActive && !before.legalEntity.isActive) throw AppError.conflict("LEGAL_ENTITY_INACTIVE", "Reactivate the legal entity first");
      if (!isActive) {
        const employments = await tx.employment.count({ where: { centreId: id, effectiveTo: null } });
        if (employments > 0) throw AppError.conflict("CENTRE_IN_USE", `${employments} employee(s) currently work at this centre. Transfer them first.`, { employments });
      }
      const after = await tx.centre.update({ where: { id }, data: { isActive } });
      await this.audit.record(
        { action: isActive ? "centre.activate" : "centre.deactivate", entityType: "Centre", entityId: id, actor: auth, changes: diff({ isActive: before.isActive }, { isActive }), meta },
        tx,
      );
      return after;
    });
  }
}
