export interface SalaryStructureDto {
  id: string;
  effectiveFrom: string;
  /** Monthly amounts in rupees. */
  basic: number;
  hra: number;
  other: number;
  gross: number;
  pfApplicable: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
  /** Paid in full regardless of attendance, for example a promoter or founder. */
  payWithoutAttendance: boolean;
  note: string | null;
}

export interface EmployeeSalaryDto {
  employee: { id: string; employeeCode: string; name: string };
  /** The structure in force today, or null when none has been set. */
  current: SalaryStructureDto | null;
  history: SalaryStructureDto[];
}

export interface SalaryListItemDto {
  employee: { id: string; employeeCode: string; name: string; centre: string | null };
  gross: number | null;
  effectiveFrom: string | null;
}

export interface PayslipLineDto {
  code: string;
  label: string;
  amount: number;
}

export interface PayslipDto {
  id: string;
  month: string;
  employee: { id: string; employeeCode: string; name: string; centre: string | null; designation: string | null; uan: string | null; esiNumber: string | null };
  monthDays: number;
  paidDays: number;
  lopDays: number;
  lopAuto: number;
  lopOverride: number | null;
  earnings: { code: string; label: string; full: number; earned: number }[];
  earnedGross: number;
  additions: PayslipLineDto[];
  deductions: PayslipLineDto[];
  employer: PayslipLineDto[];
  gross: number;
  totalDeductions: number;
  net: number;
  adjustments: { kind: "ADD" | "DEDUCT"; label: string; amount: number }[];
  warnings: string[];
  runStatus: "DRAFT" | "FINALIZED";
  /** Whether this payout is held and paid with a later month's payroll, because the employee joined after the 25th. */
  held: boolean;
  holdAuto: boolean;
  holdOverride: boolean | null;
  /** When a held payout was actually released. Null while still held, or when `held` is false. */
  releasedAt: string | null;
}

export interface PayrollRunDto {
  id: string;
  month: string;
  status: "DRAFT" | "FINALIZED";
  calculatedAt: string | null;
  finalizedAt: string | null;
  employees: number;
  gross: number;
  deductions: number;
  net: number;
  /** What the employer pays on top of salary (PF and ESI). */
  employerContributions: number;
  /** Payslips held for next month's payroll (joined after the 25th), not yet released. */
  held: number;
}

export interface PayrollRunDetailDto {
  run: PayrollRunDto;
  payslips: PayslipDto[];
  /** Active people left out because they have no salary set or had not joined yet. */
  skipped: { employeeCode: string; name: string; reason: string }[];
}