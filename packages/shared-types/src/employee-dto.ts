import type { UserDto } from "./dto";

export interface EmploymentDto {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  employmentType: string;
  changeReason: string | null;
  centre: { id: string; name: string; code: string };
  department: { id: string; name: string; code: string };
  designation: { id: string; name: string; code: string };
  reportingManager: { id: string; employeeCode: string; name: string } | null;
}

export interface EmployeeListItemDto {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  status: string;
  mobile: string;
  workEmail: string | null;
  dateOfJoining: string;
  hasLogin: boolean;
  employment: EmploymentDto | null;
}

export interface EmployeeSensitiveDto {
  revealed: boolean;
  has: { pan: boolean; aadhaar: boolean; uan: boolean; esiNumber: boolean; bank: boolean };
  pan: string | null;
  aadhaar: string | null;
  bankAccountNumber: string | null;
  uan: string | null;
  esiNumber: string | null;
  bankName: string | null;
  bankAccountHolder: string | null;
  bankIfsc: string | null;
}

export interface EmployeeDto {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  gender: string;
  dateOfBirth: string;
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
  dateOfJoining: string;
  probationEndDate: string | null;
  confirmationDate: string | null;
  hasLogin: boolean;
  createdAt: string;
  missingForPayroll: string[];
  sensitive: EmployeeSensitiveDto;
  employment: EmploymentDto | null;
  permissions: { update: boolean; archive: boolean; transfer: boolean; revealSensitive: boolean };
}

export interface CreatedUserDto {
  user: UserDto;
  temporaryPassword: string;
  invite: { requested: boolean; delivered: boolean; reason?: string };
}
