import { describe, expect, it } from "vitest";
import {
  bgvOverallStatus,
  checkBgvFormat,
  isValidAadhaar,
  isValidIfsc,
  isValidIndianMobile,
  isValidPan,
  panSurnameMatches,
  verhoeffValid,
} from "./bgv";

describe("PAN", () => {
  it("needs 5 letters, 4 digits, 1 letter, and the 4th letter P for an individual", () => {
    expect(isValidPan("ABCPE1234F")).toBe(true);
    expect(isValidPan("ABCHE1234F")).toBe(false); // 4th letter not P (not an individual)
    expect(isValidPan("ABCPE1234")).toBe(false); // too short
  });
  it("checks the 5th letter against the surname", () => {
    expect(panSurnameMatches("ABCPE1234F", "Enoch")).toBe(true);
    expect(panSurnameMatches("ABCPE1234F", "Rao")).toBe(false);
  });
});

describe("Aadhaar", () => {
  it("is 12 digits, never starting 0 or 1, with a valid Verhoeff checksum", () => {
    // A number with a correct Verhoeff checksum, computed by hand for this test.
    expect(verhoeffValid("236")).toBe(true);
    expect(verhoeffValid("237")).toBe(false);
    expect(isValidAadhaar("234567890124")).toBe(true); // valid Verhoeff checksum
    expect(isValidAadhaar("023456789012")).toBe(false); // starts with 0
    expect(isValidAadhaar("abcd56789012")).toBe(false);
  });
});

describe("mobile and IFSC", () => {
  it("accepts a 10-digit Indian mobile, with or without +91", () => {
    expect(isValidIndianMobile("9876543210")).toBe(true);
    expect(isValidIndianMobile("+91 98765 43210")).toBe(true);
    expect(isValidIndianMobile("1234567890")).toBe(false);
  });
  it("checks the IFSC shape", () => {
    expect(isValidIfsc("HDFC0001234")).toBe(true);
    expect(isValidIfsc("hdfc0001234")).toBe(false); // must be upper-case already
    expect(isValidIfsc("HDFC1001234")).toBe(false); // 5th character must be 0
  });
});

describe("checkBgvFormat", () => {
  it("validates bank proof as an IFSC and an account number", () => {
    expect(checkBgvFormat("BANK_PROOF", "HDFC0001234 123456789012").valid).toBe(true);
    expect(checkBgvFormat("BANK_PROOF", "HDFC0001234 123").valid).toBe(false);
  });
  it("needs a phone or an email for a reference", () => {
    expect(checkBgvFormat("REFERENCE_1", "Ravi Kumar, 9876543210").valid).toBe(true);
    expect(checkBgvFormat("REFERENCE_1", "ravi@example.com").valid).toBe(true);
    expect(checkBgvFormat("REFERENCE_1", "Ravi Kumar").valid).toBe(false);
  });
  it("has nothing to check for a plain attachment", () => {
    expect(checkBgvFormat("EDUCATION_CERTIFICATE", "anything").valid).toBe(true);
  });
});

describe("bgvOverallStatus", () => {
  it("resolves to one of HR's four filters", () => {
    expect(bgvOverallStatus({ total: 9, verifiedOrWaived: 0, rejected: 0, submitted: 0 })).toBe("NOT_STARTED");
    expect(bgvOverallStatus({ total: 9, verifiedOrWaived: 3, rejected: 0, submitted: 5 })).toBe("WAITING_FOR_HR");
    expect(bgvOverallStatus({ total: 9, verifiedOrWaived: 3, rejected: 1, submitted: 5 })).toBe("NEEDS_CORRECTION");
    expect(bgvOverallStatus({ total: 9, verifiedOrWaived: 9, rejected: 0, submitted: 9 })).toBe("FULLY_VERIFIED");
  });
});
