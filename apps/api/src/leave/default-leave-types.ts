import type { LeaveTypeRow } from "@peopleos/database";
import type { Db } from "../infra/infra.module";

/**
 * Starting leave types for a new organization. They are a sensible Indian-hospital baseline, not a
 * policy decision: HR edits them (or adds more) under Leave types.
 */
export const DEFAULT_LEAVE_TYPES: Omit<LeaveTypeRow, "id" | "organizationId" | "createdAt" | "updatedAt">[] = [
  { code: "CL", name: "Casual leave", description: "Short personal leave.", paid: true, unlimited: false, daysPerYear: 12, accrual: "MONTHLY", carryForwardMax: 0, allowHalfDay: true, maxConsecutiveDays: 3, gender: null, isActive: true },
  { code: "SL", name: "Sick leave", description: "Illness or medical appointments.", paid: true, unlimited: false, daysPerYear: 12, accrual: "MONTHLY", carryForwardMax: 0, allowHalfDay: true, maxConsecutiveDays: null, gender: null, isActive: true },
  { code: "EL", name: "Earned leave", description: "Planned leave that can be saved up.", paid: true, unlimited: false, daysPerYear: 15, accrual: "MONTHLY", carryForwardMax: 30, allowHalfDay: true, maxConsecutiveDays: null, gender: null, isActive: true },
  { code: "LOP", name: "Loss of pay", description: "Unpaid leave when no paid balance is left.", paid: false, unlimited: true, daysPerYear: 0, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: true, maxConsecutiveDays: null, gender: null, isActive: true },
  { code: "ML", name: "Maternity leave", description: "26 weeks, as the Maternity Benefit Act provides for the first two children.", paid: true, unlimited: false, daysPerYear: 182, accrual: "YEARLY", carryForwardMax: 0, allowHalfDay: false, maxConsecutiveDays: null, gender: "FEMALE", isActive: true },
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
