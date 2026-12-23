import { describe, expect, it } from "vitest";
import { countedDays, creditsSoFar, leaveYearOf, leaveYearRange, monthsOfLeaveYear } from "./leave";

describe("leave years", () => {
  it("follows the configured start month", () => {
    expect(leaveYearOf("2025-04-01", 4)).toBe(2025);
    expect(leaveYearOf("2025-03-31", 4)).toBe(2024);
    expect(leaveYearOf("2025-12-31", 1)).toBe(2025);
    expect(leaveYearRange(2025, 4)).toEqual({ from: "2025-04-01", to: "2026-03-31" });
    expect(leaveYearRange(2024, 4)).toEqual({ from: "2024-04-01", to: "2025-03-31" });
    expect(leaveYearRange(2025, 1)).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(monthsOfLeaveYear(2025, 4)[0]).toBe("2025-04");
    expect(monthsOfLeaveYear(2025, 4)[11]).toBe("2026-03");
  });
});

describe("creditsSoFar", () => {
  const base = { startMonth: 4, year: 2025 };
  it("credits one twelfth a month, from the start of the year until now", () => {
    const c = creditsSoFar({ ...base, daysPerYear: 12, accrual: "MONTHLY", joinDate: "2020-01-01", asOf: "2025-07-15" });
    expect(c.map((x) => x.period)).toEqual(["2025-04", "2025-05", "2025-06", "2025-07"]);
    expect(c.every((x) => x.days === 1)).toBe(true);
  });
  it("starts in the month of joining", () => {
    const c = creditsSoFar({ ...base, daysPerYear: 12, accrual: "MONTHLY", joinDate: "2025-06-20", asOf: "2025-08-01" });
    expect(c.map((x) => x.period)).toEqual(["2025-06", "2025-07", "2025-08"]);
  });
  it("credits nothing before joining or for a year that has not started", () => {
    expect(creditsSoFar({ ...base, daysPerYear: 12, accrual: "MONTHLY", joinDate: "2025-09-01", asOf: "2025-08-01" })).toEqual([]);
    expect(creditsSoFar({ ...base, daysPerYear: 12, accrual: "YEARLY", joinDate: "2025-09-01", asOf: "2025-08-01" })).toEqual([]);
    expect(creditsSoFar({ ...base, daysPerYear: 0, accrual: "MONTHLY", joinDate: "2020-01-01", asOf: "2025-08-01" })).toEqual([]);
  });
  it("gives a yearly quota upfront, pro-rated for a mid-year joiner and rounded to half days", () => {
    expect(creditsSoFar({ ...base, daysPerYear: 12, accrual: "YEARLY", joinDate: "2020-01-01", asOf: "2025-04-02" })).toEqual([{ period: "YEAR", days: 12 }]);
    expect(creditsSoFar({ ...base, daysPerYear: 12, accrual: "YEARLY", joinDate: "2025-10-05", asOf: "2025-10-06" })).toEqual([{ period: "YEAR", days: 6 }]);
    expect(creditsSoFar({ ...base, daysPerYear: 10, accrual: "YEARLY", joinDate: "2026-01-10", asOf: "2026-01-11" })).toEqual([{ period: "YEAR", days: 2.5 }]);
  });
});

describe("countedDays", () => {
  it("leaves out weekly offs and holidays", () => {
    const off = new Set(["2025-06-01", "2025-06-04"]);
    expect(countedDays("2025-05-30", "2025-06-05", (d) => off.has(d))).toEqual(["2025-05-30", "2025-05-31", "2025-06-02", "2025-06-03", "2025-06-05"]);
  });
});
