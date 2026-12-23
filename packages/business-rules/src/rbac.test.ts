import { describe, expect, it } from "vitest";
import { can, hasPermission, scopeKey, summarizeScope, validateGrantShape, type Grant } from "./rbac";

const actor = { userId: "u1", employeeId: "e-manager" };

const grant = (over: Partial<Grant> & Pick<Grant, "scopeType">): Grant => ({
  roleKey: "TEST",
  permissions: new Set(["employee:read"]),
  ...over,
});

describe("can()", () => {
  it("denies everything when the actor has no grants", () => {
    expect(can(actor, [], "employee:read", { centreId: "c1" })).toBe(false);
  });

  it("ORGANIZATION scope matches any resource", () => {
    const g = [grant({ scopeType: "ORGANIZATION" })];
    expect(can(actor, g, "employee:read", { centreId: "c9" })).toBe(true);
    expect(can(actor, g, "employee:read", {})).toBe(true);
  });

  it("does not grant a permission the role lacks, even in ORGANIZATION scope", () => {
    const g = [grant({ scopeType: "ORGANIZATION" })];
    expect(can(actor, g, "employee:read_compensation", {})).toBe(false);
  });

  it("CENTRE scope only matches its own centre", () => {
    const g = [grant({ scopeType: "CENTRE", centreId: "c1" })];
    expect(can(actor, g, "employee:read", { centreId: "c1" })).toBe(true);
    expect(can(actor, g, "employee:read", { centreId: "c2" })).toBe(false);
  });

  it("CENTRE scope cannot reach resources that carry no centre", () => {
    const g = [grant({ scopeType: "CENTRE", centreId: "c1" })];
    expect(can(actor, g, "employee:read", {})).toBe(false);
    expect(can(actor, g, "employee:read", { centreId: null })).toBe(false);
  });

  it("CENTRE scope with a missing centreId on the grant never matches", () => {
    const g = [grant({ scopeType: "CENTRE", centreId: null })];
    expect(can(actor, g, "employee:read", { centreId: null })).toBe(false);
  });

  it("LEGAL_ENTITY scope only matches its own entity", () => {
    const g = [grant({ scopeType: "LEGAL_ENTITY", legalEntityId: "le1" })];
    expect(can(actor, g, "employee:read", { legalEntityId: "le1" })).toBe(true);
    expect(can(actor, g, "employee:read", { legalEntityId: "le2" })).toBe(false);
  });

  it("TEAM scope matches when the actor is in the owner's manager chain", () => {
    const g = [grant({ scopeType: "TEAM" })];
    expect(can(actor, g, "employee:read", { managerChainIds: ["e-director", "e-manager"] })).toBe(true);
    expect(can(actor, g, "employee:read", { managerChainIds: ["e-other"] })).toBe(false);
    expect(can(actor, g, "employee:read", {})).toBe(false);
  });

  it("TEAM scope never matches an actor without an employee record", () => {
    const g = [grant({ scopeType: "TEAM" })];
    expect(can({ userId: "u2" }, g, "employee:read", { managerChainIds: ["undefined"] })).toBe(false);
  });

  it("SELF scope matches only the actor's own records", () => {
    const g = [grant({ scopeType: "SELF" })];
    expect(can(actor, g, "employee:read", { ownerEmployeeId: "e-manager" })).toBe(true);
    expect(can(actor, g, "employee:read", { ownerEmployeeId: "e-someone" })).toBe(false);
    expect(can({ userId: "u2" }, g, "employee:read", { ownerEmployeeId: null })).toBe(false);
  });

  it("combines grants: any matching grant is enough", () => {
    const g = [
      grant({ scopeType: "CENTRE", centreId: "c1" }),
      grant({ scopeType: "CENTRE", centreId: "c2" }),
    ];
    expect(can(actor, g, "employee:read", { centreId: "c2" })).toBe(true);
    expect(can(actor, g, "employee:read", { centreId: "c3" })).toBe(false);
  });

  it("does not let permission from one grant combine with scope from another", () => {
    const g = [
      grant({ scopeType: "ORGANIZATION", permissions: new Set(["employee:read"]) }),
      grant({ scopeType: "CENTRE", centreId: "c1", permissions: new Set(["employee:read_compensation"]) }),
    ];
    // compensation is only held for c1, not organization-wide
    expect(can(actor, g, "employee:read_compensation", { centreId: "c1" })).toBe(true);
    expect(can(actor, g, "employee:read_compensation", { centreId: "c2" })).toBe(false);
  });
});

describe("hasPermission()", () => {
  it("is true if any grant holds the permission", () => {
    expect(hasPermission([grant({ scopeType: "SELF" })], "employee:read")).toBe(true);
    expect(hasPermission([grant({ scopeType: "SELF" })], "audit:read")).toBe(false);
  });
});

describe("summarizeScope()", () => {
  it("reports none when permission is absent", () => {
    expect(summarizeScope([grant({ scopeType: "ORGANIZATION" })], "audit:read").none).toBe(true);
  });

  it("collects centres and de-duplicates", () => {
    const s = summarizeScope(
      [
        grant({ scopeType: "CENTRE", centreId: "c1" }),
        grant({ scopeType: "CENTRE", centreId: "c1" }),
        grant({ scopeType: "CENTRE", centreId: "c2" }),
        grant({ scopeType: "LEGAL_ENTITY", legalEntityId: "le1" }),
        grant({ scopeType: "TEAM" }),
        grant({ scopeType: "SELF" }),
      ],
      "employee:read",
    );
    expect(s).toEqual({
      organization: false,
      centreIds: ["c1", "c2"],
      legalEntityIds: ["le1"],
      team: true,
      self: true,
      none: false,
    });
  });

  it("ignores grants whose role lacks the permission", () => {
    const s = summarizeScope(
      [grant({ scopeType: "ORGANIZATION", permissions: new Set(["audit:read"]) })],
      "employee:read",
    );
    expect(s.organization).toBe(false);
    expect(s.none).toBe(true);
  });
});

describe("validateGrantShape() and scopeKey()", () => {
  it("accepts well-formed grants", () => {
    expect(validateGrantShape({ scopeType: "ORGANIZATION" })).toBeNull();
    expect(validateGrantShape({ scopeType: "CENTRE", centreId: "c1" })).toBeNull();
    expect(validateGrantShape({ scopeType: "LEGAL_ENTITY", legalEntityId: "le1" })).toBeNull();
  });

  it("rejects missing or extraneous identifiers", () => {
    expect(validateGrantShape({ scopeType: "CENTRE" })).not.toBeNull();
    expect(validateGrantShape({ scopeType: "LEGAL_ENTITY" })).not.toBeNull();
    expect(validateGrantShape({ scopeType: "ORGANIZATION", centreId: "c1" })).not.toBeNull();
    expect(validateGrantShape({ scopeType: "CENTRE", centreId: "c1", legalEntityId: "le1" })).not.toBeNull();
    expect(validateGrantShape({ scopeType: "SELF", legalEntityId: "le1" })).not.toBeNull();
  });

  it("builds distinct stable keys", () => {
    expect(scopeKey({ scopeType: "ORGANIZATION" })).toBe("ORGANIZATION");
    expect(scopeKey({ scopeType: "CENTRE", centreId: "c1" })).toBe("CENTRE:c1");
    expect(scopeKey({ scopeType: "LEGAL_ENTITY", legalEntityId: "le1" })).toBe("LEGAL_ENTITY:le1");
  });
});
