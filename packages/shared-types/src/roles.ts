import { ALL_PERMISSION_CODES, type PermissionCode } from "./permissions";

export const ROLE_KEYS = [
  "SUPER_ADMIN",
  "HR_ADMIN",
  "HR_EXECUTIVE",
  "FINANCE_ADMIN",
  "CENTRE_MANAGER",
  "REPORTING_MANAGER",
  "EMPLOYEE",
  "RECRUITER",
  "AUDITOR",
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

/**
 * Where a role assignment applies.
 * - ORGANIZATION: every record in the organization
 * - LEGAL_ENTITY: records belonging to one legal entity
 * - CENTRE: records belonging to one centre
 * - TEAM: the holder's direct and indirect reports (resolved from reporting lines)
 * - SELF: only the holder's own records
 */
export const SCOPE_TYPES = ["ORGANIZATION", "LEGAL_ENTITY", "CENTRE", "TEAM", "SELF"] as const;
export type ScopeType = (typeof SCOPE_TYPES)[number];

export interface SystemRoleDefinition {
  key: RoleKey;
  name: string;
  description: string;
  /** Scope that is suggested when assigning this role in the UI. */
  defaultScope: ScopeType;
  permissions: readonly PermissionCode[];
}

const ORG_READ: PermissionCode[] = [
  "organization:read",
  "legal_entity:read",
  "centre:read",
  "department:read",
  "designation:read",
];

/**
 * Default permission sets for the built-in roles. These are seeded once; after that the
 * database is authoritative, so administrators can adjust them without a deploy.
 * Later phases extend these lists as modules are added.
 */
export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  {
    key: "SUPER_ADMIN",
    name: "Super Admin",
    description: "Full control of the organization, including security and role management.",
    defaultScope: "ORGANIZATION",
    permissions: ALL_PERMISSION_CODES,
  },
  {
    key: "HR_ADMIN",
    name: "HR Admin",
    description: "Manages organization structure, employees and user access.",
    defaultScope: "ORGANIZATION",
    permissions: [
      ...ORG_READ,
      "organization:manage",
      "legal_entity:manage",
      "centre:manage",
      "department:manage",
      "designation:manage",
      "employee:read",
      "employee:create",
      "employee:update",
      "employee:archive",
      "employee:read_sensitive",
      "attendance:punch",
      "attendance:read",
      "attendance:manage",
      "attendance:approve",
      "shift:manage",
      "document:read",
      "document:upload",
      "document:verify",
      "document:manage",
      "custom_field:manage",
      "leave:apply",
      "leave:read",
      "leave:approve",
      "leave:manage",
      "expense:claim",
      "expense:approve",
      "expense:manage",
      "payroll:view",
      "performance:participate", "onboarding:participate", "helpdesk:raise",
      "performance:review",
      "performance:manage",
      "recruitment:read",
      "recruitment:manage",
      "recruitment:interview",
      "recruitment:request",
      "recruitment:approve",
      "onboarding:manage",
      "asset:manage",
      "helpdesk:manage",
      "report:read",
      "holiday:read",
      "holiday:manage",
      "policy:read",
      "policy:manage",
      "bgv:read",
      "bgv:verify",
      "joining:manage",
      "user:read",
      "user:manage",
      "role:read",
    ],
  },
  {
    key: "HR_EXECUTIVE",
    name: "HR Executive",
    description: "Day-to-day HR operations for the assigned scope.",
    defaultScope: "CENTRE",
    // User-account administration is organization-wide, so it is not part of a centre-scoped role.
    permissions: [...ORG_READ, "employee:read", "employee:create", "employee:update", "attendance:punch", "attendance:read", "attendance:manage", "attendance:approve", "shift:manage", "document:read", "document:upload", "document:verify", "leave:apply", "leave:read", "leave:approve", "expense:claim", "payroll:view", "performance:participate", "onboarding:participate", "helpdesk:raise", "performance:review", "recruitment:read", "recruitment:interview", "recruitment:request", "onboarding:manage", "helpdesk:manage", "holiday:read", "policy:read", "bgv:read", "bgv:verify", "joining:manage"],
  },
  {
    key: "FINANCE_ADMIN",
    name: "Finance Admin",
    description: "Payroll and finance operations. Can view compensation.",
    defaultScope: "ORGANIZATION",
    permissions: [...ORG_READ, "employee:read", "employee:read_compensation", "attendance:read", "leave:read", "expense:claim", "expense:approve", "expense:manage", "payroll:view", "payroll:manage", "performance:participate", "onboarding:participate", "helpdesk:raise", "report:read", "holiday:read", "policy:read"],
  },
  {
    key: "CENTRE_MANAGER",
    name: "Centre Manager",
    description: "Manages people operations for a single centre.",
    defaultScope: "CENTRE",
    permissions: [...ORG_READ, "employee:read", "attendance:punch", "attendance:read", "attendance:manage", "attendance:approve", "shift:manage", "document:read", "leave:apply", "leave:read", "leave:approve", "expense:claim", "expense:approve", "payroll:view", "performance:participate", "onboarding:participate", "helpdesk:raise", "performance:review", "recruitment:interview", "recruitment:request", "holiday:read", "policy:read"],
  },
  {
    key: "REPORTING_MANAGER",
    name: "Reporting Manager",
    description: "Views and approves requests for their reporting team.",
    defaultScope: "TEAM",
    permissions: ["employee:read", "attendance:read", "attendance:approve", "leave:read", "leave:approve", "expense:approve", "payroll:view", "performance:participate", "onboarding:participate", "helpdesk:raise", "performance:review", "recruitment:interview", "recruitment:request", "holiday:read", "policy:read"],
  },
  {
    key: "EMPLOYEE",
    name: "Employee",
    description: "Self-service access to own profile and requests.",
    defaultScope: "SELF",
    permissions: ["employee:read", "attendance:punch", "document:read", "document:upload", "leave:apply", "expense:claim", "payroll:view", "performance:participate", "onboarding:participate", "helpdesk:raise", "holiday:read", "policy:read", "bgv:read", "bgv:submit"],
  },
  {
    key: "RECRUITER",
    name: "Recruiter",
    description: "Manages job openings and candidates.",
    defaultScope: "ORGANIZATION",
    permissions: [...ORG_READ, "recruitment:read", "recruitment:manage", "holiday:read", "policy:read"],
  },
  {
    key: "AUDITOR",
    name: "Auditor",
    description: "Read-only access to records and the audit log. Cannot see compensation or identity numbers.",
    defaultScope: "ORGANIZATION",
    permissions: [
      ...ORG_READ,
      "employee:read",
      "attendance:read",
      "leave:read",
      "holiday:read",
      "policy:read",
      "user:read",
      "role:read",
      "audit:read",
    ],
  },
];
