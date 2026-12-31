/**
 * Permission catalog.
 *
 * Single source of truth for every permission code in PeopleOS. The API seeds the
 * `Permission` table from this catalog, and guards reference codes from here, so a
 * typo in a guard fails at compile time.
 *
 * Naming: `<resource>:<action>`. Later phases append their modules (attendance,
 * leave, payroll, ...). Codes are never renamed once released, because roles in the
 * database reference them.
 */
export const PERMISSION_CATALOG = {
  organization: {
    "organization:read": "View company profile and organization structure",
    "organization:manage": "Edit company profile, branding and global settings",
  },
  legal_entity: {
    "legal_entity:read": "View legal entities",
    "legal_entity:manage": "Create, edit and deactivate legal entities",
  },
  centre: {
    "centre:read": "View centres",
    "centre:manage": "Create, edit and deactivate centres",
  },
  department: {
    "department:read": "View departments",
    "department:manage": "Create, edit and deactivate departments",
  },
  designation: {
    "designation:read": "View designations",
    "designation:manage": "Create, edit and deactivate designations",
  },
  employee: {
    "employee:read": "View employee directory and basic profiles",
    "employee:create": "Create employee records",
    "employee:update": "Edit employee records",
    "employee:archive": "Archive employee records",
    "employee:read_sensitive": "View PAN, Aadhaar, bank and other identity details",
    "employee:read_compensation": "View salary and compensation details",
  },
  attendance: {
    "attendance:punch": "Punch in and out for yourself",
    "attendance:read": "View attendance records",
    "attendance:manage": "Mark or correct attendance for other people",
    "attendance:approve": "Approve or reject attendance correction requests",
  },
  leave: {
    "leave:apply": "Apply for leave and see your own balances",
    "leave:read": "View other people's leave requests and balances",
    "leave:approve": "Approve or reject leave requests",
    "leave:manage": "Set up leave types, adjust balances and cancel approved leave",
  },
  expense: {
    "expense:claim": "Claim expenses for yourself",
    "expense:approve": "Approve or reject expense claims",
    "expense:manage": "Set up expense categories and mark claims as paid",
  },
  payroll: {
    "payroll:view": "See your own payslips",
    "payroll:manage": "Set salaries, run payroll and see everyone's pay",
  },
  performance: {
    "performance:participate": "Set your own goals and write your self review",
    "performance:review": "Review the people who report to you",
    "performance:manage": "Run review cycles, see every review and release results",
  },
  recruitment: {
    "recruitment:read": "View job openings and candidates",
    "recruitment:manage": "Create job openings, add candidates, move them through hiring, make offers and hire",
    "recruitment:interview": "See the interviews you are asked to take and give feedback",
    "recruitment:request": "Ask for a new hire under you (needs HR and Super Admin approval)",
    "recruitment:approve": "Give the HR approval to a manager's hiring request",
    "recruitment:approve_final": "Give the final (Super Admin) approval to a hiring request",
  },
  onboarding: {
    "onboarding:participate": "Do your own onboarding tasks, and those given to you as a manager",
    "onboarding:manage": "Set up onboarding checklists, start them and tick off any task",
  },
  asset: {
    "asset:manage": "Keep the asset register and give assets to people",
  },
  helpdesk: {
    "helpdesk:raise": "Raise helpdesk tickets and follow your own",
    "helpdesk:manage": "Work on every helpdesk ticket: assign, reply and resolve",
  },
  report: {
    "report:read": "Open and download HR reports",
  },
  document: {
    "document:read": "View employee documents",
    "document:upload": "Upload documents for yourself, or for people you manage",
    "document:verify": "Verify or reject uploaded documents",
    "document:manage": "Set up document types and delete any document",
  },
  custom_field: {
    "custom_field:manage": "Create and edit custom employee fields",
  },
  shift: {
    "shift:manage": "Create shifts, assign default shifts and plan rosters",
  },
  holiday: {
    "holiday:read": "View the holiday calendar",
    "holiday:manage": "Create, edit and delete holidays",
  },
  policy: {
    "policy:read": "Read company policies and accept the mandatory ones",
    "policy:manage": "Create, edit and publish company policies, and see who has accepted them",
  },
  joining: {
    "joining:manage": "Send joining forms to new joiners, check their documents and create their employee record",
  },
  bgv: {
    "bgv:read": "View your own background verification record, and its items",
    "bgv:submit": "Give consent and submit your own background verification items",
    "bgv:verify": "See every employee's background verification progress, and verify, reject or waive items",
  },
  user: {
    "user:read": "View user accounts and login history",
    "user:manage": "Create, disable and unlock user accounts",
  },
  role: {
    "role:read": "View roles and permission assignments",
    "role:manage": "Create roles and assign them to users",
  },
  audit: {
    "audit:read": "View the audit log",
  },
  security: {
    "session:revoke_any": "Revoke sessions belonging to other users",
  },
} as const;

type Catalog = typeof PERMISSION_CATALOG;
export type PermissionModule = keyof Catalog;
export type PermissionCode = {
  [M in PermissionModule]: keyof Catalog[M];
}[PermissionModule] &
  string;

export interface PermissionDefinition {
  code: PermissionCode;
  module: PermissionModule;
  description: string;
}

export const PERMISSIONS: readonly PermissionDefinition[] = (
  Object.entries(PERMISSION_CATALOG) as [PermissionModule, Record<string, string>][]
).flatMap(([module, perms]) =>
  Object.entries(perms).map(([code, description]) => ({
    code: code as PermissionCode,
    module,
    description,
  })),
);

export const ALL_PERMISSION_CODES: readonly PermissionCode[] = PERMISSIONS.map((p) => p.code);

const CODE_SET: ReadonlySet<string> = new Set(ALL_PERMISSION_CODES);

export function isPermissionCode(value: string): value is PermissionCode {
  return CODE_SET.has(value);
}

/**
 * Convenience map so call sites read `P.EMPLOYEE_READ` instead of repeating strings.
 * Keys are derived from the code: `employee:read_sensitive` -> `EMPLOYEE_READ_SENSITIVE`.
 */
export const P = Object.fromEntries(
  ALL_PERMISSION_CODES.map((code) => [code.replace(":", "_").toUpperCase(), code]),
) as { [C in PermissionCode as Uppercase<Replace<C, ":", "_">>]: C };

type Replace<S extends string, From extends string, To extends string> = S extends `${infer A}${From}${infer B}`
  ? `${A}${To}${B}`
  : S;
