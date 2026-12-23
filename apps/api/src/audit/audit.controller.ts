import { Controller, Get, Inject, Query } from "@nestjs/common";
import { z } from "zod";
import { paginationSchema } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import type { AuthContext } from "../common/auth-context";
import { CurrentAuth, RequirePermission } from "../common/decorators";
import { parse } from "../common/zod";
import { PRISMA, type Db } from "../infra/infra.module";

const auditQuery = paginationSchema.extend({
  action: z.string().trim().max(100).optional(),
  entityType: z.string().trim().max(100).optional(),
  entityId: z.string().trim().max(100).optional(),
  actorUserId: z.uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

@Controller({ path: "audit-logs", version: "1" })
export class AuditController {
  constructor(
    @Inject(PRISMA) private readonly prisma: Db,
    private readonly access: AccessService,
  ) {}

  @Get()
  @RequirePermission("audit:read")
  async list(@CurrentAuth() auth: AuthContext, @Query() raw: unknown) {
    // The audit log spans the whole organization, so it needs an organization-wide grant.
    this.access.assertOrganizationWide(auth, "audit:read");
    const q = parse(auditQuery, raw);
    const where = {
      organizationId: auth.organizationId,
      ...(q.action ? { action: q.action } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.actorUserId ? { actorUserId: q.actorUserId } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
      ...(q.search
        ? { OR: [{ actorEmail: { contains: q.search, mode: "insensitive" as const } }, { action: { contains: q.search, mode: "insensitive" as const } }] }
        : {}),
    };
    const [total, items] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total };
  }
}
