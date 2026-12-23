import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@peopleos/database";
import { can, hasPermission, type ResourceContext } from "@peopleos/business-rules";
import type { EmployeeCreateInput, EmployeeListQuery, EmployeeTransferInput, EmployeeUpdateInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import { toActor, type AuthContext, type RequestMeta } from "../common/auth-context";
import { FieldEncryption } from "../crypto/field-encryption";
import { PRISMA, type Db, type Tx } from "../infra/infra.module";
import { SessionService } from "../auth/session.service";
import { page, skipTake } from "../org/list";
import { UsersService } from "../users/users.service";
import { employmentInclude, toEmployeeDto, toEmploymentDto } from "./employee-dto";

const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
const dayBefore = (s: string) => new Date(toDate(s).getTime() - 86_400_000);
const MAX_HIERARCHY = 30;

/** What a list row needs: the person and where they currently work. */
const listInclude = {
  user: { select: { id: true, status: true } },
  employments: { where: { effectiveTo: null }, include: employmentInclude },
} satisfies Prisma.EmployeeInclude;

type SensitiveInput = Pick<EmployeeUpdateInput, "pan" | "aadhaar" | "uan" | "esiNumber" | "bankName" | "bankAccountHolder" | "bankAccountNumber" | "bankIfsc">;
const SENSITIVE_KEYS = ["pan", "aadhaar", "uan", "esiNumber", "bankName", "bankAccountHolder", "bankAccountNumber", "bankIfsc"] as const;

@Injectable()
export class EmployeesService {
  constructor(
    @Inject(PRISMA) private readonly prisma: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly crypto: FieldEncryption,
    private readonly users: UsersService,
    private readonly sessions: SessionService,
  ) {}

  // ----------------------------------------------------------------------- scope helpers

  /** Employees who report to `managerId`, directly or through others. UNION stops loops. */
  private async reportIds(db: Db | Tx, managerId: string): Promise<string[]> {
    const rows = await db.$queryRaw<{ id: string }[]>`
      WITH RECURSIVE tree AS (
        SELECT e."employeeId" AS id FROM "Employment" e WHERE e."reportingManagerId" = ${managerId}::uuid AND e."effectiveTo" IS NULL
        UNION
        SELECT e2."employeeId" FROM "Employment" e2 JOIN tree t ON e2."reportingManagerId" = t.id WHERE e2."effectiveTo" IS NULL
      ) SELECT id FROM tree`;
    return rows.map((r) => r.id);
  }

  /** Managers above `employeeId`, nearest first. Used for TEAM-scope checks and cycle detection. */
  private async managerChain(db: Db | Tx, employeeId: string): Promise<string[]> {
    const chain: string[] = [];
    let cursor: string | null = employeeId;
    for (let i = 0; i < MAX_HIERARCHY && cursor; i++) {
      const row: { reportingManagerId: string | null } | null = await db.employment.findFirst({ where: { employeeId: cursor, effectiveTo: null }, select: { reportingManagerId: true } });
      cursor = row?.reportingManagerId ?? null;
      if (cursor) {
        if (chain.includes(cursor)) break;
        chain.push(cursor);
      }
    }
    return chain;
  }

  private async contextFor(db: Db | Tx, employeeId: string): Promise<ResourceContext> {
    const current = await db.employment.findFirst({ where: { employeeId, effectiveTo: null }, select: { centreId: true, legalEntityId: true } });
    return {
      centreId: current?.centreId ?? null,
      legalEntityId: current?.legalEntityId ?? null,
      ownerEmployeeId: employeeId,
      managerChainIds: await this.managerChain(db, employeeId),
    };
  }

  /** Database filter for the employees a caller may see. */
  private async visibility(auth: AuthContext, permission: "employee:read"): Promise<Prisma.EmployeeWhereInput> {
    const s = this.access.scope(auth, permission);
    if (s.organization) return {};
    const clauses: Prisma.EmployeeWhereInput[] = [];
    if (s.legalEntityIds.length) clauses.push({ employments: { some: { effectiveTo: null, legalEntityId: { in: s.legalEntityIds } } } });
    if (s.centreIds.length) clauses.push({ employments: { some: { effectiveTo: null, centreId: { in: s.centreIds } } } });
    if (s.team && auth.employeeId) clauses.push({ id: { in: await this.reportIds(this.prisma, auth.employeeId) } });
    if (s.self && auth.employeeId) clauses.push({ id: auth.employeeId });
    return clauses.length ? { OR: clauses } : { id: { in: [] } };
  }

  private canReveal(auth: AuthContext, ctx: ResourceContext): boolean {
    return can(toActor(auth), auth.grants, "employee:read_sensitive", ctx);
  }

  // ----------------------------------------------------------------------------- queries

  async list(auth: AuthContext, q: EmployeeListQuery) {
    const and: Prisma.EmployeeWhereInput[] = [{ organizationId: auth.organizationId, deletedAt: null }, await this.visibility(auth, "employee:read")];
    if (q.status) and.push({ status: q.status });
    if (q.centreId || q.departmentId || q.employmentType) {
      and.push({ employments: { some: { effectiveTo: null, ...(q.centreId ? { centreId: q.centreId } : {}), ...(q.departmentId ? { departmentId: q.departmentId } : {}), ...(q.employmentType ? { employmentType: q.employmentType } : {}) } } });
    }
    if (q.search) {
      for (const term of q.search.split(/\s+/).filter(Boolean).slice(0, 4)) {
        const c = { contains: term, mode: "insensitive" as const };
        and.push({ OR: [{ firstName: c }, { lastName: c }, { employeeCode: c }, { workEmail: c }, { mobile: { contains: term } }] });
      }
    }
    const where: Prisma.EmployeeWhereInput = { AND: and };
    const [total, rows] = await Promise.all([
      this.prisma.employee.count({ where }),
      this.prisma.employee.findMany({ where, orderBy: [{ employeeCode: "asc" }, { id: "asc" }], ...skipTake(q), include: listInclude }),
    ]);
    const items = rows.map((r) => ({
      id: r.id,
      employeeCode: r.employeeCode,
      firstName: r.firstName,
      lastName: r.lastName,
      status: r.status,
      mobile: r.mobile,
      workEmail: r.workEmail,
      dateOfJoining: r.dateOfJoining.toISOString().slice(0, 10),
      hasLogin: !!r.user,
      employment: r.employments[0] ? toEmploymentDto(r.employments[0]) : null,
    }));
    return page(items, total, q);
  }

  /** Loads one employee the caller may read; out-of-scope ids answer 404. */
  private async loadVisible(auth: AuthContext, id: string, db: Db | Tx = this.prisma) {
    const row = await db.employee.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, include: listInclude });
    if (!row) throw AppError.notFound("Employee");
    const ctx = await this.contextFor(db, id);
    this.access.assertVisible(auth, "employee:read", ctx, "Employee");
    return { row, ctx };
  }

  async get(auth: AuthContext, id: string) {
    const { row, ctx } = await this.loadVisible(auth, id);
    const canEdit = this.access.allowed(auth, "employee:update", ctx);
    return {
      ...toEmployeeDto(row, this.crypto, this.canReveal(auth, ctx)),
      employment: row.employments[0] ? toEmploymentDto(row.employments[0]) : null,
      permissions: {
        update: canEdit,
        archive: this.access.allowed(auth, "employee:archive", ctx),
        transfer: canEdit,
        revealSensitive: this.canReveal(auth, ctx),
      },
    };
  }

  async history(auth: AuthContext, id: string) {
    await this.loadVisible(auth, id);
    const rows = await this.prisma.employment.findMany({ where: { employeeId: id }, orderBy: { effectiveFrom: "desc" }, include: employmentInclude });
    return { items: rows.map(toEmploymentDto) };
  }

  // ---------------------------------------------------------------------------- mutations

  /** Validates centre / department / post / manager as one consistent set of employment terms. */
  private async validateTerms(tx: Tx, auth: AuthContext, terms: { centreId: string; departmentId: string; designationId: string; reportingManagerId: string | null }, employeeId?: string) {
    const centre = await tx.centre.findFirst({ where: { id: terms.centreId, organizationId: auth.organizationId, deletedAt: null } });
    if (!centre) throw AppError.badRequest("CENTRE_NOT_FOUND", "Centre does not exist");
    if (!centre.isActive) throw AppError.conflict("CENTRE_INACTIVE", "Centre is inactive");
    const dept = await tx.department.findFirst({ where: { id: terms.departmentId, organizationId: auth.organizationId, deletedAt: null } });
    if (!dept || dept.centreId !== centre.id) throw AppError.badRequest("DEPARTMENT_NOT_IN_CENTRE", "That department does not belong to the chosen centre");
    if (!dept.isActive) throw AppError.conflict("DEPARTMENT_INACTIVE", "Department is inactive");
    const post = await tx.designation.findFirst({ where: { id: terms.designationId, organizationId: auth.organizationId, deletedAt: null } });
    if (!post || post.departmentId !== dept.id) throw AppError.badRequest("POST_NOT_IN_DEPARTMENT", "That post does not belong to the chosen department");
    if (!post.isActive) throw AppError.conflict("DESIGNATION_INACTIVE", "Post is inactive");

    if (terms.reportingManagerId) {
      if (terms.reportingManagerId === employeeId) throw AppError.badRequest("MANAGER_IS_SELF", "An employee cannot report to themself");
      const mgr = await tx.employee.findFirst({ where: { id: terms.reportingManagerId, organizationId: auth.organizationId, deletedAt: null } });
      if (!mgr) throw AppError.badRequest("MANAGER_NOT_FOUND", "Reporting manager does not exist");
      if (mgr.status === "ARCHIVED" || mgr.status === "EXITED") throw AppError.conflict("MANAGER_INACTIVE", "Reporting manager is no longer active");
      if (employeeId && (await this.managerChain(tx, mgr.id)).includes(employeeId)) {
        throw AppError.badRequest("MANAGER_CYCLE", "That manager already reports (directly or indirectly) to this employee");
      }
    }
    return centre;
  }

  private async assertUnique(tx: Tx, organizationId: string, employeeId: string | null, v: { workEmail?: string | null; pan?: string | null; aadhaar?: string | null }) {
    const other = employeeId ? { id: { not: employeeId } } : {};
    if (v.workEmail && (await tx.employee.findFirst({ where: { organizationId, workEmail: v.workEmail, ...other }, select: { id: true } }))) {
      throw AppError.conflict("EMAIL_IN_USE", "Another employee already has this work email");
    }
    if (v.pan && (await tx.employee.findFirst({ where: { organizationId, panHash: this.crypto.blindIndex(v.pan, "pan"), ...other }, select: { id: true } }))) {
      throw AppError.conflict("PAN_IN_USE", "Another employee already has this PAN");
    }
    if (v.aadhaar && (await tx.employee.findFirst({ where: { organizationId, aadhaarHash: this.crypto.blindIndex(v.aadhaar, "aadhaar"), ...other }, select: { id: true } }))) {
      throw AppError.conflict("AADHAAR_IN_USE", "Another employee already has this Aadhaar number");
    }
  }

  /** Encrypts identity and bank details for storage. Only provided values are returned. */
  private seal(id: string, v: SensitiveInput): Prisma.EmployeeUncheckedUpdateInput {
    const data: Prisma.EmployeeUncheckedUpdateInput = {};
    if (v.pan) Object.assign(data, { panEnc: this.crypto.encrypt(v.pan, `Employee.pan:${id}`), panLast4: v.pan.slice(-4), panHash: this.crypto.blindIndex(v.pan, "pan") });
    if (v.aadhaar) Object.assign(data, { aadhaarEnc: this.crypto.encrypt(v.aadhaar, `Employee.aadhaar:${id}`), aadhaarLast4: v.aadhaar.slice(-4), aadhaarHash: this.crypto.blindIndex(v.aadhaar, "aadhaar") });
    if (v.bankAccountNumber) Object.assign(data, { bankAccountEnc: this.crypto.encrypt(v.bankAccountNumber, `Employee.bankAccount:${id}`), bankAccountLast4: v.bankAccountNumber.slice(-4) });
    if (v.uan) data.uan = v.uan;
    if (v.esiNumber) data.esiNumber = v.esiNumber;
    if (v.bankName) data.bankName = v.bankName;
    if (v.bankAccountHolder) data.bankAccountHolder = v.bankAccountHolder;
    if (v.bankIfsc) data.bankIfsc = v.bankIfsc;
    return data;
  }

  private providedSensitive(v: SensitiveInput): string[] {
    return SENSITIVE_KEYS.filter((k) => !!v[k]);
  }

  private async nextCode(tx: Tx, organizationId: string): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      // The increment locks the organization row until commit, so concurrent hires get distinct numbers.
      const org = await tx.organization.update({
        where: { id: organizationId },
        data: { employeeCodeNext: { increment: 1 } },
        select: { employeeCodePrefix: true, employeeCodePadding: true, employeeCodeNext: true },
      });
      const code = `${org.employeeCodePrefix}${String(org.employeeCodeNext - 1).padStart(org.employeeCodePadding, "0")}`;
      if (!(await tx.employee.findFirst({ where: { organizationId, employeeCode: code }, select: { id: true } }))) return code;
    }
    throw AppError.conflict("CODE_GENERATION_FAILED", "Could not generate a free employee code");
  }

  async create(auth: AuthContext, input: EmployeeCreateInput, meta: RequestMeta) {
    const sensitiveProvided = this.providedSensitive(input);
    return this.prisma.$transaction(async (tx) => {
      const centre = await this.validateTerms(tx, auth, input);
      const ctx: ResourceContext = { centreId: centre.id, legalEntityId: centre.legalEntityId };
      this.access.assert(auth, "employee:create", ctx);
      if (sensitiveProvided.length) this.access.assert(auth, "employee:read_sensitive", ctx);
      await this.assertUnique(tx, auth.organizationId, null, input);

      const employeeCode = await this.nextCode(tx, auth.organizationId);
      const created = await tx.employee.create({
        data: {
          organizationId: auth.organizationId,
          employeeCode,
          firstName: input.firstName,
          lastName: input.lastName,
          gender: input.gender,
          dateOfBirth: toDate(input.dateOfBirth),
          maritalStatus: input.maritalStatus,
          bloodGroup: input.bloodGroup,
          mobile: input.mobile,
          alternateMobile: input.alternateMobile,
          workEmail: input.workEmail,
          personalEmail: input.personalEmail,
          currentAddress: input.currentAddress,
          permanentAddress: input.permanentAddress,
          emergencyContactName: input.emergencyContactName,
          emergencyContactRelation: input.emergencyContactRelation,
          emergencyContactPhone: input.emergencyContactPhone,
          dateOfJoining: toDate(input.dateOfJoining),
          probationEndDate: input.probationEndDate ? toDate(input.probationEndDate) : null,
          employments: {
            create: {
              legalEntityId: centre.legalEntityId,
              centreId: centre.id,
              departmentId: input.departmentId,
              designationId: input.designationId,
              reportingManagerId: input.reportingManagerId,
              employmentType: input.employmentType,
              effectiveFrom: toDate(input.dateOfJoining),
              changeReason: "JOINING",
            },
          },
        },
      });
      if (sensitiveProvided.length) await tx.employee.update({ where: { id: created.id }, data: this.seal(created.id, input) });

      await this.audit.record(
        {
          action: "employee.create",
          entityType: "Employee",
          entityId: created.id,
          actor: auth,
          // Identity and bank values are never written to the audit log; only which groups were provided.
          changes: { employeeCode, name: `${input.firstName} ${input.lastName}`, centreId: centre.id, departmentId: input.departmentId, designationId: input.designationId, sensitiveFieldsProvided: sensitiveProvided },
          meta,
        },
        tx,
      );
      return created.id;
    }).then((id) => this.get(auth, id));
  }

  async update(auth: AuthContext, id: string, input: EmployeeUpdateInput, meta: RequestMeta) {
    const sensitiveProvided = this.providedSensitive(input);
    await this.prisma.$transaction(async (tx) => {
      const { row: before, ctx } = await this.loadVisible(auth, id, tx);
      this.access.assert(auth, "employee:update", ctx);
      if (sensitiveProvided.length) this.access.assert(auth, "employee:read_sensitive", ctx);
      await this.assertUnique(tx, auth.organizationId, id, input);

      const plainData = {
        firstName: input.firstName,
        lastName: input.lastName,
        gender: input.gender,
        dateOfBirth: toDate(input.dateOfBirth),
        maritalStatus: input.maritalStatus,
        bloodGroup: input.bloodGroup,
        mobile: input.mobile,
        alternateMobile: input.alternateMobile,
        workEmail: input.workEmail,
        personalEmail: input.personalEmail,
        currentAddress: input.currentAddress,
        permanentAddress: input.permanentAddress,
        emergencyContactName: input.emergencyContactName,
        emergencyContactRelation: input.emergencyContactRelation,
        emergencyContactPhone: input.emergencyContactPhone,
        probationEndDate: input.probationEndDate ? toDate(input.probationEndDate) : null,
        confirmationDate: input.confirmationDate ? toDate(input.confirmationDate) : null,
      };
      const after = await tx.employee.update({ where: { id }, data: { ...plainData, ...this.seal(id, input) } });

      const fmt = (r: Record<string, unknown>) => Object.fromEntries(Object.keys(plainData).map((k) => [k, r[k] instanceof Date ? (r[k] as Date).toISOString().slice(0, 10) : (r[k] ?? null)]));
      await this.audit.record(
        { action: "employee.update", entityType: "Employee", entityId: id, actor: auth, changes: { ...diff(fmt(before), fmt(after)), ...(sensitiveProvided.length ? { sensitiveFieldsChanged: sensitiveProvided } : {}) }, meta },
        tx,
      );
    });
    return this.get(auth, id);
  }

  /** Changes centre, department, post, manager or type from a date, keeping the previous terms as history. */
  async transfer(auth: AuthContext, id: string, input: EmployeeTransferInput, meta: RequestMeta) {
    await this.prisma.$transaction(async (tx) => {
      const { row, ctx } = await this.loadVisible(auth, id, tx);
      this.access.assert(auth, "employee:update", ctx);
      if (row.status === "ARCHIVED" || row.status === "EXITED") throw AppError.conflict("EMPLOYEE_INACTIVE", "Archived employees cannot be changed");
      const current = row.employments[0];
      if (!current) throw AppError.conflict("NO_CURRENT_EMPLOYMENT", "Employee has no current employment record");
      if (toDate(input.effectiveFrom) <= current.effectiveFrom) {
        throw AppError.badRequest("TRANSFER_DATE_INVALID", `The new terms must start after the current ones began on ${current.effectiveFrom.toISOString().slice(0, 10)}`);
      }
      const centre = await this.validateTerms(tx, auth, input, id);
      this.access.assert(auth, "employee:update", { centreId: centre.id, legalEntityId: centre.legalEntityId, ownerEmployeeId: id, managerChainIds: ctx.managerChainIds });

      await tx.employment.update({ where: { id: current.id }, data: { effectiveTo: dayBefore(input.effectiveFrom) } });
      const created = await tx.employment.create({
        data: {
          employeeId: id,
          legalEntityId: centre.legalEntityId,
          centreId: centre.id,
          departmentId: input.departmentId,
          designationId: input.designationId,
          reportingManagerId: input.reportingManagerId,
          employmentType: input.employmentType,
          effectiveFrom: toDate(input.effectiveFrom),
          changeReason: input.reason ?? "CHANGE",
        },
      });
      await this.audit.record(
        {
          action: "employee.transfer",
          entityType: "Employee",
          entityId: id,
          actor: auth,
          changes: {
            effectiveFrom: input.effectiveFrom,
            from: { centreId: current.centreId, departmentId: current.departmentId, designationId: current.designationId, reportingManagerId: current.reportingManagerId, employmentType: current.employmentType },
            to: { centreId: created.centreId, departmentId: created.departmentId, designationId: created.designationId, reportingManagerId: created.reportingManagerId, employmentType: created.employmentType },
            reason: input.reason ?? null,
          },
          meta,
        },
        tx,
      );
    });
    return this.get(auth, id);
  }

  async setStatus(auth: AuthContext, id: string, status: "ACTIVE" | "ARCHIVED", meta: RequestMeta) {
    let revokeUserId: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      const { row, ctx } = await this.loadVisible(auth, id, tx);
      this.access.assert(auth, "employee:archive", ctx);
      if (row.status === status) return;
      if (status === "ARCHIVED") {
        const reports = await tx.employment.count({ where: { reportingManagerId: id, effectiveTo: null, employee: { status: "ACTIVE", deletedAt: null } } });
        if (reports > 0) throw AppError.conflict("HAS_ACTIVE_REPORTS", `${reports} active employee(s) report to this person. Reassign them first.`, { reports });
        if (row.user) {
          const admin = await tx.userRoleAssignment.count({ where: { userId: row.user.id, scopeType: "ORGANIZATION", role: { key: "SUPER_ADMIN" } } });
          if (admin > 0) throw AppError.conflict("LINKED_ADMIN", "This person is a Super Admin. Remove that access first.");
          await tx.user.update({ where: { id: row.user.id }, data: { status: "DISABLED" } });
          revokeUserId = row.user.id;
        }
      }
      await tx.employee.update({ where: { id }, data: { status } });
      await this.audit.record({ action: status === "ARCHIVED" ? "employee.archive" : "employee.restore", entityType: "Employee", entityId: id, actor: auth, changes: { from: row.status, to: status, loginDisabled: !!revokeUserId }, meta }, tx);
    });
    if (revokeUserId) await this.sessions.revokeAllForUser(revokeUserId, "EMPLOYEE_ARCHIVED");
    return this.get(auth, id);
  }

  /** Gives an employee a sign-in account (Employee role, own records only) and emails an invitation. */
  async createLogin(auth: AuthContext, id: string, sendInvite: boolean, meta: RequestMeta) {
    const { row, ctx } = await this.loadVisible(auth, id);
    this.access.assert(auth, "employee:update", ctx);
    if (row.user) throw AppError.conflict("LOGIN_EXISTS", "This employee already has a sign-in account");
    if (row.status !== "ACTIVE") throw AppError.conflict("EMPLOYEE_INACTIVE", "Only active employees can get a sign-in account");
    const email = row.workEmail ?? row.personalEmail;
    if (!email) throw AppError.badRequest("EMAIL_REQUIRED", "Add a work or personal email to this employee first");
    const role = await this.prisma.role.findUnique({ where: { organizationId_key: { organizationId: auth.organizationId, key: "EMPLOYEE" } } });
    if (!role) throw AppError.conflict("ROLE_MISSING", "The Employee role does not exist");
    return this.users.create(
      auth,
      { email, displayName: `${row.firstName} ${row.lastName}`, employeeId: id, grants: [{ roleId: role.id, scopeType: "SELF", legalEntityId: null, centreId: null }], sendInvite },
      meta,
    );
  }

  /** Capability hint used by list UIs (the API enforces scope on every call regardless). */
  canCreateAnywhere(auth: AuthContext): boolean {
    return hasPermission(auth.grants, "employee:create");
  }
}
