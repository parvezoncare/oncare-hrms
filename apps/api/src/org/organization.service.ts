import { Inject, Injectable } from "@nestjs/common";
import type { OrganizationUpdateInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { PRISMA, type Db } from "../infra/infra.module";
import { ensureCompanyEntity } from "./company";

const COMPANY_FIELDS = ["pan", "tan", "gstin", "cin", "addressLine1", "addressLine2", "city", "state", "postalCode"] as const;

@Injectable()
export class OrganizationService {
  constructor(
    @Inject(PRISMA) private readonly prisma: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** The company profile: organization settings plus the company's statutory identity. */
  async get(auth: AuthContext) {
    const org = await this.prisma.organization.findUnique({ where: { id: auth.organizationId } });
    if (!org) throw AppError.notFound("Organization");
    const entity = await this.prisma.legalEntity.findFirst({
      where: { organizationId: org.id, deletedAt: null, isActive: true },
      orderBy: { createdAt: "asc" },
    });
    return { ...org, ...Object.fromEntries(COMPANY_FIELDS.map((k) => [k, entity?.[k] ?? null])) };
  }

  /** Dashboard "setup progress" numbers. Real counts, scoped to the caller's organization. */
  async setupSummary(auth: AuthContext) {
    const organizationId = auth.organizationId;
    const [legalEntities, centres, departments, designations, users, employees] = await Promise.all([
      this.prisma.legalEntity.count({ where: { organizationId, isActive: true, deletedAt: null } }),
      this.prisma.centre.count({ where: { organizationId, isActive: true, deletedAt: null } }),
      this.prisma.department.count({ where: { organizationId, isActive: true, deletedAt: null } }),
      this.prisma.designation.count({ where: { organizationId, isActive: true, deletedAt: null } }),
      this.prisma.user.count({ where: { organizationId, deletedAt: null } }),
      this.prisma.employee.count({ where: { organizationId, deletedAt: null } }),
    ]);
    return { legalEntities, centres, departments, designations, users, employees };
  }

  async update(auth: AuthContext, input: OrganizationUpdateInput, meta: RequestMeta) {
    this.access.assertOrganizationWide(auth, "organization:manage");
    const { pan, tan, gstin, cin, addressLine1, addressLine2, city, state, postalCode, ...orgFields } = input;
    const company = { pan, tan, gstin, cin, addressLine1, addressLine2, city, state, postalCode };

    return this.prisma.$transaction(async (tx) => {
      const beforeOrg = await tx.organization.findUnique({ where: { id: auth.organizationId } });
      if (!beforeOrg) throw AppError.notFound("Organization");
      const entity = await ensureCompanyEntity(tx, beforeOrg.id);

      const afterOrg = await tx.organization.update({ where: { id: beforeOrg.id }, data: orgFields });
      const afterEntity = await tx.legalEntity.update({
        where: { id: entity.id },
        data: { ...company, name: afterOrg.name, legalName: afterOrg.legalName ?? afterOrg.name },
      });
      const before = { ...beforeOrg, ...Object.fromEntries(COMPANY_FIELDS.map((k) => [k, entity[k]])) };
      const after = { ...afterOrg, ...Object.fromEntries(COMPANY_FIELDS.map((k) => [k, afterEntity[k]])) };
      await this.audit.record(
        { action: "organization.update", entityType: "Organization", entityId: afterOrg.id, actor: auth, changes: diff(before, after), meta },
        tx,
      );
      return after;
    });
  }
}
