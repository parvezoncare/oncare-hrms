import { Inject, Injectable } from "@nestjs/common";
import { can } from "@peopleos/business-rules";
import type { ApprovalKind, ApprovalStepRow, ApprovalTrailRow, Tx } from "@peopleos/database";
import type { PermissionCode } from "@peopleos/shared-types";
import type { ApprovalPolicyDto, ApprovalProgressDto } from "@peopleos/shared-types";
import type { ApprovalPolicyInput } from "@peopleos/validation";
import { AuditService } from "../audit/audit.service";
import { AccessService } from "../access/access.service";
import { AppError } from "../common/app-error";
import { toActor, type AuthContext, type RequestMeta } from "../common/auth-context";
import { EmployeesService } from "../employees/employees.service";
import { DB, type Db } from "../infra/infra.module";

export const APPROVAL_KINDS: ApprovalKind[] = ["LEAVE", "COMP_OFF", "ENCASHMENT", "REGULARIZATION", "SEPARATION", "EXPENSE"];
/** Kinds where a person's named leave approver also counts. */
const NAMED_APPROVER_KINDS: ApprovalKind[] = ["LEAVE", "COMP_OFF", "ENCASHMENT", "SEPARATION"];
/** The permission that lets someone decide each kind of request. A resignation is decided by the people who approve leave. */
export const permissionFor = (kind: ApprovalKind): PermissionCode => (kind === "REGULARIZATION" ? "attendance:approve" : kind === "EXPENSE" ? "expense:approve" : "leave:approve");
const DEFAULT_STEPS: ApprovalStepRow[] = [{ approver: "MANAGER", roleKey: null }];

/** The part of a request that the approval chain needs. */
export interface Flow {
  steps: ApprovalStepRow[];
  step: number;
  trail: ApprovalTrailRow[];
}

/**
 * Chains of approvers. HR sets, per kind of request, an ordered list of steps (the reporting
 * manager, the manager's manager, or anyone holding a role). A request copies the steps that
 * apply to it when it is made, so changing the flow never changes requests already in progress.
 */
