import { describe, expect, it } from "vitest";
import {
  aadhaarSchema,
  ageOn,
  employeeCreateSchema,
  employeeTransferSchema,
  employeeUpdateSchema,
  ifscSchema,
  mobileSchema,
  panSchema,
  verhoeffCheckDigit,
  verhoeffValid,
} from "./index";

const id = "0190a5d2-7b1c-7cc0-8f4e-3b2f5a1d9e10";
const base = {
  firstName: "Asha",
  lastName: "Verma",
  gender: "FEMALE",
  dateOfBirth: "1995-04-12",
  mobile: "98765 43210",
  dateOfJoining: "2025-06-01",
  centreId: id,
  departmentId: id,
  designationId: id,
  employmentType: "FULL_TIME",
};

describe("Verhoeff checksum", () => {
  it("matches the classic worked example (236 + check digit 3)", () => {
    expect(verhoeffCheckDigit("236")).toBe(3);
    expect(verhoeffValid("2363")).toBe(true);
    expect(verhoeffValid("2364")).toBe(false);
  });
  it("detects every single-digit error and adjacent transpositions in a generated number", () => {
    const body = "23412341234";
    const num = body + verhoeffCheckDigit(body);
    expect(verhoeffValid(num)).toBe(true);
    for (let i = 0; i < num.length; i++) {
      const wrong = (Number(num[i]) + 1) % 10;
      expect(verhoeffValid(num.slice(0, i) + wrong + num.slice(i + 1))).toBe(false);
    }
    for (let i = 0; i < num.length - 1; i++) {
      if (num[i] === num[i + 1]) continue;
      const swapped = num.slice(0, i) + num[i + 1] + num[i] + num.slice(i + 2);
      expect(verhoeffValid(swapped)).toBe(false);
    }
  });
});

describe("identity field rules", () => {
  const aadhaar = (() => {
    const b = "23412341234";
    return b + verhoeffCheckDigit(b);
  })();

  it("accepts a valid Aadhaar with spaces and rejects a bad checksum or leading 0/1", () => {
    expect(aadhaarSchema.parse(`${aadhaar.slice(0, 4)} ${aadhaar.slice(4, 8)} ${aadhaar.slice(8)}`)).toBe(aadhaar);
    expect(aadhaarSchema.safeParse(aadhaar.slice(0, 11) + ((Number(aadhaar[11]) + 1) % 10)).success).toBe(false);
    expect(aadhaarSchema.safeParse("123412341234").success).toBe(false);
    expect(aadhaarSchema.safeParse("2341234").success).toBe(false);
  });
  it("normalises mobile numbers and rejects invalid ones", () => {
    expect(mobileSchema.parse("+91 98765-43210")).toBe("9876543210");
    expect(mobileSchema.parse("09876543210")).toBe("9876543210");
    expect(mobileSchema.safeParse("1234567890").success).toBe(false);
    expect(mobileSchema.safeParse("98765").success).toBe(false);
  });
  it("validates PAN and IFSC and upper-cases them", () => {
    expect(panSchema.parse(" abcde1234f ")).toBe("ABCDE1234F");
    expect(panSchema.safeParse("ABCDE12345").success).toBe(false);
    expect(ifscSchema.parse("sbin0001234")).toBe("SBIN0001234");
    expect(ifscSchema.safeParse("SBIN1001234").success).toBe(false);
  });
});

describe("age", () => {
  it("counts completed years", () => {
    const on = new Date("2026-04-11T00:00:00Z");
    expect(ageOn("2008-04-12", on)).toBe(17);
    expect(ageOn("2008-04-11", on)).toBe(18);
  });
});

describe("employeeCreateSchema", () => {
  it("accepts the mandatory details only and normalises them", () => {
    const r = employeeCreateSchema.parse(base);
    expect(r.mobile).toBe("9876543210");
    expect(r.workEmail).toBeNull();
    expect(r.pan).toBeNull();
    expect(r.reportingManagerId).toBeNull();
  });
  it.each(["firstName", "lastName", "gender", "dateOfBirth", "mobile", "dateOfJoining", "centreId", "departmentId", "designationId", "employmentType"])("requires %s", (field) => {
    const { [field]: _omit, ...rest } = base as Record<string, unknown>;
    const r = employeeCreateSchema.safeParse(rest);
    expect(r.success).toBe(false);
  });
  it("rejects employees under 18 and joining before birth", () => {
    expect(employeeCreateSchema.safeParse({ ...base, dateOfBirth: new Date(Date.now() - 16 * 365 * 86400000).toISOString().slice(0, 10) }).success).toBe(false);
    expect(employeeCreateSchema.safeParse({ ...base, dateOfJoining: "1990-01-01" }).success).toBe(false);
  });
  it("rejects impossible dates", () => {
    expect(employeeCreateSchema.safeParse({ ...base, dateOfBirth: "1995-02-30" }).success).toBe(false);
  });
  it("treats blank optional fields as null", () => {
    const r = employeeCreateSchema.parse({ ...base, workEmail: "", pan: "", bankIfsc: "", bankAccountNumber: "", probationEndDate: "" });
    expect(r.workEmail).toBeNull();
    expect(r.probationEndDate).toBeNull();
  });
  it("requires emergency contact and bank details to be complete when started", () => {
    expect(employeeCreateSchema.safeParse({ ...base, emergencyContactName: "Ravi" }).success).toBe(false);
    expect(employeeCreateSchema.safeParse({ ...base, emergencyContactName: "Ravi", emergencyContactRelation: "Father", emergencyContactPhone: "9812345678" }).success).toBe(true);
    expect(employeeCreateSchema.safeParse({ ...base, bankAccountNumber: "123456789012" }).success).toBe(false);
    expect(employeeCreateSchema.safeParse({ ...base, bankAccountNumber: "123456789012", bankIfsc: "SBIN0001234" }).success).toBe(true);
  });
});

describe("employeeUpdateSchema / transfer", () => {
  it("does not accept employment terms in an update (they stay out of the output)", () => {
    const r = employeeUpdateSchema.parse({ ...base, centreId: id });
    expect("centreId" in r).toBe(false);
  });
  it("transfer needs the full new terms and a date", () => {
    expect(employeeTransferSchema.safeParse({ effectiveFrom: "2026-01-01" }).success).toBe(false);
    expect(
      employeeTransferSchema.safeParse({ effectiveFrom: "2026-01-01", centreId: id, departmentId: id, designationId: id, employmentType: "FULL_TIME", reason: "Promotion" }).success,
    ).toBe(true);
  });
});
