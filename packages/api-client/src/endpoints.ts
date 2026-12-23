import type {
  ActiveSessionDto,
  AttendanceDayDto,
  AttendanceMonthDto,
  AttendanceTodayDto,
  TeamAttendanceDto,
  AuditLogDto,
  CentreDto,
  CreatedUserDto,
  DepartmentDto,
  DesignationDto,
  EmployeeDto,
  EmployeeListItemDto,
  EmploymentDto,
  ImportResultDto,
  OrgChartDto,
  ImportTemplateDto,
  LegalEntityDto,
  LoginHistoryDto,
  LoginResponse,
  OrganizationDto,
  Paginated,
  RoleDto,
  SessionUserDto,
  SetupSummaryDto,
  UserDto,
} from "@peopleos/shared-types";
import type { ApiClient, Query } from "./client";

/** Typed wrappers over the REST API. Request bodies are validated by the shared zod schemas. */
export function createEndpoints(c: ApiClient) {
  const crud = <T>(base: string) => ({
    list: (q?: Query) => c.get<Paginated<T>>(base, q),
    get: (id: string) => c.get<T>(`${base}/${id}`),
    create: (body: unknown) => c.post<T>(base, body),
    update: (id: string, body: unknown) => c.put<T>(`${base}/${id}`, body),
    setActive: (id: string, isActive: boolean) => c.patch<T>(`${base}/${id}/active`, { isActive }),
  });

  return {
    auth: {
      login: (body: { email: string; password: string; clientType?: "WEB" | "MOBILE" }) =>
        c.post<LoginResponse>("/auth/login", body, { noRefresh: true }),
      mfaLogin: (body: { mfaToken: string; code: string; clientType?: "WEB" | "MOBILE" }) =>
        c.post<LoginResponse>("/auth/mfa/login", body, { noRefresh: true }),
      me: () => c.get<SessionUserDto>("/auth/me"),
      forgotPassword: (email: string) => c.post<{ status: string }>("/auth/forgot-password", { email }, { noRefresh: true }),
      resetPassword: (token: string, newPassword: string) => c.post<void>("/auth/reset-password", { token, newPassword }, { noRefresh: true }),
      logout: () => c.post<void>("/auth/logout"),
      changePassword: (body: { currentPassword: string; newPassword: string }) => c.post<void>("/auth/change-password", body),
      mfaSetup: () => c.post<{ secret: string; otpauthUrl: string }>("/auth/mfa/setup"),
      mfaEnable: (code: string) => c.post<void>("/auth/mfa/enable", { code }),
      mfaDisable: (password: string, code: string) => c.post<void>("/auth/mfa/disable", { password, code }),
      sessions: () => c.get<{ items: ActiveSessionDto[] }>("/auth/sessions"),
      revokeSession: (id: string) => c.delete<void>(`/auth/sessions/${id}`),
      revokeOtherSessions: () => c.post<{ revoked: number }>("/auth/sessions/revoke-others"),
      loginHistory: () => c.get<{ items: LoginHistoryDto[] }>("/auth/login-history"),
    },
    organization: {
      get: () => c.get<OrganizationDto>("/organization"),
      update: (body: unknown) => c.put<OrganizationDto>("/organization", body),
      setupSummary: () => c.get<SetupSummaryDto>("/organization/setup-summary"),
    },
    legalEntities: crud<LegalEntityDto>("/legal-entities"),
    centres: {
      ...crud<CentreDto>("/centres"),
      copyDepartments: (targetCentreId: string, body: { sourceCentreId: string; includeDesignations: boolean }) =>
        c.post<{ departmentsCreated: number; designationsCreated: number; skipped: number }>(`/centres/${targetCentreId}/copy-departments`, body),
    },
    departments: crud<DepartmentDto>("/departments"),
    designations: crud<DesignationDto>("/designations"),
    users: {
      list: (q?: Query) => c.get<Paginated<UserDto>>("/users", q),
      create: (body: unknown) => c.post<CreatedUserDto>("/users", body),
      setStatus: (id: string, status: "ACTIVE" | "DISABLED") => c.patch<UserDto>(`/users/${id}/status`, { status }),
      replaceGrants: (id: string, grants: unknown[]) => c.put<UserDto>(`/users/${id}/grants`, { grants }),
      resetPassword: (id: string) => c.post<{ temporaryPassword: string }>(`/users/${id}/reset-password`),
      resetMfa: (id: string) => c.post<void>(`/users/${id}/reset-mfa`),
      revokeSessions: (id: string) => c.post<{ revoked: number }>(`/users/${id}/revoke-sessions`),
      loginHistory: (id: string) => c.get<{ items: LoginHistoryDto[] }>(`/users/${id}/login-history`),
    },
    roles: {
      list: () => c.get<{ items: RoleDto[] }>("/roles"),
      catalog: () => c.get<{ items: { code: string; module: string; description: string }[] }>("/permissions"),
      create: (body: unknown) => c.post<RoleDto>("/roles", body),
      setPermissions: (id: string, permissions: string[]) => c.put<RoleDto>(`/roles/${id}/permissions`, { permissions }),
      remove: (id: string) => c.delete<void>(`/roles/${id}`),
    },
    system: {
      emailStatus: () => c.get<{ configured: boolean; from: string }>("/system/email"),
      sendTestEmail: (to?: string) => c.post<{ to: string; delivered: boolean; reason: string | null }>("/system/email/test", to ? { to } : {}),
    },
    attendance: {
      punch: (body: { latitude?: number | null; longitude?: number | null; accuracy?: number | null; source?: "WEB" | "MOBILE" }) => c.post<AttendanceTodayDto>("/attendance/punch", body),
      today: () => c.get<AttendanceTodayDto>("/attendance/me/today"),
      me: (q?: Query) => c.get<AttendanceMonthDto>("/attendance/me", q),
      team: (q?: Query) => c.get<TeamAttendanceDto>("/attendance/team", q),
      employee: (id: string, q?: Query) => c.get<AttendanceMonthDto>(`/attendance/employees/${id}`, q),
      setManual: (id: string, date: string, body: unknown) => c.put<AttendanceDayDto>(`/attendance/employees/${id}/days/${date}`, body),
      clearManual: (id: string, date: string) => c.delete<AttendanceDayDto>(`/attendance/employees/${id}/days/${date}/manual`),
    },
    employees: {
      list: (q?: Query) => c.get<Paginated<EmployeeListItemDto>>("/employees", q),
      get: (id: string) => c.get<EmployeeDto>(`/employees/${id}`),
      create: (body: unknown) => c.post<EmployeeDto>("/employees", body),
      update: (id: string, body: unknown) => c.put<EmployeeDto>(`/employees/${id}`, body),
      transfer: (id: string, body: unknown) => c.post<EmployeeDto>(`/employees/${id}/transfer`, body),
      history: (id: string) => c.get<{ items: EmploymentDto[] }>(`/employees/${id}/employment-history`),
      setStatus: (id: string, status: "ACTIVE" | "ARCHIVED") => c.patch<EmployeeDto>(`/employees/${id}/status`, { status }),
      orgChart: (q?: Query) => c.get<OrgChartDto>("/employees/org-chart", q),
    importTemplate: () => c.get<ImportTemplateDto>("/employees/import/template"),
    importCsv: (csv: string, dryRun: boolean) => c.post<ImportResultDto>("/employees/import", { csv, dryRun }),
    createLogin: (id: string, sendInvite: boolean) => c.post<CreatedUserDto>(`/employees/${id}/login`, { sendInvite }),
    },
    audit: {
      list: (q?: Query) => c.get<Paginated<AuditLogDto>>("/audit-logs", q),
    },
  };
}

export type PeopleOsApi = ReturnType<typeof createEndpoints>;
