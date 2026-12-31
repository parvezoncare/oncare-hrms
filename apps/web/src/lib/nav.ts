import {
  Briefcase,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  CheckCheck,
  ClipboardList,
  FileText,
  Clock3,
  SlidersHorizontal,
  Scale,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  MapPin,
  Network,
  Workflow,
  DoorOpen,
  Hourglass,
  Mail,
  Receipt,
  Wallet,
  Banknote,
  FileSpreadsheet,
  Target,
  ClipboardCheck,
  CalendarClock,
  BookOpen,
  UserSearch,
  UserPlus,
  MessagesSquare,
  ListChecks,
  Package,
  LifeBuoy,
  BarChart3,
  ScrollText,
  Settings,
  ShieldCheck,
  UserRound,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { PermissionCode } from "@peopleos/shared-types";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Item is shown only to users holding this permission somewhere. The API still enforces it. */
  permission?: PermissionCode;
  /** Shown when the user holds any one of these (use instead of permission). */
  anyOf?: PermissionCode[];
  keywords?: string[];
  /** Highlight only on this exact path (a parent page whose children have their own entries). */
  exact?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  { label: "Overview", items: [{ label: "Dashboard", href: "/", icon: LayoutDashboard }] },
  {
    label: "People",
    items: [
      { label: "Employees", href: "/employees", icon: UserRound, permission: "employee:read", keywords: ["staff", "directory", "hr", "onboarding", "add employee", "import"], exact: true },
      { label: "Probation", href: "/employees/probation", icon: Hourglass, permission: "employee:update", keywords: ["confirmation", "confirm", "new joiners", "extend probation"] },
      { label: "New joiners", href: "/joining", icon: UserPlus, permission: "joining:manage", keywords: ["joining form", "onboarding form", "offer letter", "documents", "pre joining", "add employee"] },
      { label: "Exits", href: "/exits", icon: DoorOpen, permission: "employee:archive", keywords: ["resignation", "termination", "full and final", "relieving", "notice period", "offboarding"] },
      { label: "Org chart", href: "/employees/chart", icon: Network, permission: "employee:read", keywords: ["hierarchy", "reporting", "manager", "tree", "team"] },
    ],
  },
  {
    label: "Attendance",
    items: [
      { label: "My attendance", href: "/attendance", icon: CalendarCheck, permission: "attendance:punch", keywords: ["punch", "check in", "check out", "clock", "present", "absent"], exact: true },
      { label: "Team attendance", href: "/attendance/team", icon: UsersRound, permission: "attendance:read", keywords: ["roster", "daily", "who is in", "late", "mark attendance", "regularize"] },
      { label: "Shifts", href: "/attendance/shifts", icon: Clock3, permission: "shift:manage", keywords: ["timings", "night shift", "hours"] },
      { label: "Roster", href: "/attendance/roster", icon: ClipboardList, permission: "shift:manage", keywords: ["schedule", "weekly plan", "duty", "off day"] },
      { label: "Holidays", href: "/holidays", icon: CalendarDays, permission: "holiday:read", keywords: ["festival", "calendar", "off", "public holiday"] },
    ],
  },
  {
    label: "Leave",
    items: [
      { label: "My leave", href: "/leave", icon: CalendarRange, permission: "leave:apply", keywords: ["apply", "balance", "casual", "sick", "vacation", "time off"], exact: true },
      { label: "My resignation", href: "/exit", icon: DoorOpen, permission: "leave:apply", keywords: ["resign", "notice", "leaving", "quit"] },
      { label: "Approvals", href: "/approvals", icon: CheckCheck, anyOf: ["leave:approve", "attendance:approve", "expense:approve"], keywords: ["approve", "reject", "requests", "inbox", "regularize"] },
      { label: "Leave balances", href: "/leave/balances", icon: Scale, permission: "leave:manage", keywords: ["adjust", "opening balance", "credit"] },
      { label: "Leave types", href: "/leave/types", icon: CalendarRange, permission: "leave:manage", keywords: ["policy", "quota", "accrual", "carry forward"] },
    ],
  },
  {
    label: "Expenses",
    items: [
      { label: "My expenses", href: "/expenses", icon: Receipt, permission: "expense:claim", keywords: ["reimbursement", "claim", "bill", "receipt", "travel", "food"], exact: true },
      { label: "Pay claims", href: "/expenses/manage", icon: Wallet, permission: "expense:manage", keywords: ["finance", "reimburse", "paid", "payment", "all claims"] },
      { label: "Expense categories", href: "/admin/expense-categories", icon: Receipt, permission: "expense:manage", keywords: ["limit", "cap", "receipt required", "types"] },
    ],
  },
  {
    label: "Payroll",
    items: [
      { label: "My payslips", href: "/payroll", icon: Banknote, permission: "payroll:view", keywords: ["salary", "pay slip", "payslip", "net pay", "pf", "deductions"], exact: true },
      { label: "Salaries", href: "/payroll/salaries", icon: Wallet, permission: "payroll:manage", keywords: ["ctc", "basic", "hra", "structure", "compensation", "pay"] },
      { label: "Payroll runs", href: "/payroll/runs", icon: FileSpreadsheet, permission: "payroll:manage", keywords: ["run payroll", "process", "month end", "finalize", "pf", "esi", "professional tax", "lop"] },
    ],
  },
  {
    label: "Performance",
    items: [
      { label: "My reviews", href: "/performance", icon: Target, permission: "performance:participate", keywords: ["goals", "kra", "appraisal", "self review", "rating", "okr"], exact: true },
      { label: "Team reviews", href: "/performance/team", icon: ClipboardCheck, permission: "performance:review", keywords: ["rate", "appraisal", "manager review", "my team"] },
      { label: "Review cycles", href: "/performance/cycles", icon: CalendarClock, permission: "performance:manage", keywords: ["appraisal cycle", "launch", "release results", "annual review"] },
    ],
  },
  {
    label: "Recruitment",
    items: [
      { label: "Job openings", href: "/recruitment", icon: UserSearch, permission: "recruitment:read", keywords: ["hiring", "vacancy", "candidates", "applicants", "pipeline", "offer", "jobs"], exact: true },
      { label: "Hiring requests", href: "/recruitment/requests", icon: ClipboardList, anyOf: ["recruitment:request", "recruitment:approve", "recruitment:approve_final"], keywords: ["new hire", "vacancy request", "headcount", "approve hiring"] },
      { label: "My interviews", href: "/recruitment/interviews", icon: MessagesSquare, permission: "recruitment:interview", keywords: ["feedback", "interviewer", "candidate rating"] },
    ],
  },
  {
    label: "Onboarding",
    items: [
      { label: "My onboarding", href: "/onboarding", icon: ListChecks, permission: "onboarding:participate", keywords: ["checklist", "new joiner", "tasks", "welcome"], exact: true },
      { label: "All onboarding", href: "/onboarding/all", icon: UsersRound, permission: "onboarding:manage", keywords: ["new joiners", "progress", "start onboarding"] },
      { label: "Checklists", href: "/onboarding/templates", icon: ClipboardList, permission: "onboarding:manage", keywords: ["template", "onboarding tasks"] },
    ],
  },
  {
    label: "Assets",
    items: [
      { label: "My assets", href: "/assets/mine", icon: Package, permission: "onboarding:participate", keywords: ["laptop", "phone", "id card", "uniform", "equipment"] },
      { label: "Asset register", href: "/assets", icon: Package, permission: "asset:manage", keywords: ["inventory", "assign", "return", "laptop", "serial"], exact: true },
    ],
  },
  {
    label: "Helpdesk",
    items: [
      { label: "My tickets", href: "/helpdesk", icon: LifeBuoy, permission: "helpdesk:raise", keywords: ["support", "raise ticket", "query", "problem", "issue"], exact: true },
      { label: "Ticket queue", href: "/helpdesk/queue", icon: ListChecks, permission: "helpdesk:manage", keywords: ["agent", "overdue", "assign", "resolve"] },
    ],
  },
  {
    label: "Reports",
    items: [{ label: "Reports", href: "/reports", icon: BarChart3, permission: "report:read", keywords: ["headcount", "attrition", "payroll cost", "leave report", "download", "csv", "analytics"] }],
  },
  {
    label: "Policies",
    items: [{ label: "Policies", href: "/policies", icon: BookOpen, permission: "policy:read", keywords: ["code of conduct", "leave policy", "posh", "whistle blower", "acceptance", "handbook"] }],
  },
  {
    label: "Background verification",
    items: [{ label: "Background verification", href: "/bgv", icon: ShieldCheck, permission: "bgv:verify", keywords: ["bgv", "pan", "aadhaar", "police verification", "reference check", "consent"] }],
  },
  {
    label: "Organization",
    items: [
      { label: "Company profile", href: "/organization", icon: Settings, permission: "organization:read", keywords: ["settings", "branding", "pan", "tan", "gst", "company"], exact: true },
      { label: "Centres", href: "/organization/centres", icon: MapPin, permission: "centre:read", keywords: ["branch", "office", "hospital", "head office", "location"] },
      { label: "Departments", href: "/organization/departments", icon: GitBranch, permission: "department:read" },
      { label: "Posts", href: "/organization/designations", icon: Briefcase, permission: "designation:read", keywords: ["designations", "titles", "grades", "roles"] },
    ],
  },
  {
    label: "Administration",
    items: [
      { label: "Users", href: "/admin/users", icon: Users, permission: "user:read", keywords: ["accounts", "access"] },
      { label: "Roles & permissions", href: "/admin/roles", icon: KeyRound, permission: "role:read", keywords: ["rbac"] },
      { label: "Custom fields", href: "/admin/custom-fields", icon: SlidersHorizontal, permission: "custom_field:manage", keywords: ["extra fields", "employee fields", "form"] },
      { label: "Document types", href: "/admin/document-types", icon: FileText, permission: "document:manage", keywords: ["documents", "mandatory documents", "certificates"] },
      { label: "Letter templates", href: "/admin/letter-templates", icon: Mail, permission: "organization:manage", keywords: ["offer letter", "appointment", "experience", "relieving", "confirmation letter"] },
      { label: "Approval flows", href: "/admin/approval-flows", icon: Workflow, permission: "organization:manage", keywords: ["approval", "chain", "levels", "workflow", "approver", "multi level"] },
      { label: "Audit log", href: "/admin/audit-log", icon: ScrollText, permission: "audit:read", keywords: ["history", "activity"] },
    ],
  },
  {
    label: "Account",
    items: [{ label: "Security", href: "/account/security", icon: ShieldCheck, keywords: ["password", "mfa", "2fa", "sessions"] }],
  },
];

export const ALL_NAV_ITEMS: NavItem[] = NAV.flatMap((g) => g.items);

export function isActivePath(pathname: string, item: Pick<NavItem, "href" | "exact">): boolean {
  if (item.href === "/" || item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/** Breadcrumb trail derived from the nav tree, so every page gets consistent crumbs. */
export function breadcrumbsFor(pathname: string): { label: string; href?: string }[] {
  if (pathname === "/") return [{ label: "Dashboard" }];
  const hit = ALL_NAV_ITEMS.filter((i) => i.href !== "/" && isActivePath(pathname, i)).sort((a, b) => b.href.length - a.href.length)[0];
  if (!hit) return [{ label: "Dashboard", href: "/" }];
  const group = NAV.find((g) => g.items.includes(hit));
  return [{ label: "Dashboard", href: "/" }, ...(group && group.label !== "Overview" ? [{ label: group.label }] : []), { label: hit.label }];
}
