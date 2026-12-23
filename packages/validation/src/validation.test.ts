import { describe, expect, it } from "vitest";
import {
  centreInputSchema,
  changePasswordSchema,
  codeSchema,
  grantInputSchema,
  legalEntityInputSchema,
  loginSchema,
  passwordSchema,
} from "./index";

const uuid = "0190a5d2-7b1c-7cc0-8f4e-3b2f5a1d9e10";

describe("passwordSchema", () => {
  it.each([
    ["Sh0rt!1", false], // 7 characters
    ["Sh0rt!12", true], // exactly 8 characters is enough
    ["alllowercase123!", false],
    ["ALLUPPERCASE123!", false],
    ["NoNumbersHere!!", false],
    ["NoSymbolsHere123", false],
    ["Str0ng&LongEnough", true],
  ])("%s -> %s", (pw, ok) => {
    expect(passwordSchema.safeParse(pw).success).toBe(ok);
  });
});

describe("loginSchema", () => {
  it("normalises email and defaults client type", () => {
    const r = loginSchema.parse({ email: "  Admin@Example.COM ", password: "x" });
    expect(r.email).toBe("admin@example.com");
    expect(r.clientType).toBe("WEB");
  });
  it("rejects an invalid email", () => {
    expect(loginSchema.safeParse({ email: "nope", password: "x" }).success).toBe(false);
  });
});

describe("changePasswordSchema", () => {
  it("rejects reuse of the current password", () => {
    const r = changePasswordSchema.safeParse({ currentPassword: "Str0ng&LongEnough", newPassword: "Str0ng&LongEnough" });
    expect(r.success).toBe(false);
  });
});

describe("codeSchema", () => {
  it("upper-cases codes", () => expect(codeSchema.parse("blr-01")).toBe("BLR-01"));
  it("rejects spaces", () => expect(codeSchema.safeParse("a b").success).toBe(false));
});

describe("legalEntityInputSchema", () => {
  const base = { code: "acme", name: "Acme", legalName: "Acme Pvt Ltd" };
  it("accepts valid PAN/TAN/GSTIN and normalises case", () => {
    const r = legalEntityInputSchema.parse({ ...base, pan: "abcde1234f", tan: "ABCD12345E", gstin: "29ABCDE1234F1Z5" });
    expect(r.pan).toBe("ABCDE1234F");
  });
  it("treats empty strings as null", () => {
    const r = legalEntityInputSchema.parse({ ...base, pan: "", city: "" });
    expect(r.pan).toBeNull();
    expect(r.city).toBeNull();
  });
  it("rejects malformed PAN", () => {
    expect(legalEntityInputSchema.safeParse({ ...base, pan: "12345ABCDE" }).success).toBe(false);
  });
});

describe("centreInputSchema", () => {
  it("does not need a legal entity (Oncare is one company) and defaults to a hospital", () => {
    const r = centreInputSchema.parse({ code: "BLR", name: "Bengaluru" });
    expect(r.legalEntityId).toBeUndefined();
    expect(r.type).toBe("HOSPITAL");
  });
  it("still rejects a malformed legal entity id when one is given", () => {
    expect(centreInputSchema.safeParse({ code: "BLR", name: "Bengaluru", legalEntityId: "nope" }).success).toBe(false);
  });
  it("accepts the head office type and rejects unknown types", () => {
    expect(centreInputSchema.parse({ code: "HO", name: "Head Office", type: "HEAD_OFFICE" }).type).toBe("HEAD_OFFICE");
    expect(centreInputSchema.safeParse({ code: "X1", name: "X", type: "STORE" }).success).toBe(false);
  });
  it("validates PIN codes", () => {
    const base = { code: "BLR", name: "Bengaluru", legalEntityId: uuid };
    expect(centreInputSchema.safeParse({ ...base, postalCode: "560001" }).success).toBe(true);
    expect(centreInputSchema.safeParse({ ...base, postalCode: "060001" }).success).toBe(false);
  });
});

describe("grantInputSchema", () => {
  it("requires centreId for CENTRE scope", () => {
    expect(grantInputSchema.safeParse({ roleId: uuid, scopeType: "CENTRE" }).success).toBe(false);
    expect(grantInputSchema.safeParse({ roleId: uuid, scopeType: "CENTRE", centreId: uuid }).success).toBe(true);
  });
  it("rejects identifiers on ORGANIZATION scope", () => {
    expect(grantInputSchema.safeParse({ roleId: uuid, scopeType: "ORGANIZATION", centreId: uuid }).success).toBe(false);
  });
});
