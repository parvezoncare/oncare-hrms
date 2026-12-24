import { Inject, Injectable } from "@nestjs/common";
import { attach, contains, uuidv7, type EmployeeRow, type EmploymentRow } from "@peopleos/database";
import { can, hasPermission, type ResourceContext } from "@peopleos/business-rules";
import type { PermissionCode } from "@peopleos/shared-types";
import type { EmployeeImportRowInput, EmployeeListQuery, EmployeeTransferInput, EmployeeUpdateInput } from "@peopleos/validation";
import { AccessService } from "../access/access.service";
import { AuditService, diff } from "../audit/audit.service";
import { AppError } from "../common/app-error";
import { toActor, type AuthContext, type RequestMeta } from "../common/auth-context";
import { CustomFieldsService } from "../custom-fields/custom-fields.service";
import { FieldEncryption } from "../crypto/field-encryption";
import { DB, type Db, type Tx } from "../infra/infra.module";
import { SessionService } from "../auth/session.service";
import { page } from "../org/list";
import { UsersService } from "../users/users.service";
import { StorageService } from "../storage/storage.service";
import { missingProfileOf, toEmployeeDto, toEmploymentDto } from "./employee-dto";
import { sniffImage } from "./image-kind";

const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
const dayBefore = (s: string) => new Date(toDate(s).getTime() - 86_400_000);
const MAX_HIERARCHY = 30;
const CHART_LIMIT = 5000;

type SensitiveInput = Pick<EmployeeUpdateInput, "pan" | "aadhaar" | "uan" | "esiNumber" | "bankName" | "bankAccountHolder" | "bankAccountNumber" | "bankIfsc">;
const SENSITIVE_KEYS = ["pan", "aadhaar", "uan", "esiNumber", "bankName", "bankAccountHolder", "bankAccountNumber", "bankIfsc"] as const;

/** An employment period with the names of the centre, department, post and manager it refers to. */
type EmploymentView = EmploymentRow & {
  centre: { id: string; name: string; code: string };
  department: { id: string; name: string; code: string };
  designation: { id: string; name: string; code: string };
  reportingManager: { id: string; employeeCode: string; firstName: string; lastName: string } | null;
};
/** An employee with their sign-in account (if any) and current employment. */
type EmployeeView = EmployeeRow & { user: { id: string; status: string } | null; employments: EmploymentView[] };

