import { CentreType, ClientType, EmployeeStatus, EmploymentType, LoginFailureReason, ScopeType, UserStatus } from "@peopleos/database";
import {
  CENTRE_TYPES,
  CLIENT_TYPES,  EMPLOYEE_STATUSES,
  EMPLOYMENT_TYPES,
  LOGIN_FAILURE_REASONS,
  PERMISSIONS,
  ROLE_KEYS,
  SCOPE_TYPES,
  SYSTEM_ROLES,
  USER_STATUSES,
  isPermissionCode,
} from "@peopleos/shared-types";
import { validateGrantShape as rulesShape } from "@peopleos/business-rules";
import { validateGrantShape as validationShape } from "@peopleos/validation";

/** Guards against the shared enum lists and the database enums drifting apart. */
describe("shared types match the database schema", () => {
  const sorted = (o: object) => Object.keys(o).sort();
  it.each([
    ["UserStatus", UserStatus, USER_STATUSES],
    ["EmployeeStatus", EmployeeStatus, EMPLOYEE_STATUSES],
    ["EmploymentType", EmploymentType, EMPLOYMENT_TYPES],
    ["ClientType", ClientType, CLIENT_TYPES],
    ["CentreType", CentreType, CENTRE_TYPES],
    ["ScopeType", ScopeType, SCOPE_TYPES],
    ["LoginFailureReason", LoginFailureReason, LOGIN_FAILURE_REASONS],
  ])("%s", (_name, prismaEnum, shared) => {
    expect(sorted(prismaEnum)).toEqual([...shared].sort());
  });
});

describe("permission catalog", () => {
  it("has unique, well-formed codes", () => {
    const codes = PERMISSIONS.map((p) => p.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c).toMatch(/^[a-z_]+:[a-z_]+$/);
  });
  it("only references catalogued permissions in system roles", () => {
    for (const role of SYSTEM_ROLES) for (const p of role.permissions) expect(isPermissionCode(p)).toBe(true);
  });
  it("defines exactly the documented role keys", () => {
    expect(SYSTEM_ROLES.map((r) => r.key).sort()).toEqual([...ROLE_KEYS].sort());
  });
  it("keeps compensation and identity data away from read-only and operational roles", () => {
    const holders = (code: string) => SYSTEM_ROLES.filter((r) => (r.permissions as readonly string[]).includes(code)).map((r) => r.key);
    expect(holders("employee:read_compensation").sort()).toEqual(["FINANCE_ADMIN", "SUPER_ADMIN"]);
    expect(holders("employee:read_sensitive").sort()).toEqual(["HR_ADMIN", "SUPER_ADMIN"]);
    expect(holders("audit:read")).toEqual(expect.arrayContaining(["AUDITOR", "SUPER_ADMIN"]));
  });
});

describe("grant shape rules agree across packages", () => {
  const cases = [
    { scopeType: "ORGANIZATION" },
    { scopeType: "ORGANIZATION", centreId: "c" },
    { scopeType: "CENTRE" },
    { scopeType: "CENTRE", centreId: "c" },
    { scopeType: "CENTRE", centreId: "c", legalEntityId: "l" },
    { scopeType: "LEGAL_ENTITY" },
    { scopeType: "LEGAL_ENTITY", legalEntityId: "l" },
    { scopeType: "TEAM" },
    { scopeType: "SELF", legalEntityId: "l" },
  ] as const;
  it.each(cases)("%j", (c) => {
    expect(validationShape(c)).toEqual(rulesShape(c));
  });
});
