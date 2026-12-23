import type { Db, Tx } from "../infra/infra.module";

/**
 * Oncare is a single company. Internally the company's statutory identity (PAN, TAN, GSTIN,
 * registered address) lives on one legal-entity row so payroll and statutory filings keep a
 * proper home, and so a second registered entity can be added later without a schema change.
 * Users never see or choose a legal entity: this returns the company's one entity, creating it
 * on first use.
 */
export async function ensureCompanyEntity(db: Db, organizationId: string, tx?: Tx) {
  const existing = await db.legalEntity.findFirst({
    where: { organizationId, deletedAt: null, isActive: true },
    orderBy: { createdAt: "asc" },
    tx,
  });
  if (existing) return existing;
  const org = await db.organization.findByIdOrThrow(organizationId, tx);
  return db.legalEntity.create({
    data: { organizationId, code: "MAIN", name: org.name, legalName: org.legalName ?? org.name },
    tx,
  });
}
