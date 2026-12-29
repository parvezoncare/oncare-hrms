import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY, attendanceCycleRange, datesBetween, deriveDay, distanceMetres, istDateKey, istInstant, istMinutesOfDay, monthRange, weekdayOf } from "./attendance";

const day = "2025-06-02"; // a Monday
const at = (time: string) => istInstant(day, time);

describe("IST helpers", () => {
  it("maps instants to the Indian calendar date, including around midnight", () => {
    expect(istDateKey(new Date("2025-06-01T18:29:59Z"))).toBe("2025-06-01");
    expect(istDateKey(new Date("2025-06-01T18:30:00Z"))).toBe("2025-06-02");
  });
  it("round-trips wall-clock times", () => {
    expect(istInstant("2025-06-02", "09:00").toISOString()).toBe("2025-06-02T03:30:00.000Z");
    expect(istMinutesOfDay(istInstant("2025-06-02", "18:45"))).toBe(18 * 60 + 45);
  });
  it("knows the weekday and month ranges", () => {
    expect(weekdayOf("2025-06-01")).toBe(0);
    expect(monthRange("2024-02")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(datesBetween("2025-06-29", "2025-07-02")).toEqual(["2025-06-29", "2025-06-30", "2025-07-01", "2025-07-02"]);
  });

  it("the attendance cycle for loss of pay runs 26th to 25th, crossing the year at January", () => {
    expect(attendanceCycleRange("2025-07")).toEqual({ from: "2025-06-26", to: "2025-07-25" });
    expect(attendanceCycleRange("2025-01")).toEqual({ from: "2024-12-26", to: "2025-01-25" });
  });
});

describe("distanceMetres", () => {
  it("is zero for the same point and about 111 km per degree of latitude", () => {
    expect(distanceMetres({ latitude: 12.9, longitude: 77.6 }, { latitude: 12.9, longitude: 77.6 })).toBe(0);
    const d = distanceMetres({ latitude: 12, longitude: 77 }, { latitude: 13, longitude: 77 });
    expect(d).toBeGreaterThan(111_000);
    expect(d).toBeLessThan(111_400);
  });
  it("measures a short walk in metres", () => {
    // 0.0009 degrees of latitude is roughly 100 m
    const d = distanceMetres({ latitude: 28.5, longitude: 77.2 }, { latitude: 28.5009, longitude: 77.2 });
    expect(d).toBeGreaterThan(98);
    expect(d).toBeLessThan(102);
  });
});

describe("deriveDay", () => {
  const p = DEFAULT_POLICY;
  it("is ABSENT with no punches", () => {
    expect(deriveDay([], p, day)).toMatchObject({ status: "ABSENT", workedMinutes: 0, firstIn: null, open: false, late: false });
  });
  it("is PRESENT for a full day and not late within the grace period", () => {
    const r = deriveDay([{ type: "IN", at: at("09:10") }, { type: "OUT", at: at("18:10") }], p, day);
    expect(r).toMatchObject({ status: "PRESENT", workedMinutes: 540, open: false, late: false, lateMinutes: 0 });
    expect(r.lastOut).toEqual(at("18:10"));
  });
  it("marks late arrivals with the minutes past the grace period", () => {
    const r = deriveDay([{ type: "IN", at: at("09:45") }, { type: "OUT", at: at("18:00") }], p, day);
    expect(r).toMatchObject({ late: true, lateMinutes: 30 });
  });
  it("is HALF_DAY from the half-day minimum and ABSENT below it", () => {
    expect(deriveDay([{ type: "IN", at: at("09:00") }, { type: "OUT", at: at("13:00") }], p, day).status).toBe("HALF_DAY");
    expect(deriveDay([{ type: "IN", at: at("09:00") }, { type: "OUT", at: at("12:59") }], p, day).status).toBe("ABSENT");
  });
  it("adds up several in/out pairs, such as a lunch break", () => {
    const r = deriveDay(
      [
        { type: "IN", at: at("09:00") },
        { type: "OUT", at: at("13:00") },
        { type: "IN", at: at("14:00") },
        { type: "OUT", at: at("18:00") },
      ],
      p,
      day,
    );
    expect(r).toMatchObject({ status: "PRESENT", workedMinutes: 480 });
  });
  it("counts someone still punched in as present and open", () => {
    expect(deriveDay([{ type: "IN", at: at("09:00") }], p, day)).toMatchObject({ status: "PRESENT", open: true, workedMinutes: 0 });
  });
  it("ignores a repeated IN and a stray OUT, and does not depend on input order", () => {
    const r = deriveDay(
      [
        { type: "OUT", at: at("08:00") },
        { type: "OUT", at: at("18:00") },
        { type: "IN", at: at("09:30") },
        { type: "IN", at: at("09:00") },
      ],
      p,
      day,
    );
    expect(r).toMatchObject({ workedMinutes: 540, status: "PRESENT" });
    expect(r.firstIn).toEqual(at("09:00"));
  });
});
