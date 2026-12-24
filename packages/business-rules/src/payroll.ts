/**
 * Monthly pay calculation. Pure functions over whole paise, so the same inputs always give the
 * same payslip and the rules can be tested without a database.
 *
 * The statutory figures below are the commonly published ones for India (EPF, ESI, Karnataka
 * professional tax). They are defaults that finance must confirm before real payroll is run;
 * they live in one object so they can be changed in one place.
 */

export interface PtSlab {
  /** The slab applies when the month's earned gross is at least this many paise. */
  fromPaise: number;
  /** Tax for the month. */
  amountPaise: number;
  /** Tax for February, when it differs (Karnataka collects the year's balance then). */
  februaryPaise?: number;
}

export interface StatutoryConfig {
  /** Employee and employer EPF rate on PF wages. */
  pfRate: number;
  /** PF wages are capped at this monthly amount. */
  pfWageCeilingPaise: number;
  /** ESI applies to people whose full monthly gross is at most this. */
  esiGrossCeilingPaise: number;
  esiEmployeeRate: number;
  esiEmployerRate: number;
  /** Ascending by fromPaise. */
  ptSlabs: PtSlab[];
}

export const DEFAULT_STATUTORY: StatutoryConfig = {
  pfRate: 0.12,
  pfWageCeilingPaise: 15_000 * 100,
  esiGrossCeilingPaise: 21_000 * 100,
  esiEmployeeRate: 0.0075,
  esiEmployerRate: 0.0325,
  ptSlabs: [
    { fromPaise: 0, amountPaise: 0 },
    { fromPaise: 25_000 * 100, amountPaise: 200 * 100, februaryPaise: 300 * 100 },
  ],
};

export interface SalaryTerms {
  basicPaise: number;
  hraPaise: number;
  /** Everything else that is paid every month. */
  otherPaise: number;
  pfApplicable: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
}

export interface PayLine {
  code: string;
  label: string;
  paise: number;
}

export interface EarningLine {
  code: string;
  label: string;
  /** What a full month pays. */
  fullPaise: number;
  /** What this month pays after loss of pay. */
  earnedPaise: number;
}

export interface PayslipInput {
  /** "YYYY-MM" */
  month: string;
  monthDays: number;
  /** Days not paid: absences, unpaid leave, and half of each half day. May be fractional. */
  lopDays: number;
  salary: SalaryTerms;
  /** Paid on top of salary and outside the statutory base. */
  encashmentPaise?: number;
  reimbursementPaise?: number;
  /** One-off additions and deductions HR typed in (a bonus, a TDS amount, a recovery). */
  adjustments?: { kind: "ADD" | "DEDUCT"; label: string; paise: number }[];
}

export interface PayslipResult {
  paidDays: number;
  earnings: EarningLine[];
  /** Salary earned this month, before extras. */
  earnedGrossPaise: number;
  additions: PayLine[];
  deductions: PayLine[];
  employer: PayLine[];
  grossPaise: number;
  totalDeductionsPaise: number;
  netPaise: number;
  warnings: string[];
}

const roundPaise = (n: number) => Math.round(n);
/** EPF is rounded to the nearest rupee. */
const nearestRupee = (paise: number) => Math.round(paise / 100) * 100;
/** ESI is rounded up to the next rupee. */
const upToRupee = (paise: number) => Math.ceil(paise / 100 - 1e-9) * 100;

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function professionalTax(grossPaise: number, month: string, slabs: PtSlab[]): number {
  let slab: PtSlab | undefined;
  for (const s of slabs) if (grossPaise >= s.fromPaise) slab = s;
  if (!slab) return 0;
  return month.endsWith("-02") && slab.februaryPaise !== undefined ? slab.februaryPaise : slab.amountPaise;
}

export function computePayslip(input: PayslipInput, cfg: StatutoryConfig = DEFAULT_STATUTORY): PayslipResult {
  const { salary: s } = input;
  const warnings: string[] = [];
  const monthDays = input.monthDays;
  const lop = Math.min(Math.max(input.lopDays, 0), monthDays);
  const paidDays = monthDays - lop;
  const ratio = paidDays / monthDays;
  const earn = (code: string, label: string, full: number): EarningLine => ({ code, label, fullPaise: full, earnedPaise: roundPaise(full * ratio) });
  const earnings = [earn("BASIC", "Basic", s.basicPaise), earn("HRA", "House rent allowance", s.hraPaise), earn("OTHER", "Other allowances", s.otherPaise)].filter((e) => e.fullPaise > 0);
  const earnedGross = earnings.reduce((t, e) => t + e.earnedPaise, 0);
  const fullGross = s.basicPaise + s.hraPaise + s.otherPaise;
  const earnedBasic = earnings.find((e) => e.code === "BASIC")?.earnedPaise ?? 0;

  const additions: PayLine[] = [];
  if ((input.encashmentPaise ?? 0) > 0) additions.push({ code: "ENCASHMENT", label: "Leave encashment", paise: input.encashmentPaise! });
  if ((input.reimbursementPaise ?? 0) > 0) additions.push({ code: "REIMBURSEMENT", label: "Expense reimbursement", paise: input.reimbursementPaise! });
  for (const a of input.adjustments ?? []) if (a.kind === "ADD" && a.paise > 0) additions.push({ code: "ADJUSTMENT", label: a.label, paise: a.paise });

  const deductions: PayLine[] = [];
  const employer: PayLine[] = [];
  if (s.pfApplicable) {
    const wages = Math.min(earnedBasic, cfg.pfWageCeilingPaise);
    const pf = nearestRupee(wages * cfg.pfRate);
    if (pf > 0) {
      deductions.push({ code: "PF", label: "Provident fund (employee)", paise: pf });
      employer.push({ code: "PF_EMPLOYER", label: "Provident fund (employer)", paise: pf });
    }
  }
  if (s.esiApplicable) {
    if (fullGross <= cfg.esiGrossCeilingPaise) {
      const esi = upToRupee(earnedGross * cfg.esiEmployeeRate);
      const esiEr = upToRupee(earnedGross * cfg.esiEmployerRate);
      if (esi > 0) deductions.push({ code: "ESI", label: "Employee state insurance (employee)", paise: esi });
      if (esiEr > 0) employer.push({ code: "ESI_EMPLOYER", label: "Employee state insurance (employer)", paise: esiEr });
    } else {
      warnings.push("ESI is switched on but the monthly gross is above the ESI limit, so none was taken.");
    }
  }
  if (s.ptApplicable) {
    const pt = professionalTax(earnedGross, input.month, cfg.ptSlabs);
    if (pt > 0) deductions.push({ code: "PT", label: "Professional tax", paise: pt });
  }
  for (const a of input.adjustments ?? []) if (a.kind === "DEDUCT" && a.paise > 0) deductions.push({ code: "ADJUSTMENT", label: a.label, paise: a.paise });

  const grossPaise = earnedGross + additions.reduce((t, a) => t + a.paise, 0);
  const totalDeductionsPaise = deductions.reduce((t, d) => t + d.paise, 0);
  const netPaise = grossPaise - totalDeductionsPaise;
  if (netPaise < 0) warnings.push("Deductions are more than the pay for this month.");
  if (paidDays === 0) warnings.push("No paid days this month.");
  return { paidDays, earnings, earnedGrossPaise: earnedGross, additions, deductions, employer, grossPaise, totalDeductionsPaise, netPaise, warnings };
}
