import type { ScopeType } from "./roles";
import type { CentreType, UserStatus } from "./enums";

/** Response shapes of the API (dates are ISO strings on the wire). */

export interface OrganizationDto {
  id: string;
  name: string;
  legalName: string | null;
  timezone: string;
  fiscalYearStartMonth: number;
  brandColor: string;
  // Company statutory identity (stored on the company's single legal-entity row)
  pan: string | null;
  tan: string | null;
  gstin: string | null;
  cin: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
}

export interface SetupSummaryDto {
  legalEntities: number;
  centres: number;
  departments: number;
  designations: number;
  users: number;
  employees: number;
}

export interface LegalEntityDto {
  id: string;
  code: string;
  name: string;
  legalName: string;
  pan: string | null;
  tan: string | null;
  gstin: string | null;
  cin: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  isActive: boolean;
  _count?: { centres: number };
}

export interface CentreDto {
  id: string;
  code: string;
  name: string;
  type: CentreType;
  legalEntityId: string;
  legalEntity?: { id: string; name: string; code: string };
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  timezone: string;
  latitude: number | null;
  longitude: number | null;
  geofenceRadiusM: number;
  workStart: string;
  workEnd: string;
  graceMinutes: number;
  fullDayMinutes: number;
  halfDayMinutes: number;
  weeklyOffs: number[];
  requireSelfie: boolean;
  isActive: boolean;
}

export interface DepartmentDto {
  id: string;
  centreId: string;
  centre?: { id: string; name: string; code: string };
  code: string;
  name: string;
  parentId: string | null;
  parent?: { id: string; name: string; code: string } | null;
  isActive: boolean;
}

export interface DesignationDto {
  id: string;
  departmentId: string;
  department?: { id: string; name: string; code: string; centre: { id: string; name: string; code: string } };
  code: string;
  name: string;
  level: number;
  isActive: boolean;
}

export interface UserGrantDto {
  id: string;
  scopeType: ScopeType;
  legalEntityId: string | null;
  centreId: string | null;
  role: { id: string; key: string; name: string };
  centre: { id: string; name: string; code: string } | null;
}

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
  status: UserStatus;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  employeeId: string | null;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  createdAt: string;
  grants: UserGrantDto[];
}

export interface RoleDto {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  assignmentCount: number;
  permissions: string[];
}

export interface AuditLogDto {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  changes: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  createdAt: string;
}

export interface ActiveSessionDto {
  id: string;
  clientType: "WEB" | "MOBILE";
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

export interface LoginHistoryDto {
  id: string;
  success: boolean;
  failureReason: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}
