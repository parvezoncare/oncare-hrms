import type { FieldEncryption } from "../crypto/field-encryption";

type Row = {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  gender: string;
  dateOfBirth: Date;
  maritalStatus: string | null;
  bloodGroup: string | null;
  nationality: string;
  mobile: string;
  alternateMobile: string | null;
  workEmail: string | null;
  personalEmail: string | null;
  currentAddress: string | null;
  permanentAddress: string | null;
  emergencyContactName: string | null;
  emergencyContactRelation: string | null;
  emergencyContactPhone: string | null;
  status: string;
  dateOfJoining: Date;
  probationEndDate: Date | null;
  confirmationDate: Date | null;
  panEnc: string | null;
  panLast4: string | null;
  aadhaarEnc: string | null;
  aadhaarLast4: string | null;
  uan: string | null;
  esiNumber: string | null;
  bankName: string | null;
  bankAccountHolder: string | null;
  bankAccountEnc: string | null;
  bankAccountLast4: string | null;
  bankIfsc: string | null;
  createdAt: Date;
  user?: { id: string; status: string } | null;
};

export const isoDate = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);

const mask = (last4: string | null, total: number) => (last4 ? "X".repeat(Math.max(total - 4, 0)) + last4 : null);

/**
 * Shapes an employee for the API. Identity numbers and bank details are returned in full only
 * when `reveal` is true (the caller holds employee:read_sensitive for this employee); otherwise
 * only a masked form is returned and the ciphertext is never decrypted.
 */
export function toEmployeeDto(row: Row, enc: FieldEncryption, reveal: boolean) {
  const plain = (cipher: string | null, field: string) => (cipher ? enc.decrypt(cipher, `Employee.${field}:${row.id}`) : null);
  const has = {
    pan: !!row.panEnc,
    aadhaar: !!row.aadhaarEnc,
    uan: !!row.uan,
    esiNumber: !!row.esiNumber,
    bank: !!row.bankAccountEnc,
  };
  const missingForPayroll = [!has.pan && "PAN", !has.aadhaar && "Aadhaar", !has.bank && "Bank account"].filter(Boolean) as string[];

  return {
    id: row.id,
    employeeCode: row.employeeCode,
    firstName: row.firstName,
    lastName: row.lastName,
    gender: row.gender,
    dateOfBirth: isoDate(row.dateOfBirth)!,
    maritalStatus: row.maritalStatus,
    bloodGroup: row.bloodGroup,
    nationality: row.nationality,
    mobile: row.mobile,
    alternateMobile: row.alternateMobile,
    workEmail: row.workEmail,
    personalEmail: row.personalEmail,
    currentAddress: row.currentAddress,
    permanentAddress: row.permanentAddress,
    emergencyContactName: row.emergencyContactName,
    emergencyContactRelation: row.emergencyContactRelation,
    emergencyContactPhone: row.emergencyContactPhone,
    status: row.status,
    dateOfJoining: isoDate(row.dateOfJoining)!,
    probationEndDate: isoDate(row.probationEndDate),
    confirmationDate: isoDate(row.confirmationDate),
    hasLogin: !!row.user,
    createdAt: row.createdAt.toISOString(),
    missingForPayroll,
    sensitive: {
      revealed: reveal,
      has,
      pan: reveal ? plain(row.panEnc, "pan") : mask(row.panLast4, 10),
      aadhaar: reveal ? plain(row.aadhaarEnc, "aadhaar") : mask(row.aadhaarLast4, 12),
      bankAccountNumber: reveal ? plain(row.bankAccountEnc, "bankAccount") : mask(row.bankAccountLast4, 12),
      uan: reveal ? row.uan : row.uan ? mask(row.uan.slice(-4), row.uan.length) : null,
      esiNumber: reveal ? row.esiNumber : row.esiNumber ? mask(row.esiNumber.slice(-4), row.esiNumber.length) : null,
      bankName: reveal ? row.bankName : null,
      bankAccountHolder: reveal ? row.bankAccountHolder : null,
      bankIfsc: reveal ? row.bankIfsc : null,
    },
  };
}

type EmploymentRow = {
  id: string;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  employmentType: string;
  changeReason: string | null;
  centre: { id: string; name: string; code: string };
  department: { id: string; name: string; code: string };
  designation: { id: string; name: string; code: string };
  reportingManager: { id: string; employeeCode: string; firstName: string; lastName: string } | null;
};

export function toEmploymentDto(e: EmploymentRow) {
  return {
    id: e.id,
    effectiveFrom: isoDate(e.effectiveFrom)!,
    effectiveTo: isoDate(e.effectiveTo),
    employmentType: e.employmentType,
    changeReason: e.changeReason,
    centre: e.centre,
    department: e.department,
    designation: e.designation,
    reportingManager: e.reportingManager
      ? { id: e.reportingManager.id, employeeCode: e.reportingManager.employeeCode, name: `${e.reportingManager.firstName} ${e.reportingManager.lastName}` }
      : null,
  };
}

export const employmentInclude = {
  centre: { select: { id: true, name: true, code: true } },
  department: { select: { id: true, name: true, code: true } },
  designation: { select: { id: true, name: true, code: true } },
  reportingManager: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
} as const;
