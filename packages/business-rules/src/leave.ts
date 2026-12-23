/**
 * Leave rules as pure functions: leave years, how much a person is credited and when, and which
 * dates in a request really count. The API feeds them the organization's settings and stores
 * the result in a ledger.
 */
import { datesBetween } from "./attendance";

const pad = (n: number) => String(n).padStart(2, "0");

/** The leave year a date belongs to, named by the calendar year it starts in (start month 4: 2025-02-10 is in 2024). */
export function leaveYearOf(date: string, startMonth: number): number {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return m >= startMonth ? y : y - 1;
}

/** First and last date of a leave year. */
export function leaveYearRange(year: number, startMonth: number): { from: string; to: string } {
  const from = `${year}-${pad(startMonth)}-01`;
  if (startMonth === 1) return { from, to: `${year}-12-31` };
  const endMonth = startMonth - 1;
  const last = new Date(Date.UTC(year + 1, endMonth, 0)).getUTCDate();
  return { from, to: `${year + 1}-${pad(endMonth)}-${pad(last)}` };
}

/** The twelve months (YYYY-MM) of a leave year, in order. */
export function monthsOfLeaveYear(year: number, startMonth: number): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    const m = startMonth + i;
    return m <= 12 ? `${year}-${pad(m)}` : `${year + 1}-${pad(m - 12)}`;
  });
}

const roundHalf = (n: number) => Math.round(n * 2) / 2;
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface CreditPlan {
  /** Keeps the credit unique: "YEAR" for an upfront grant, otherwise the month (YYYY-MM). */
  period: string;
  days: number;
}

/**
 * What a person should have been credited with so far this leave year.
 * - YEARLY: the whole year's quota at the start, pro-rated by months left for someone who joined during the year.
 * - MONTHLY: one twelfth at the start of each month, from the month of joining until `asOf`.
 * Nothing is credited before the joining date.
 */
export function creditsSoFar(opts: { daysPerYear: number; accrual: "YEARLY" | "MONTHLY"; year: number; startMonth: number; joinDate: string; asOf: string }): CreditPlan[] {
  const { daysPerYear, accrual, year, startMonth, joinDate, asOf } = opts;
  if (daysPerYear <= 0) return [];
  const months = monthsOfLeaveYear(year, startMonth);
  const joinMonth = joinDate.slice(0, 7);
  const asOfMonth = asOf.slice(0, 7);
  const first = months.findIndex((m) => m >= joinMonth);
  if (first < 0 || months[first]! > asOfMonth) return [];
  if (accrual === "YEARLY") {
    const left = 12 - first;
    return [{ period: "YEAR", days: roundHalf((daysPerYear * left) / 12) }];
  }
  const each = round2(daysPerYear / 12);
  return months.filter((m, i) => i >= first && m <= asOfMonth).map((period) => ({ period, days: each }));
}

/** The dates in a range that count as leave: everything except days the person would not have worked anyway. */
export function countedDays(from: string, to: string, isDayOff: (date: string) => boolean): string[] {
  return datesBetween(from, to).filter((d) => !isDayOff(d));
}
