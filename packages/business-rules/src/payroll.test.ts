import { describe, expect, it } from "vitest";
import { computePayslip, daysInMonth, professionalTax, DEFAULT_STATUTORY, type SalaryTerms } from "./payroll";

const rs = (n: number) => n * 100;
const salary = (over: Partial<SalaryTerms> = {}): SalaryTerms => ({ basicPaise: rs(20000), hraPaise: rs(8000), otherPaise: rs(7000), pfApplicable: true, esiApplicable: false, ptApplicable: true, ...over });
const line = (r: ReturnType<typeof computePayslip>, code: string) => r.deductions.find((d) => d.code === code)?.paise;

describe("computePayslip", () => {
  it("pays the full month with no loss of pay, caps PF wages and charges professional tax", () => {
    const r = computePayslip({ month: "2025-06", monthDays: 30, lopDays: 0, salary: salary() });
    expect(r.paidDays).toBe(30);
    expect(r.earnedGrossPaise).toBe(rs(35000));
    expect(line(r, "PF")).toBe(rs(1800)); // 12% of the 15,000 ceiling
    expect(line(r, "PT")).toBe(rs(200));
    expect(r.employer.find((e) => e.code === "PF_EMPLOYER")?.paise).toBe(rs(1800));
    expect(r.netPaise).toBe(rs(35000 - 1800 - 200));
  });

  it("reduces every component in proportion to loss of pay", () => {
    const r = computePayslip({ month: "2025-06", monthDays: 30, lopDays: 3, salary: salary({ ptApplicable: false }) });
    expect(r.paidDays).toBe(27);
    expect(r.earnings.find((e) => e.code === "BASIC")?.earnedPaise).toBe(rs(18000));
    expect(r.earnedGrossPaise).toBe(rs(31500));
    expect(line(r, "PF")).toBe(rs(1800)); // 18,000 earned basic is still over the 15,000 ceiling
  });

  it("takes half days as half a day of loss", () => {
    const r = computePayslip({ month: "2025-06", monthDays: 30, lopDays: 0.5, salary: salary({ basicPaise: rs(30000), hraPaise: 0, otherPaise: 0, pfApplicable: false, ptApplicable: false }) });
    expect(r.paidDays).toBe(29.5);
    expect(r.earnedGrossPaise).toBe(rs(29500));
  });

  it("never loses more days than the month has", () => {
    const r = computePayslip({ month: "2025-06", monthDays: 30, lopDays: 45, salary: salary() });
    expect(r.paidDays).toBe(0);
    expect(r.earnedGrossPaise).toBe(0);
    expect(r.warnings).toContain("No paid days this month.");
  });

  it("charges ESI only when the full gross is within the limit, rounding up to the rupee", () => {
    const low = computePayslip({ month: "2025-06", monthDays: 30, lopDays: 0, salary: salary({ basicPaise: rs(10000), hraPaise: rs(4000), otherPaise: rs(5000), esiApplicable: true, pfApplicable: false, ptApplicable: false }) });
    expect(line(low, "ESI")).toBe(rs(143)); // 0.75% of 19,000 = 142.5
    expect(low.employer.find((e) => e.code === "ESI_EMPLOYER")?.paise).toBe(rs(618)); // 3.25% of 19,000 = 617.5
    const high = computePayslip({ month: "2025-06", monthDays: 30, lopDays: 0, salary: salary({ esiApplicable: true, pfApplicable: false, ptApplicable: false }) });
    expect(line(high, "ESI")).toBeUndefined();
    expect(high.warnings[0]).toMatch(/above the ESI limit/);
  });

  it("keeps the ESI decision on the full gross even when loss of pay brings the earned gross down", () => {
    const r = computePayslip({ month: "2025-06", monthDays: 30, lopDays: 15, salary: salary({ esiApplicable: true, pfApplicable: false, ptApplicable: false }) });
    expect(line(r, "ESI")).toBeUndefined();
  });

  it("adds encashment, reimbursement and one-off adjustments outside the statutory base", () => {
    const r = computePayslip({
      month: "2025-06",
      monthDays: 30,
      lopDays: 0,
      salary: salary({ ptApplicable: false }),
      encashmentPaise: rs(2000),
      reimbursementPaise: rs(1250.5),
      adjustments: [
        { kind: "ADD", label: "Diwali bonus", paise: rs(3000) },
        { kind: "DEDUCT", label: "TDS", paise: rs(1000) },
      ],
    });
    expect(line(r, "PF")).toBe(rs(1800));
    expect(r.additions.map((a) => a.label)).toEqual(["Leave encashment", "Expense reimbursement", "Diwali bonus"]);
    expect(r.grossPaise).toBe(rs(35000 + 2000 + 1250.5 + 3000));
    expect(r.netPaise).toBe(rs(35000 + 2000 + 1250.5 + 3000 - 1800 - 1000));
  });

  it("warns when deductions exceed the pay", () => {
    const r = computePayslip({ month: "2025-06", monthDays: 30, lopDays: 0, salary: salary({ basicPaise: rs(1000), hraPaise: 0, otherPaise: 0, pfApplicable: false, ptApplicable: false }), adjustments: [{ kind: "DEDUCT", label: "Recovery", paise: rs(5000) }] });
    expect(r.netPaise).toBeLessThan(0);
    expect(r.warnings).toContain("Deductions are more than the pay for this month.");
  });
});

describe("professionalTax", () => {
  it("is nil below the first slab, 200 above it, and 300 in February", () => {
    expect(professionalTax(rs(24999), "2025-06", DEFAULT_STATUTORY.ptSlabs)).toBe(0);
    expect(professionalTax(rs(25000), "2025-06", DEFAULT_STATUTORY.ptSlabs)).toBe(rs(200));
    expect(professionalTax(rs(40000), "2026-02", DEFAULT_STATUTORY.ptSlabs)).toBe(rs(300));
  });
});

describe("daysInMonth", () => {
  it("handles short months and leap years", () => {
    expect(daysInMonth("2025-02")).toBe(28);
    expect(daysInMonth("2024-02")).toBe(29);
    expect(daysInMonth("2025-12")).toBe(31);
  });
});