@Injectable()
export class EmployeesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly crypto: FieldEncryption,
    private readonly users: UsersService,
    private readonly sessions: SessionService,
    private readonly customFields: CustomFieldsService,
    private readonly storage: StorageService,
  ) {}

  // ----------------------------------------------------------------------- scope helpers

  /** Employees who report to `managerId`, directly or through others. A visited set stops loops. */
  private async reportIds(managerId: string, tx?: Tx): Promise<string[]> {
    const seen = new Set<string>();
    let frontier = [managerId];
    for (let depth = 0; depth < MAX_HIERARCHY && frontier.length; depth++) {
      const rows = await this.db.employment.findMany({ where: { reportingManagerId: { $in: frontier }, effectiveTo: null }, tx });
      frontier = [];
      for (const r of rows) {
        if (seen.has(r.employeeId) || r.employeeId === managerId) continue;
        seen.add(r.employeeId);
        frontier.push(r.employeeId);
      }
    }
    return [...seen];
  }

  /** Managers above `employeeId`, nearest first. Used for TEAM-scope checks and cycle detection. */
  private async managerChain(employeeId: string, tx?: Tx): Promise<string[]> {
    const chain: string[] = [];
    let cursor: string | null = employeeId;
    for (let i = 0; i < MAX_HIERARCHY && cursor; i++) {
      const row: EmploymentRow | null = await this.db.employment.findFirst({ where: { employeeId: cursor, effectiveTo: null }, tx });
      cursor = row?.reportingManagerId ?? null;
      if (cursor) {
        if (chain.includes(cursor)) break;
        chain.push(cursor);
      }
    }
    return chain;
  }

  async contextFor(employeeId: string, tx?: Tx): Promise<ResourceContext> {
    const current = await this.db.employment.findFirst({ where: { employeeId, effectiveTo: null }, tx });
    return {
      centreId: current?.centreId ?? null,
      legalEntityId: current?.legalEntityId ?? null,
      ownerEmployeeId: employeeId,
      managerChainIds: await this.managerChain(employeeId, tx),
    };
  }

  /** Database filter for the employees a caller may see. */
  async visibility(auth: AuthContext, permission: PermissionCode): Promise<Record<string, unknown>> {
    const s = this.access.scope(auth, permission);
    if (s.organization) return {};
    const ids = new Set<string>();
    const current = { effectiveTo: null };
    if (s.legalEntityIds.length) (await this.db.employment.distinct("employeeId", { ...current, legalEntityId: { $in: s.legalEntityIds } })).forEach((i) => ids.add(i));
    if (s.centreIds.length) (await this.db.employment.distinct("employeeId", { ...current, centreId: { $in: s.centreIds } })).forEach((i) => ids.add(i));
    if (s.team && auth.employeeId) (await this.reportIds(auth.employeeId)).forEach((i) => ids.add(i));
    if (s.self && auth.employeeId) ids.add(auth.employeeId);
    return { id: { $in: [...ids] } };
  }

  private canReveal(auth: AuthContext, ctx: ResourceContext): boolean {
    return can(toActor(auth), auth.grants, "employee:read_sensitive", ctx);
  }

  // ------------------------------------------------------------------------ read models

  /** Adds the centre, department, post and manager names to employment rows. */
  private async employmentViews(rows: EmploymentRow[], tx?: Tx): Promise<EmploymentView[]> {
    const a = await attach(rows, "centreId", this.db.centre, "centre", ["id", "name", "code"], tx);
    const b = await attach(a, "departmentId", this.db.department, "department", ["id", "name", "code"], tx);
    const c = await attach(b, "designationId", this.db.designation, "designation", ["id", "name", "code"], tx);
    const d = await attach(
      c.map((r) => ({ ...r, _mgr: r.reportingManagerId ?? "" })),
      "_mgr",
      this.db.employee,
      "reportingManager",
      ["id", "employeeCode", "firstName", "lastName"],
      tx,
    );
    return d.map(({ _mgr, ...r }) => {
      void _mgr;
      return r as unknown as EmploymentView;
    });
  }

  /** Adds the sign-in account and current employment to employee rows. */
  private async hydrate(rows: EmployeeRow[], tx?: Tx): Promise<EmployeeView[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const users = await this.db.user.findMany({ where: { employeeId: { $in: ids } }, tx });
    const userByEmployee = new Map(users.map((u) => [u.employeeId!, { id: u.id, status: u.status }]));
    const current = await this.employmentViews(await this.db.employment.findMany({ where: { employeeId: { $in: ids }, effectiveTo: null }, tx }), tx);
    const employmentByEmployee = new Map(current.map((e) => [e.employeeId, e]));
    return rows.map((r) => ({ ...r, user: userByEmployee.get(r.id) ?? null, employments: employmentByEmployee.has(r.id) ? [employmentByEmployee.get(r.id)!] : [] }));
  }

  // ----------------------------------------------------------------------------- queries

  async list(auth: AuthContext, q: EmployeeListQuery) {
    const and: Record<string, unknown>[] = [{ organizationId: auth.organizationId, deletedAt: null }, await this.visibility(auth, "employee:read")];
    if (q.status) and.push({ status: q.status });
    if (q.centreId || q.departmentId || q.employmentType) {
      const ids = await this.db.employment.distinct("employeeId", {
        effectiveTo: null,
        ...(q.centreId ? { centreId: q.centreId } : {}),
        ...(q.departmentId ? { departmentId: q.departmentId } : {}),
        ...(q.employmentType ? { employmentType: q.employmentType } : {}),
      });
      and.push({ id: { $in: ids } });
    }
    if (q.search) {
      for (const term of q.search.split(/\s+/).filter(Boolean).slice(0, 4)) {
        const c = contains(term);
        and.push({ $or: [{ firstName: c }, { lastName: c }, { employeeCode: c }, { workEmail: c }, { mobile: c }] });
      }
    }
    const where = { $and: and };
    const [total, found] = await Promise.all([
      this.db.employee.count({ where }),
      this.db.employee.findMany({ where, orderBy: [{ employeeCode: "asc" }, { id: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    const rows = await this.hydrate(found);
    const items = rows.map((r) => ({
      id: r.id,
      employeeCode: r.employeeCode,
      firstName: r.firstName,
      lastName: r.lastName,
      status: r.status,
      mobile: r.mobile,
      workEmail: r.workEmail,
      dateOfJoining: r.dateOfJoining ? r.dateOfJoining.toISOString().slice(0, 10) : null,
      hasLogin: !!r.user,
      hasPhoto: !!r.photoKey,
      missingProfile: missingProfileOf(r),
      employment: r.employments[0] ? toEmploymentDto(r.employments[0]) : null,
    }));
    return page(items, total, q);
  }

  /**
   * Everyone the caller may see who currently works here, with their manager, for the org chart.
   * People whose manager is outside the caller's scope appear as roots of their own branch.
   */
  async orgChart(auth: AuthContext, q: { centreId?: string }) {
    const and: Record<string, unknown>[] = [
      { organizationId: auth.organizationId, deletedAt: null, status: { $in: ["PRE_JOINING", "ACTIVE", "ON_NOTICE"] } },
      await this.visibility(auth, "employee:read"),
    ];
    if (q.centreId) and.push({ id: { $in: await this.db.employment.distinct("employeeId", { effectiveTo: null, centreId: q.centreId }) } });
    const rows = await this.hydrate(await this.db.employee.findMany({ where: { $and: and }, orderBy: { employeeCode: "asc" }, take: CHART_LIMIT }));
    return {
      truncated: rows.length === CHART_LIMIT,
      items: rows.map((r) => {
        const e = r.employments[0];
        return {
          id: r.id,
          employeeCode: r.employeeCode,
          name: `${r.firstName} ${r.lastName}`,
          designation: e?.designation.name ?? null,
          department: e?.department.name ?? null,
          centre: e?.centre.name ?? null,
          managerId: e?.reportingManagerId ?? null,
          hasPhoto: !!r.photoKey,
        };
      }),
    };
  }

  /** Loads one employee the caller may read; out-of-scope ids answer 404. */
  private async loadVisible(auth: AuthContext, id: string, tx?: Tx) {
    const found = await this.db.employee.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!found) throw AppError.notFound("Employee");
    const row = (await this.hydrate([found], tx))[0]!;
    const ctx = await this.contextFor(id, tx);
    this.access.assertVisible(auth, "employee:read", ctx, "Employee");
    return { row, ctx };
  }

  async get(auth: AuthContext, id: string) {
    const { row, ctx } = await this.loadVisible(auth, id);
    const canEdit = this.access.allowed(auth, "employee:update", ctx);
    const approver = row.leaveApproverId ? await this.db.employee.findFirst({ where: { id: row.leaveApproverId, organizationId: auth.organizationId } }) : null;
    return {
      ...toEmployeeDto(row, this.crypto, this.canReveal(auth, ctx)),
      leaveApprover: approver ? { id: approver.id, employeeCode: approver.employeeCode, name: `${approver.firstName} ${approver.lastName}` } : null,
      customFields: await this.customFields.visible(auth.organizationId, row.customFields, this.canReveal(auth, ctx)),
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
    const rows = await this.employmentViews(await this.db.employment.findMany({ where: { employeeId: id }, orderBy: { effectiveFrom: "desc" } }));
    return { items: rows.map(toEmploymentDto) };
  }

  // ---------------------------------------------------------------------------- mutations

  /** Validates centre / department / post / manager as one consistent set of employment terms. */
  private async validateTerms(tx: Tx, auth: AuthContext, terms: { centreId: string; departmentId: string; designationId: string; reportingManagerId: string | null }, employeeId?: string) {
    const centre = await this.db.centre.findFirst({ where: { id: terms.centreId, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!centre) throw AppError.badRequest("CENTRE_NOT_FOUND", "Centre does not exist");
    if (!centre.isActive) throw AppError.conflict("CENTRE_INACTIVE", "Centre is inactive");
    const dept = await this.db.department.findFirst({ where: { id: terms.departmentId, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!dept || dept.centreId !== centre.id) throw AppError.badRequest("DEPARTMENT_NOT_IN_CENTRE", "That department does not belong to the chosen centre");
    if (!dept.isActive) throw AppError.conflict("DEPARTMENT_INACTIVE", "Department is inactive");
    const post = await this.db.designation.findFirst({ where: { id: terms.designationId, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!post || post.departmentId !== dept.id) throw AppError.badRequest("POST_NOT_IN_DEPARTMENT", "That post does not belong to the chosen department");
    if (!post.isActive) throw AppError.conflict("DESIGNATION_INACTIVE", "Post is inactive");

    if (terms.reportingManagerId) {
      if (terms.reportingManagerId === employeeId) throw AppError.badRequest("MANAGER_IS_SELF", "An employee cannot report to themself");
      const mgr = await this.db.employee.findFirst({ where: { id: terms.reportingManagerId, organizationId: auth.organizationId, deletedAt: null }, tx });
      if (!mgr) throw AppError.badRequest("MANAGER_NOT_FOUND", "Reporting manager does not exist");
      if (mgr.status === "ARCHIVED" || mgr.status === "EXITED") throw AppError.conflict("MANAGER_INACTIVE", "Reporting manager is no longer active");
      if (employeeId && (await this.managerChain(mgr.id, tx)).includes(employeeId)) {
        throw AppError.badRequest("MANAGER_CYCLE", "That manager already reports (directly or indirectly) to this employee");
      }
    }
    return centre;
  }

  async assertUnique(tx: Tx | undefined, organizationId: string, employeeId: string | null, v: { workEmail?: string | null; pan?: string | null; aadhaar?: string | null }) {
    const other = employeeId ? { id: { $ne: employeeId } } : {};
    if (v.workEmail && (await this.db.employee.findFirst({ where: { organizationId, workEmail: v.workEmail, ...other }, tx }))) {
      throw AppError.conflict("EMAIL_IN_USE", "Another employee already has this work email");
    }
    if (v.pan && (await this.db.employee.findFirst({ where: { organizationId, panHash: this.crypto.blindIndex(v.pan, "pan"), ...other }, tx }))) {
      throw AppError.conflict("PAN_IN_USE", "Another employee already has this PAN");
    }
    if (v.aadhaar && (await this.db.employee.findFirst({ where: { organizationId, aadhaarHash: this.crypto.blindIndex(v.aadhaar, "aadhaar"), ...other }, tx }))) {
      throw AppError.conflict("AADHAAR_IN_USE", "Another employee already has this Aadhaar number");
    }
  }

  /** Encrypts identity and bank details for storage. Only provided values are returned. */
  private seal(id: string, v: SensitiveInput): Record<string, unknown> {
    const data: Record<string, unknown> = {};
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
      // The atomic increment inside the transaction hands each concurrent hire a distinct number.
      const org = await this.db.organization.update({ where: { id: organizationId }, inc: { employeeCodeNext: 1 }, tx });
      const code = `${org.employeeCodePrefix}${String(org.employeeCodeNext - 1).padStart(org.employeeCodePadding, "0")}`;
      if (!(await this.db.employee.findFirst({ where: { organizationId, employeeCode: code }, tx }))) return code;
    }
    throw AppError.conflict("CODE_GENERATION_FAILED", "Could not generate a free employee code");
  }

  /**
   * Uses a code that was issued elsewhere (an import from the old system) and moves the counter
   * past it, so generated codes never collide with imported ones.
   */
  private async claimCode(tx: Tx, organizationId: string, code: string): Promise<string> {
    if (await this.db.employee.findFirst({ where: { organizationId, employeeCode: code }, tx })) {
      throw AppError.conflict("CODE_IN_USE", `Employee code ${code} is already used`);
    }
    const org = await this.db.organization.findByIdOrThrow(organizationId, tx);
    const m = code.startsWith(org.employeeCodePrefix) ? /^\d+$/.exec(code.slice(org.employeeCodePrefix.length)) : null;
    if (m) {
      const n = Number(m[0]);
      await this.db.organization.updateMany({ where: { id: organizationId, employeeCodeNext: { $lte: n } }, data: { employeeCodeNext: n + 1 }, tx });
    }
    return code;
  }

  async create(auth: AuthContext, input: EmployeeImportRowInput, meta: RequestMeta, opts: { employeeCode?: string | null } = {}) {
    const sensitiveProvided = this.providedSensitive(input);
    const id = await this.db.transaction(async (tx) => {
      const centre = await this.validateTerms(tx, auth, input);
      const ctx: ResourceContext = { centreId: centre.id, legalEntityId: centre.legalEntityId };
      this.access.assert(auth, "employee:create", ctx);
      if (sensitiveProvided.length) this.access.assert(auth, "employee:read_sensitive", ctx);
      await this.assertUnique(tx, auth.organizationId, null, input);
      const custom = await this.customFields.prepare(auth.organizationId, input.customFields, { canSeeSensitive: this.access.allowed(auth, "employee:read_sensitive", ctx) });

      const employeeCode = opts.employeeCode ? await this.claimCode(tx, auth.organizationId, opts.employeeCode) : await this.nextCode(tx, auth.organizationId);
      const employeeId = uuidv7();
      await this.db.employee.create({
        data: {
          id: employeeId,
          organizationId: auth.organizationId,
          employeeCode,
          firstName: input.firstName,
          lastName: input.lastName,
          gender: input.gender,
          dateOfBirth: input.dateOfBirth ? toDate(input.dateOfBirth) : null,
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
          dateOfJoining: input.dateOfJoining ? toDate(input.dateOfJoining) : null,
          probationEndDate: input.probationEndDate ? toDate(input.probationEndDate) : null,
          customFields: custom.values,
          ...this.seal(employeeId, input),
        },
        tx,
      });
      await this.db.employment.create({
        data: {
          employeeId,
          legalEntityId: centre.legalEntityId,
          centreId: centre.id,
          departmentId: input.departmentId,
          designationId: input.designationId,
          reportingManagerId: input.reportingManagerId,
          employmentType: input.employmentType,
          // A person imported without a joining date starts today; importing the date later moves this back.
          effectiveFrom: input.dateOfJoining ? toDate(input.dateOfJoining) : toDate(new Date().toISOString().slice(0, 10)),
          changeReason: "JOINING",
        },
        tx,
      });
      await this.audit.record(
        {
          action: "employee.create",
          entityType: "Employee",
          entityId: employeeId,
          actor: auth,
          // Identity and bank values are never written to the audit log; only which groups were provided.
          changes: { employeeCode, imported: !!opts.employeeCode, name: `${input.firstName} ${input.lastName}`, centreId: centre.id, departmentId: input.departmentId, designationId: input.designationId, sensitiveFieldsProvided: sensitiveProvided, customFields: custom.changedKeys },
          meta,
        },
        tx,
      );
      return employeeId;
    });
    return this.get(auth, id);
  }

  async update(auth: AuthContext, id: string, input: EmployeeUpdateInput, meta: RequestMeta) {
    const sensitiveProvided = this.providedSensitive(input);
    await this.db.transaction(async (tx) => {
      const { row: before, ctx } = await this.loadVisible(auth, id, tx);
      this.access.assert(auth, "employee:update", ctx);
      if (sensitiveProvided.length) this.access.assert(auth, "employee:read_sensitive", ctx);
      await this.assertUnique(tx, auth.organizationId, id, input);
      const custom = Object.keys(input.customFields).length
        ? await this.customFields.prepare(auth.organizationId, input.customFields, { existing: before.customFields ?? {}, canSeeSensitive: this.access.allowed(auth, "employee:read_sensitive", ctx) })
        : null;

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
      if (input.leaveApproverId) {
        if (input.leaveApproverId === id) throw AppError.badRequest("APPROVER_IS_SELF", "Someone else must approve this person's leave.");
        const approver = await this.db.employee.findFirst({ where: { id: input.leaveApproverId, organizationId: auth.organizationId, deletedAt: null }, tx });
        if (!approver || approver.status === "ARCHIVED" || approver.status === "EXITED") throw AppError.badRequest("APPROVER_NOT_FOUND", "That leave approver does not exist or is no longer active.");
      }
      const approverChange = input.leaveApproverId === undefined ? {} : { leaveApproverId: input.leaveApproverId };
      const after = await this.db.employee.update({ where: { id }, data: { ...plainData, ...approverChange, ...(custom ? { customFields: custom.values } : {}), ...this.seal(id, input) }, tx });

      const fmt = (row: object) => {
        const r = row as Record<string, unknown>;
        return Object.fromEntries([...Object.keys(plainData), ...Object.keys(approverChange)].map((k) => [k, r[k] instanceof Date ? (r[k] as Date).toISOString().slice(0, 10) : (r[k] ?? null)]));
      };
      await this.audit.record(
        { action: "employee.update", entityType: "Employee", entityId: id, actor: auth, changes: { ...diff(fmt(before), fmt(after)), ...(sensitiveProvided.length ? { sensitiveFieldsChanged: sensitiveProvided } : {}), ...(custom?.changedKeys.length ? { customFields: custom.changedKeys } : {}) }, meta },
        tx,
      );
    });
    return this.get(auth, id);
  }

  // ------------------------------------------------------------------------ imports and photos

  /**
   * Completes or corrects an employee from an import row. Only the fields named in `fields` (the
   * non-blank cells of the row) are written, so a partial export never erases what HR already
   * entered. `terms` is set when the row carried centre, department, post, manager or type: the
   * current employment is corrected in place (a correction, not a transfer, so no history row).
   */
  async importUpdate(
    auth: AuthContext,
    id: string,
    input: EmployeeImportRowInput,
    fields: ReadonlySet<string>,
    terms: { centreId: string; departmentId: string; designationId: string; reportingManagerId: string | null; employmentType: EmployeeImportRowInput["employmentType"] | null } | null,
    meta: RequestMeta,
  ): Promise<string[]> {
    const sensitiveProvided = SENSITIVE_KEYS.filter((k) => fields.has(k) && !!input[k]);
    return this.db.transaction(async (tx) => {
      const { row: before, ctx } = await this.loadVisible(auth, id, tx);
      this.access.assert(auth, "employee:update", ctx);
      if (sensitiveProvided.length) this.access.assert(auth, "employee:read_sensitive", ctx);
      if (before.status === "ARCHIVED" || before.status === "EXITED") throw AppError.conflict("EMPLOYEE_INACTIVE", "Archived employees cannot be changed");
      await this.assertUnique(tx, auth.organizationId, id, {
        workEmail: fields.has("workEmail") ? input.workEmail : null,
        pan: fields.has("pan") ? input.pan : null,
        aadhaar: fields.has("aadhaar") ? input.aadhaar : null,
      });

      const changed: string[] = [];
      const data: Record<string, unknown> = {};
      const set = (key: string, value: unknown, label = key) => {
        if (!fields.has(key) || value === null || value === undefined || value === "") return;
        const old = (before as unknown as Record<string, unknown>)[key];
        const same = old instanceof Date && value instanceof Date ? old.getTime() === value.getTime() : old === value;
        if (same) return;
        data[key] = value;
        changed.push(label);
      };
      for (const k of ["firstName", "lastName", "gender", "maritalStatus", "bloodGroup", "mobile", "alternateMobile", "workEmail", "personalEmail", "currentAddress", "permanentAddress", "emergencyContactName", "emergencyContactRelation", "emergencyContactPhone"] as const) set(k, input[k]);
      for (const k of ["dateOfBirth", "dateOfJoining", "probationEndDate"] as const) set(k, input[k] ? toDate(input[k]!) : null);
      const sealed = this.seal(id, Object.fromEntries(SENSITIVE_KEYS.filter((k) => fields.has(k)).map((k) => [k, input[k]])) as SensitiveInput);
      Object.assign(data, sealed);
      changed.push(...sensitiveProvided);

      if (Object.keys(data).length) await this.db.employee.update({ where: { id }, data, tx });

      // A joining date supplied for someone who had none also dates their first employment record.
      if (data.dateOfJoining && !before.dateOfJoining) {
        const all = await this.db.employment.findMany({ where: { employeeId: id }, orderBy: { effectiveFrom: "asc" }, tx });
        if (all.length === 1) await this.db.employment.update({ where: { id: all[0]!.id }, data: { effectiveFrom: data.dateOfJoining as Date }, tx });
      }

      if (terms) {
        const current = before.employments[0];
        const centre = await this.validateTerms(tx, auth, terms, id);
        this.access.assert(auth, "employee:update", { centreId: centre.id, legalEntityId: centre.legalEntityId, ownerEmployeeId: id, managerChainIds: ctx.managerChainIds });
        if (!current) throw AppError.conflict("NO_CURRENT_EMPLOYMENT", "Employee has no current employment record");
        const type = terms.employmentType ?? current.employmentType;
        const diffs = [
          current.centreId !== terms.centreId && "centre",
          current.departmentId !== terms.departmentId && "department",
          current.designationId !== terms.designationId && "post",
          (current.reportingManagerId ?? null) !== terms.reportingManagerId && "manager",
          current.employmentType !== type && "employmentType",
        ].filter(Boolean) as string[];
        if (diffs.length) {
          await this.db.employment.update({ where: { id: current.id }, data: { legalEntityId: centre.legalEntityId, centreId: terms.centreId, departmentId: terms.departmentId, designationId: terms.designationId, reportingManagerId: terms.reportingManagerId, employmentType: type }, tx });
          changed.push(...diffs);
        }
      }

      if (changed.length) {
        await this.audit.record({ action: "employee.import_update", entityType: "Employee", entityId: id, actor: auth, changes: { fieldsChanged: changed }, meta }, tx);
      }
      return changed;
    });
  }

  /** The profile photo, for anyone who may read this employee. */
  async photo(auth: AuthContext, id: string): Promise<{ bytes: Buffer; mime: string }> {
    const { row } = await this.loadVisible(auth, id);
    if (!row.photoKey || !row.photoMime) throw AppError.notFound("Photo");
    return { bytes: await this.storage.get(row.photoKey), mime: row.photoMime };
  }

  async setPhoto(auth: AuthContext, id: string, bytes: Buffer, meta: RequestMeta) {
    const kind = sniffImage(bytes);
    if (!kind) throw AppError.badRequest("FILE_TYPE_NOT_ALLOWED", "Upload a JPEG, PNG or WebP picture.");
    const { row, ctx } = await this.loadVisible(auth, id);
    this.access.assert(auth, "employee:update", ctx);
    const key = await this.storage.put("photos", kind.ext, bytes);
    try {
      await this.db.employee.update({ where: { id }, data: { photoKey: key, photoMime: kind.mime } });
    } catch (e) {
      await this.storage.remove(key).catch(() => undefined);
      throw e;
    }
    if (row.photoKey) await this.storage.remove(row.photoKey).catch(() => undefined);
    await this.audit.record({ action: "employee.photo_set", entityType: "Employee", entityId: id, actor: auth, changes: { bytes: bytes.length }, meta });
    return { ok: true };
  }
  /** Changes centre, department, post, manager or type from a date, keeping the previous terms as history. */
  async transfer(auth: AuthContext, id: string, input: EmployeeTransferInput, meta: RequestMeta) {
    await this.db.transaction(async (tx) => {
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

      await this.db.employment.update({ where: { id: current.id }, data: { effectiveTo: dayBefore(input.effectiveFrom) }, tx });
      const created = await this.db.employment.create({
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
        tx,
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
    await this.db.transaction(async (tx) => {
      revokeUserId = null;
      const { row, ctx } = await this.loadVisible(auth, id, tx);
      this.access.assert(auth, "employee:archive", ctx);
      if (row.status === status) return;
      if (status === "ARCHIVED") {
        const reporterIds = await this.db.employment.distinct("employeeId", { reportingManagerId: id, effectiveTo: null }, tx);
        const reports = reporterIds.length ? await this.db.employee.count({ where: { id: { $in: reporterIds }, status: "ACTIVE", deletedAt: null }, tx }) : 0;
        if (reports > 0) throw AppError.conflict("HAS_ACTIVE_REPORTS", `${reports} active employee(s) report to this person. Reassign them first.`, { reports });
        if (row.user) {
          const superRole = await this.db.role.findFirst({ where: { organizationId: auth.organizationId, key: "SUPER_ADMIN" }, tx });
          const admin = superRole ? await this.db.userRoleAssignment.count({ where: { userId: row.user.id, roleId: superRole.id, scopeType: "ORGANIZATION" }, tx }) : 0;
          if (admin > 0) throw AppError.conflict("LINKED_ADMIN", "This person is a Super Admin. Remove that access first.");
          await this.db.user.update({ where: { id: row.user.id }, data: { status: "DISABLED" }, tx });
          revokeUserId = row.user.id;
        }
      }
      await this.db.employee.update({ where: { id }, data: { status }, tx });
      await this.audit.record({ action: status === "ARCHIVED" ? "employee.archive" : "employee.restore", entityType: "Employee", entityId: id, actor: auth, changes: { from: row.status, to: status, loginDisabled: !!revokeUserId }, meta }, tx);
    });
    if (revokeUserId) await this.sessions.revokeAllForUser(revokeUserId, "EMPLOYEE_ARCHIVED");
    return this.get(auth, id);
  }

  /** Moves someone between serving notice and active, when a resignation is approved or taken back. */
  async setNoticeStatus(tx: Tx, auth: AuthContext, id: string, status: "ACTIVE" | "ON_NOTICE", meta: RequestMeta): Promise<void> {
    const row = await this.db.employee.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null }, tx });
    if (!row) throw AppError.notFound("Employee");
    if (row.status === status || (row.status !== "ACTIVE" && row.status !== "ON_NOTICE")) return;
    await this.db.employee.update({ where: { id }, data: { status }, tx });
    await this.audit.record({ action: status === "ON_NOTICE" ? "employee.notice_started" : "employee.notice_ended", entityType: "Employee", entityId: id, actor: auth, changes: { from: row.status, to: status }, meta }, tx);
  }

  /**
   * Ends someone's employment on their last working day: they become exited, their current post
   * is closed on that day and their sign-in is turned off. Runs inside the caller's transaction;
   * the caller ends the sessions afterwards with `endSessions`. Refused while people still report to them.
   */
  async exitInTx(tx: Tx, auth: AuthContext, id: string, lastWorkingDate: string, meta: RequestMeta): Promise<string | null> {
    const { row, ctx } = await this.loadVisible(auth, id, tx);
    this.access.assert(auth, "employee:archive", ctx);
    if (row.status === "EXITED" || row.status === "ARCHIVED") throw AppError.conflict("EMPLOYEE_INACTIVE", "This person has already left.");
    const reporterIds = await this.db.employment.distinct("employeeId", { reportingManagerId: id, effectiveTo: null }, tx);
    const reports = reporterIds.length ? await this.db.employee.count({ where: { id: { $in: reporterIds }, status: { $in: ["ACTIVE", "ON_NOTICE"] }, deletedAt: null }, tx }) : 0;
    if (reports > 0) throw AppError.conflict("HAS_ACTIVE_REPORTS", `${reports} active employee(s) report to this person. Reassign them first.`, { reports });
    let revokeUserId: string | null = null;
    if (row.user) {
      const superRole = await this.db.role.findFirst({ where: { organizationId: auth.organizationId, key: "SUPER_ADMIN" }, tx });
      const admin = superRole ? await this.db.userRoleAssignment.count({ where: { userId: row.user.id, roleId: superRole.id, scopeType: "ORGANIZATION" }, tx }) : 0;
      if (admin > 0) throw AppError.conflict("LINKED_ADMIN", "This person is a Super Admin. Remove that access first.");
      await this.db.user.update({ where: { id: row.user.id }, data: { status: "DISABLED" }, tx });
      revokeUserId = row.user.id;
    }
    const current = row.employments[0];
    if (current) {
      const end = toDate(lastWorkingDate);
      await this.db.employment.update({ where: { id: current.id }, data: { effectiveTo: end < current.effectiveFrom ? current.effectiveFrom : end }, tx });
    }
    await this.db.employee.update({ where: { id }, data: { status: "EXITED" }, tx });
    await this.audit.record({ action: "employee.exit", entityType: "Employee", entityId: id, actor: auth, changes: { from: row.status, lastWorkingDate, loginDisabled: !!revokeUserId }, meta }, tx);
    return revokeUserId;
  }

  async endSessions(userId: string): Promise<void> {
    await this.sessions.revokeAllForUser(userId, "EMPLOYEE_EXITED");
  }

  /** Gives an employee a sign-in account (Employee role, own records only) and emails an invitation. */
  async createLogin(auth: AuthContext, id: string, sendInvite: boolean, meta: RequestMeta) {
    const { row, ctx } = await this.loadVisible(auth, id);
    this.access.assert(auth, "employee:update", ctx);
    if (row.user) throw AppError.conflict("LOGIN_EXISTS", "This employee already has a sign-in account");
    if (row.status !== "ACTIVE") throw AppError.conflict("EMPLOYEE_INACTIVE", "Only active employees can get a sign-in account");
    const email = row.workEmail ?? row.personalEmail;
    if (!email) throw AppError.badRequest("EMAIL_REQUIRED", "Add a work or personal email to this employee first");
    const role = await this.db.role.findFirst({ where: { organizationId: auth.organizationId, key: "EMPLOYEE" } });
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
