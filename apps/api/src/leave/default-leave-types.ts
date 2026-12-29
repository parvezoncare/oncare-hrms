import type { LeaveTypeRow } from "@peopleos/database";
import type { Db } from "../infra/infra.module";

/**
 * Starting leave types for a new organization, following Oncare's Leave Policy (AHSPL-HR-POLICY-No.03):
 * earned leave 18 days, casual leave 6 and sick leave 6 per financial year (April to March), credited at the
 * start of the year and pro rata for joiners; maternity, paternity and the related leaves in weeks.
 * HR can still edit them (or add more) under Leave types.
 *
 * The policy also says things a leave type cannot hold, so they are written in each description and are
 * checked by the approver, not by the system: earned leave is usable only after probation, casual leave is
 * at most 2 days in a month and cannot be joined to earned or sick leave, a sick leave of more than 2 days
 * needs a fitness certificate, and earned leave is paid out only when someone leaves (up to 30 days).
 */
export const DEFAULT_LEAVE_TYPES: Omit<LeaveTypeRow, "id" | "organizationId" | "createdAt" | "updatedAt">[] = [
  { code: "EL", name: "Earned leave", description: "Paid leave: 18 days a financial year (April to March), credited at the start of the year and pro rata for joiners. Usable after probation. At most 30 days can be saved up; the rest lapses. Weekly offs and holidays inside the dates are not counted. Paid out only when someone leaves, up to 30 days.", paid: true, unlimited: false, daysPerYear: 18, accrual: "YEARLY", carryForwardMax: 30, allowHalfDay: true, maxConsecutiveDays: null, gender: null, kind: "REGULAR", countHolidays: false, encashable: false, maxEncashDays: 0, isActive: true },
  { code: "CL", name: "Casual leave", description: "6 days a financial year, from the first day of work. At most 2 days in a month, and not joined to earned or sick leave. Does not carry forward.", paid: true, unlimited: false, daysPerYear: 6, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: true, maxConsecutiveDays: 2, gender: null, kind: "REGULAR", countHolidays: false, encashable: false, maxEncashDays: 0, isActive: true },
  { code: "SL", name: "Sick leave", description: "6 days a financial year, for illness only. A fitness certificate from a doctor is needed for more than 2 days. Earned leave can be joined to it once sick leave is used up. Does not carry forward.", paid: true, unlimited: false, daysPerYear: 6, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: true, maxConsecutiveDays: null, gender: null, kind: "REGULAR", countHolidays: false, encashable: false, maxEncashDays: 0, isActive: true },
  { code: "LOP", name: "Loss of pay", description: "Unpaid leave. A day away that the manager did not approve also counts as loss of pay. Granted for a serious illness only when all other leave is used up.", paid: false, unlimited: true, daysPerYear: 0, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: true, maxConsecutiveDays: null, gender: null, kind: "REGULAR", countHolidays: false, encashable: false, maxEncashDays: 0, isActive: true },
  { code: "ML", name: "Maternity leave", description: "26 weeks on full pay: 8 weeks before the expected delivery and 18 weeks after (12 weeks from the third child). Rest days and holidays inside the period are counted.", paid: true, unlimited: false, daysPerYear: 182, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: false, maxConsecutiveDays: null, gender: "FEMALE", kind: "REGULAR", countHolidays: true, encashable: false, maxEncashDays: 0, isActive: true },
  { code: "PL", name: "Paternity leave", description: "2 weeks on full pay for a male employee. Rest days and holidays inside the period are counted.", paid: true, unlimited: false, daysPerYear: 14, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: false, maxConsecutiveDays: null, gender: "MALE", kind: "REGULAR", countHolidays: true, encashable: false, maxEncashDays: 0, isActive: true },
  { code: "MC", name: "Miscarriage leave", description: "Up to 6 weeks of paid leave right after a miscarriage or a medical termination of pregnancy, on a medical certificate.", paid: true, unlimited: false, daysPerYear: 42, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: false, maxConsecutiveDays: null, gender: "FEMALE", kind: "REGULAR", countHolidays: true, encashable: false, maxEncashDays: 0, isActive: true },
  { code: "TB", name: "Tubectomy leave", description: "2 weeks of paid leave right after a tubectomy operation, on a medical certificate.", paid: true, unlimited: false, daysPerYear: 14, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: false, maxConsecutiveDays: null, gender: "FEMALE", kind: "REGULAR", countHolidays: true, encashable: false, maxEncashDays: 0, isActive: true },
  { code: "AD", name: "Adoption leave", description: "12 weeks of paid leave for a woman who adopts a child under 3 months, or a commissioning mother.", paid: true, unlimited: false, daysPerYear: 84, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: false, maxConsecutiveDays: null, gender: "FEMALE", kind: "REGULAR", countHolidays: true, encashable: false, maxEncashDays: 0, isActive: true },
  { code: "CO", name: "Compensatory off", description: "A day off for working on a weekly off or holiday, only to avoid a backlog and with the functional head's approval beforehand. Use it within 2 months. Claim it under My leave.", paid: true, unlimited: false, daysPerYear: 0, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: true, maxConsecutiveDays: null, gender: null, kind: "COMP_OFF", countHolidays: false, encashable: false, maxEncashDays: 0, isActive: true },
  { code: "WFH", name: "Work from home", description: "Working remotely on an approved day. Counts as present; no balance is used.", paid: true, unlimited: true, daysPerYear: 0, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: true, maxConsecutiveDays: null, gender: null, kind: "WFH", countHolidays: false, encashable: false, maxEncashDays: 0, isActive: true },
];
/** Creates the starting leave types that are missing (matched by code). Safe to run again. */
export async function ensureDefaultLeaveTypes(db: Db, organizationId: string): Promise<number> {
  let created = 0;
  for (const t of DEFAULT_LEAVE_TYPES) {
    if (await db.leaveType.findFirst({ where: { organizationId, code: t.code } })) continue;
    await db.leaveType.create({ data: { ...t, organizationId } });
    created++;
  }
  return created;
}
