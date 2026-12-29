import { Inject, Injectable } from "@nestjs/common";
import type { CompanyPolicyRow, PolicyAcknowledgementRow } from "@peopleos/database";
import type { CompanyPolicyDto, MyPolicyDto, PolicyAcceptanceStatusDto } from "@peopleos/shared-types";
import type { PolicyInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import type { AuthContext, RequestMeta } from "../common/auth-context";
import { DB, type Db } from "../infra/infra.module";

/** Active enough to still be counted when checking who has accepted a policy. */
const ACCOUNTABLE = ["ACTIVE", "ON_NOTICE"];
const fullName = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;

const toDto = (p: CompanyPolicyRow): CompanyPolicyDto => ({
  id: p.id,
  title: p.title,
  category: p.category,
  version: p.version,
  effectiveDate: p.effectiveDate,
  mandatory: p.mandatory,
  published: p.published,
  summary: p.summary,
  content: p.content,
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
});

/**
 * Company policies (HR & Code of Conduct, Leave, Attendance and the rest): HR writes and
 * publishes them, and every employee reads and accepts the mandatory ones. A new version
 * needs a fresh acceptance from everyone; an old acceptance against an earlier version does
 * not count.
 */
@Injectable()
export class PoliciesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  private canManage(auth: AuthContext): boolean {
    return this.access.allowed(auth, "policy:manage", {});
  }

  private async myDto(p: CompanyPolicyRow, auth: AuthContext, acks?: Map<string, PolicyAcknowledgementRow>): Promise<MyPolicyDto> {
    let ack: PolicyAcknowledgementRow | null = null;
    if (auth.employeeId) {
      if (acks) ack = acks.get(`${p.id}|${p.version ?? ""}`) ?? null;
      else ack = (await this.db.policyAcknowledgement.findFirst({ where: { policyId: p.id, employeeId: auth.employeeId, policyVersion: p.version } })) ?? null;
    }
    return { ...toDto(p), accepted: !!ack, acceptedOn: ack?.acknowledgedAt.toISOString() ?? null };
  }

  /** Published policies for everyone; HR managing policies also sees drafts. Mandatory ones first. */
  async list(auth: AuthContext): Promise<{ items: MyPolicyDto[] }> {
    const manage = this.canManage(auth);
    const where = manage ? { organizationId: auth.organizationId } : { organizationId: auth.organizationId, published: true };
    const policies = await this.db.companyPolicy.findMany({ where, orderBy: [{ mandatory: "desc" }, { title: "asc" }] });
    const acks = auth.employeeId && policies.length ? await this.db.policyAcknowledgement.findMany({ where: { employeeId: auth.employeeId, policyId: { $in: policies.map((p) => p.id) } } }) : [];
    const byKey = new Map(acks.map((a) => [`${a.policyId}|${a.policyVersion ?? ""}`, a]));
    return { items: await Promise.all(policies.map((p) => this.myDto(p, auth, byKey))) };
  }

  async get(auth: AuthContext, id: string): Promise<MyPolicyDto> {
    const p = await this.db.companyPolicy.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!p || (!p.published && !this.canManage(auth))) throw AppError.notFound("Policy");
    return this.myDto(p, auth);
  }

  /** Records that the caller has read and agreed to a published policy's current version. Safe to call again. */
  async accept(auth: AuthContext, id: string, meta: RequestMeta): Promise<MyPolicyDto> {
    if (!auth.employeeId) throw AppError.conflict("NO_EMPLOYEE_PROFILE", "Your login is not linked to an employee record.");
    const p = await this.db.companyPolicy.findFirst({ where: { id, organizationId: auth.organizationId, published: true } });
    if (!p) throw AppError.notFound("Policy");
    const existing = await this.db.policyAcknowledgement.findFirst({ where: { policyId: id, employeeId: auth.employeeId, policyVersion: p.version } });
    if (!existing) {
      await this.db.policyAcknowledgement.create({ data: { organizationId: auth.organizationId, policyId: id, policyVersion: p.version, employeeId: auth.employeeId, acknowledgedAt: new Date() } });
      await this.audit.record({ action: "policy.accept", entityType: "CompanyPolicy", entityId: id, actor: auth, changes: { version: p.version }, meta });
    }
    return this.myDto(p, auth);
  }

  /** For HR: who has not yet accepted a policy's current version. */
  async status(auth: AuthContext, id: string): Promise<PolicyAcceptanceStatusDto> {
    this.access.assertOrganizationWide(auth, "policy:manage");
    const p = await this.db.companyPolicy.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!p) throw AppError.notFound("Policy");
    const employees = await this.db.employee.findMany({ where: { organizationId: auth.organizationId, status: { $in: ACCOUNTABLE }, deletedAt: null } });
    const acks = employees.length ? await this.db.policyAcknowledgement.findMany({ where: { policyId: id, policyVersion: p.version, employeeId: { $in: employees.map((e) => e.id) } } }) : [];
    const acceptedIds = new Set(acks.map((a) => a.employeeId));
    const pending = employees.filter((e) => !acceptedIds.has(e.id));
    return { policy: { id: p.id, title: p.title, version: p.version }, accepted: employees.length - pending.length, total: employees.length, pending: pending.map((e) => ({ id: e.id, employeeCode: e.employeeCode, name: fullName(e) })) };
  }

  async create(auth: AuthContext, input: PolicyInput, meta: RequestMeta): Promise<MyPolicyDto> {
    this.access.assertOrganizationWide(auth, "policy:manage");
    return this.db.transaction(async (tx) => {
      const row = await this.db.companyPolicy.create({ data: { ...input, organizationId: auth.organizationId, createdById: auth.userId }, tx });
      await this.audit.record({ action: "policy.create", entityType: "CompanyPolicy", entityId: row.id, actor: auth, changes: { title: input.title, version: input.version, published: input.published }, meta }, tx);
      return this.myDto(row, auth);
    });
  }

  async update(auth: AuthContext, id: string, input: PolicyInput, meta: RequestMeta): Promise<MyPolicyDto> {
    this.access.assertOrganizationWide(auth, "policy:manage");
    return this.db.transaction(async (tx) => {
      const before = await this.db.companyPolicy.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Policy");
      const after = await this.db.companyPolicy.update({ where: { id }, data: input, tx });
      await this.audit.record(
        {
          action: "policy.update",
          entityType: "CompanyPolicy",
          entityId: id,
          actor: auth,
          changes: diff(
            { title: before.title, version: before.version, mandatory: before.mandatory, published: before.published },
            { title: after.title, version: after.version, mandatory: after.mandatory, published: after.published },
          ),
          meta,
        },
        tx,
      );
      return this.myDto(after, auth);
    });
  }

  async remove(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    this.access.assertOrganizationWide(auth, "policy:manage");
    await this.db.transaction(async (tx) => {
      const before = await this.db.companyPolicy.findFirst({ where: { id, organizationId: auth.organizationId }, tx });
      if (!before) throw AppError.notFound("Policy");
      await this.db.policyAcknowledgement.deleteMany({ where: { policyId: id }, tx });
      await this.db.companyPolicy.delete({ where: { id }, tx });
      await this.audit.record({ action: "policy.delete", entityType: "CompanyPolicy", entityId: id, actor: auth, changes: { title: before.title }, meta }, tx);
    });
  }
}
