import { describe, expect, it } from "vitest";
import { addDays, clock, dateTime, isDate, longDate, minutesText, money, monthLabel, num, shiftMonth, todayIst } from "./format";

describe("dates", () => {
  it("shows a plain date without any time zone shift", () => {
    expect(longDate("2026-03-07")).toBe("7 Mar 2026");
    expect(longDate("2026-12-31T23:30:00.000Z")).toBe("31 Dec 2026");
    expect(longDate(null)).toBe("");
  });
  it("works out today in India whatever the phone's zone", () => {
    expect(todayIst(new Date("2026-03-07T20:00:00Z"))).toBe("2026-03-08");
    expect(todayIst(new Date("2026-03-07T10:00:00Z"))).toBe("2026-03-07");
  });
  it("moves days and months across edges", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(monthLabel("2026-06")).toBe("June 2026");
  });
  it("accepts only real calendar dates", () => {
    expect(isDate("2026-02-29")).toBe(false);
    expect(isDate("2024-02-29")).toBe(true);
    expect(isDate("07-03-2026")).toBe(false);
  });
  it("reads moments in Indian time", () => {
    expect(clock("2026-03-07T04:00:00.000Z")).toBe("9:30 am");
    expect(clock("2026-03-07T12:15:00.000Z")).toBe("5:45 pm");
    expect(clock(null)).toBe("—");
    expect(dateTime("2026-03-07T18:45:00.000Z")).toBe("8 Mar, 12:15 am");
  });
});

describe("numbers", () => {
  it("groups rupees the Indian way and always shows paise", () => {
    expect(money(0)).toBe("₹0.00");
    expect(money(999.5)).toBe("₹999.50");
    expect(money(35000)).toBe("₹35,000.00");
    expect(money(1234567.891)).toBe("₹12,34,567.89");
    expect(money(-1500)).toBe("-₹1,500.00");
  });
  it("trims whole numbers and keeps halves", () => {
    expect(num(3)).toBe("3");
    expect(num(2.5)).toBe("2.5");
    expect(minutesText(95)).toBe("1 h 35 min");
    expect(minutesText(40)).toBe("40 min");
  });
});
