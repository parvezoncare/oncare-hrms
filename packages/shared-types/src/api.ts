import type { PermissionCode } from "./permissions";
import type { RoleKey, ScopeType } from "./roles";

/** Error envelope returned by every failing API call. */
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface GrantDto {
  roleKey: string;
  scopeType: ScopeType;
  legalEntityId: string | null;
  centreId: string | null;
}

export interface SessionUserDto {
  id: string;
  email: string;
  displayName: string;
  employeeId: string | null;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  grants: GrantDto[];
  /** Permission codes held in at least one scope. UI hint only; the API re-checks every call. */
  permissions: PermissionCode[];
}

export type LoginResponse =
  | { status: "AUTHENTICATED"; user: SessionUserDto; accessToken?: string; refreshToken?: string }
  | { status: "MFA_REQUIRED"; mfaToken: string };

export interface RoleSummaryDto {
  id: string;
  key: RoleKey | string;
  name: string;
  description: string | null;
  isSystem: boolean;
}