@Injectable()
export class ApprovalFlowService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
  ) {}

  // ---------------------------------------------------------------------- policies

  private dto(kind: ApprovalKind, row: { steps: { approver: ApprovalStepRow["approver"]; roleKey: string | null; minDays: number }[] } | null): ApprovalPolicyDto {
    return row && row.steps.length
      ? { kind, isDefault: false, steps: row.steps.map((s) => ({ approver: s.approver, roleKey: s.roleKey, minDays: s.minDays ?? 0 })) }
      : { kind, isDefault: true, steps: [{ approver: "MANAGER", roleKey: null, minDays: 0 }] };
  }

  async policies(auth: AuthContext): Promise<{ items: ApprovalPolicyDto[]; roles: { key: string; name: string; canApprove: Record<string, boolean> }[] }> {
    const rows = await this.db.approvalPolicy.findMany({ where: { organizationId: auth.organizationId } });
    const roles = await this.db.role.findMany({ where: { organizationId: auth.organizationId }, orderBy: { name: "asc" } });
    return {
      items: APPROVAL_KINDS.map((k) => this.dto(k, rows.find((r) => r.kind === k) ?? null)),
      roles: roles.map((r) => ({ key: r.key, name: r.name, canApprove: { LEAVE: r.permissions.includes("leave:approve"), REGULARIZATION: r.permissions.includes("attendance:approve"), EXPENSE: r.permissions.includes("expense:approve") } })),
    };
  }

  async setPolicy(auth: AuthContext, kind: ApprovalKind, input: ApprovalPolicyInput, meta: RequestMeta): Promise<ApprovalPolicyDto> {
    this.access.assertOrganizationWide(auth, "organization:manage");
    const perm = permissionFor(kind);
    for (const s of input.steps) {
      if (s.approver !== "ROLE") continue;
      const role = await this.db.role.findFirst({ where: { organizationId: auth.organizationId, key: s.roleKey! } });
      if (!role) throw AppError.badRequest("ROLE_NOT_FOUND", `There is no role "${s.roleKey}".`);
      if (!role.permissions.includes(perm)) throw AppError.badRequest("ROLE_CANNOT_APPROVE", `${role.name} cannot approve this kind of request. Give the role the ${perm} permission first.`);
    }
    const steps = input.steps.map((s) => ({ approver: s.approver, roleKey: s.approver === "ROLE" ? s.roleKey : null, minDays: s.minDays }));
    const before = await this.db.approvalPolicy.findFirst({ where: { organizationId: auth.organizationId, kind } });
    const row = await this.db.transaction(async (tx) => {
      const saved = before
        ? await this.db.approvalPolicy.update({ where: { id: before.id }, data: { steps }, tx })
        : await this.db.approvalPolicy.create({ data: { organizationId: auth.organizationId, kind, steps }, tx });
      await this.audit.record({ action: "approval_flow.update", entityType: "ApprovalPolicy", entityId: saved.id, actor: auth, changes: { kind, before: before?.steps ?? null, after: steps }, meta }, tx);
      return saved;
    });
    return this.dto(kind, row);
  }

  // ------------------------------------------------------------- the chain of a request

  /** The steps a new request has to pass: the flow's steps that apply to its size and that someone can actually carry out. */
  async stepsFor(organizationId: string, kind: ApprovalKind, employeeId: string, days: number, tx?: Tx): Promise<ApprovalStepRow[]> {
    const policy = await this.db.approvalPolicy.findFirst({ where: { organizationId, kind }, tx });
    const wanted = (policy?.steps ?? []).filter((s) => (s.minDays ?? 0) <= days);
    if (!wanted.length) return DEFAULT_STEPS;
    const perm = permissionFor(kind);
    const chain = wanted.some((s) => s.approver === "SKIP_LEVEL") ? (await this.employees.contextFor(employeeId, tx)).managerChainIds ?? [] : [];
    const out: ApprovalStepRow[] = [];
    for (const s of wanted) {
      if (s.approver === "SKIP_LEVEL" && chain.length < 2) continue;
      if (s.approver === "ROLE") {
        const role = await this.db.role.findFirst({ where: { organizationId, key: s.roleKey ?? "" }, tx });
        if (!role || !role.permissions.includes(perm) || !(await this.db.userRoleAssignment.findFirst({ where: { roleId: role.id }, tx }))) continue;
      }
      out.push({ approver: s.approver, roleKey: s.approver === "ROLE" ? s.roleKey : null });
    }
    return out.length ? out : DEFAULT_STEPS;
  }

  /**
   * Whether the caller may decide the request's current step.
   * Manager step: anyone whose access covers the person (except through a role that decides a later step), or the person's named approver.
   * Skip-level step: the manager's manager. Role step: anyone holding the role over the person.
   */
  async canDecide(auth: AuthContext, kind: ApprovalKind, employeeId: string, flow: Flow, tx?: Tx): Promise<boolean> {
    const perm = permissionFor(kind);
    const step = flow.steps[flow.step] ?? DEFAULT_STEPS[0]!;
    const ctx = await this.employees.contextFor(employeeId, tx);
    if (step.approver === "SKIP_LEVEL") return !!auth.employeeId && ctx.managerChainIds?.[1] === auth.employeeId;
    if (step.approver === "ROLE") return can(toActor(auth), auth.grants.filter((g) => g.roleKey === step.roleKey), perm, ctx);
    if (NAMED_APPROVER_KINDS.includes(kind) && auth.employeeId) {
      const employee = await this.db.employee.findFirst({ where: { id: employeeId, organizationId: auth.organizationId }, tx });
      if (employee?.leaveApproverId === auth.employeeId) return true;
    }
    // Whoever holds a role that decides a later step cannot also pass this one on the strength of that role.
    const later = new Set(flow.steps.slice(flow.step + 1).filter((s) => s.approver === "ROLE").map((s) => s.roleKey));
    return can(toActor(auth), auth.grants.filter((g) => !later.has(g.roleKey)), perm, ctx);
  }

  /** Users to tell that a request is waiting at a step. */
  async approverUserIds(organizationId: string, kind: ApprovalKind, employeeId: string, flow: Flow): Promise<string[]> {
    const perm = permissionFor(kind);
    const step = flow.steps[flow.step] ?? DEFAULT_STEPS[0]!;
    const usersOf = async (employeeIds: (string | null | undefined)[]) => {
      const ids = employeeIds.filter((x): x is string => !!x);
      return ids.length ? (await this.db.user.findMany({ where: { organizationId, employeeId: { $in: ids } } })).map((u) => u.id) : [];
    };
    if (step.approver === "ROLE") {
      const role = await this.db.role.findFirst({ where: { organizationId, key: step.roleKey ?? "" } });
      return role ? (await this.db.userRoleAssignment.findMany({ where: { roleId: role.id } })).map((a) => a.userId) : [];
    }
    if (step.approver === "SKIP_LEVEL") return usersOf([(await this.employees.contextFor(employeeId)).managerChainIds?.[1]]);
    const employee = await this.db.employee.findFirst({ where: { id: employeeId, organizationId } });
    const manager = await this.db.employment.findFirst({ where: { employeeId, effectiveTo: null } });
    const direct = await usersOf([NAMED_APPROVER_KINDS.includes(kind) ? employee?.leaveApproverId : null, manager?.reportingManagerId]);
    if (direct.length) return direct;
    // Nobody above them: whoever holds the permission across the whole organization decides.
    const roles = (await this.db.role.findMany({ where: { organizationId } })).filter((r) => r.permissions.includes(perm));
    if (!roles.length) return [];
    return (await this.db.userRoleAssignment.findMany({ where: { roleId: { $in: roles.map((r) => r.id) }, scopeType: "ORGANIZATION" } })).map((a) => a.userId);
  }

  // ----------------------------------------------------------------- showing a chain

  async roleNames(organizationId: string): Promise<Map<string, string>> {
    return new Map((await this.db.role.findMany({ where: { organizationId } })).map((r) => [r.key, r.name]));
  }

  label(step: ApprovalStepRow, roleNames: Map<string, string>): string {
    return step.approver === "MANAGER" ? "Reporting manager" : step.approver === "SKIP_LEVEL" ? "Manager's manager" : (roleNames.get(step.roleKey ?? "") ?? step.roleKey ?? "Role");
  }

  progress(flow: Flow, roleNames: Map<string, string>): ApprovalProgressDto {
    const steps = flow.steps.length ? flow.steps : DEFAULT_STEPS;
    return {
      step: Math.min(flow.step ?? 0, steps.length - 1),
      steps: steps.map((s) => ({ label: this.label(s, roleNames) })),
      trail: (flow.trail ?? []).map((t) => ({ step: t.step, name: t.name, decision: t.decision, note: t.note, at: t.at.toISOString() })),
    };
  }
}