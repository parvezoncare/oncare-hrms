# API reference (v1)

Base path `/api/v1`. JSON only. Health endpoints are unversioned: `GET /api/health` (liveness), `GET /api/health/ready` (database reachable).

## Conventions

- **Auth**: `Authorization: Bearer <accessToken>` (mobile/API) or httpOnly cookie `po_at` (web). Cookie-authenticated writes also need header `x-peopleos-client: web` and an allowed `Origin`.
- **Errors**: `{ "error": { "code", "message", "details?", "requestId" } }`. `422 VALIDATION_FAILED` carries `details: [{ path, message }]`. Other codes: `UNAUTHENTICATED`, `INVALID_TOKEN`, `SESSION_REVOKED`, `FORBIDDEN`, `PRIVILEGE_ESCALATION`, `PASSWORD_CHANGE_REQUIRED`, `CSRF_REJECTED`, `NOT_FOUND`, `ALREADY_EXISTS`, `ACCOUNT_LOCKED` (423), `RATE_LIMITED` (429), plus domain codes such as `CENTRE_IN_USE`, `LAST_SUPER_ADMIN`.
- **Lists**: `?page=&pageSize=(max 100)&search=` return `{ items, page, pageSize, total }`.
- **Request id**: `x-request-id` is accepted or generated and echoed.
- Out-of-scope resources answer **404**, not 403, on read paths.

## Auth

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login` | `{ email, password, clientType: WEB\|MOBILE }`. Returns `AUTHENTICATED` (web: cookies; mobile: tokens in body) or `MFA_REQUIRED` + `mfaToken` |
| POST | `/auth/mfa/login` | `{ mfaToken, code, clientType }` |
| POST | `/auth/refresh` | Cookie (web, with client header) or `{ refreshToken }`. Rotates; reuse of a retired token revokes the session |
| POST | `/auth/logout` | |
| GET | `/auth/me` | Session user, grants, permission hints |
| POST | `/auth/change-password` | Revokes other sessions |
| POST | `/auth/mfa/setup` · `/mfa/enable` · `/mfa/disable` | TOTP |
| GET/DELETE | `/auth/sessions`, `/auth/sessions/:id` · POST `/auth/sessions/revoke-others` | Own sessions |
| GET | `/auth/login-history` | Own history |

## Password reset and invitations (public)

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/forgot-password` | `{ email }`. Always `202`, whether or not the email exists. Registered active users get a single-use link valid 30 minutes |
| POST | `/auth/reset-password` | `{ token, newPassword }`. `204`. Invalid, used or expired tokens answer `400 INVALID_RESET_TOKEN`. Revokes all sessions |

`POST /users` accepts `sendInvite` (default true) and returns `invite: { requested, delivered, reason? }`. Invitation links are valid 72 hours. The password itself is never emailed.

## Employees (scope follows the employee's current centre, team or self)

| Method | Path | Permission |
|---|---|---|
| GET | `/employees` (`search, centreId, departmentId, status, employmentType`) | employee:read |
| GET | `/employees/:id`, `/employees/:id/employment-history` | employee:read. Identity and bank values are masked unless the caller has employee:read_sensitive for that employee |
| POST | `/employees` | employee:create (+ employee:read_sensitive to send PAN, Aadhaar, bank). Generates the employee code |
| PUT | `/employees/:id` | employee:update. Sensitive fields are replace-only; blank keeps the stored value |
| POST | `/employees/:id/transfer` | employee:update in both the old and the new centre. Closes the current terms the day before `effectiveFrom` |
| PATCH | `/employees/:id/status` | employee:archive. Refused while active employees report to this person; archiving disables a linked sign-in |
| POST | `/employees/:id/login` | user:manage + role:manage. Creates an Employee-role sign-in and emails an invitation |

Mandatory on create: firstName, lastName, gender, dateOfBirth (18+), mobile, dateOfJoining, centreId, departmentId, designationId, employmentType.

## Organization (permission in brackets)

| Resource | Endpoints |
|---|---|
| Company | `GET /organization` [organization:read], `PUT /organization` [organization:manage], `GET /organization/setup-summary` |
| Legal entities | `GET/POST /legal-entities`, `GET/PUT /legal-entities/:id`, `PATCH /legal-entities/:id/active` [legal_entity:read/manage] |
| Centres | `GET/POST /centres` (`?legalEntityId=`), `GET/PUT /centres/:id`, `PATCH /centres/:id/active` [centre:read/manage] |
| Departments | `/departments` (`?centreId=`); body `{ centreId, code, name, parentId? }` [department:read/manage]. Scope follows the owning centre |
| Posts (designations) | `/designations` (`?centreId=&departmentId=`); body `{ departmentId, code, name, level }` [designation:read/manage]. Scope follows the department's centre |
| Copy | `POST /centres/:id/copy-departments` `{ sourceCentreId, includeDesignations }` [department:manage on the target, read on the source]. Skips codes that already exist; returns `{ departmentsCreated, designationsCreated, skipped }` |

`code` is immutable after creation; a centre's `legalEntityId`, a department's `centreId` and a post's `departmentId` are immutable. Centre `type` is editable. Deactivation is refused while active children or current employees exist.

## Administration

| Method | Path | Permission |
|---|---|---|
| GET | `/users` (`?status=ACTIVE\|DISABLED\|LOCKED`), `/users/:id` | user:read (organization-wide) |
| POST | `/users` | user:manage (+ role:manage for grants). Returns `{ user, temporaryPassword }` once |
| PATCH | `/users/:id/status` | user:manage |
| PUT | `/users/:id/grants` | role:manage |
| POST | `/users/:id/reset-password`, `/reset-mfa` | user:manage |
| POST | `/users/:id/revoke-sessions` | session:revoke_any |
| GET | `/users/:id/login-history` | user:read |
| GET | `/permissions`, `/roles` | role:read |
| POST | `/roles`; PUT `/roles/:id/permissions`; DELETE `/roles/:id` | role:manage |
| GET | `/audit-logs` (`action, entityType, entityId, actorUserId, from, to, search`) | audit:read (organization-wide) |

Grants are `{ roleId, scopeType, legalEntityId?, centreId? }`. A caller can grant only roles whose permissions they hold in a scope covering the grant.

## Employees
| Method | Path | Permission |
|---|---|---|
| GET | `/employees` (`search, centreId, departmentId, status, employmentType, page, pageSize`), `/employees/:id`, `/employees/:id/employment-history` | employee:read (scoped) |
| POST | `/employees` | employee:create (+ employee:read_sensitive when PAN, Aadhaar or bank values are sent) |
| PUT | `/employees/:id`; POST `/employees/:id/transfer` | employee:update |
| PATCH | `/employees/:id/status` | employee:archive |
| POST | `/employees/:id/login` | user:manage and role:manage |
| GET | `/employees/org-chart` (`centreId`) | employee:read (scoped). Returns `{ truncated, items: [{ id, employeeCode, name, designation, department, centre, managerId }] }` |
| GET | `/employees/import/template` | employee:create. Returns `{ filename, csv, notes }` with example rows from your real centres, departments and posts |
| POST | `/employees/import` `{ csv, dryRun }` | employee:create. `dryRun: true` only checks the file. Each row goes through the same checks, scope rules and audit as the hiring form; bad rows are reported by line and column and do not stop the rest. At most 2,000 rows |

The same import runs from the command line: `pnpm --filter @peopleos/api import:employees <file.csv> [--apply] [--as email]` (check-only unless `--apply`).

## Attendance
| Method | Path | Permission |
|---|---|---|
| POST | `/attendance/punch` `{ latitude?, longitude?, accuracy?, source }` | attendance:punch. The server picks IN or OUT and uses its own clock. At a centre with coordinates the position is required and must be within the centre's radius (`OUTSIDE_GEOFENCE`, `LOCATION_REQUIRED`, `LOCATION_INACCURATE`); a second punch within 30 seconds is refused (`TOO_SOON`) |
| GET | `/attendance/me/today`, `/attendance/me?month=YYYY-MM` | attendance:punch (your own employee record) |
| GET | `/attendance/team?date&centreId&status&search&page&pageSize` | attendance:read (scoped): the daily roster with counts |
| GET | `/attendance/employees/:id?month=` | attendance:read over that employee (404 otherwise) |
| PUT | `/attendance/employees/:id/days/:date` `{ status, inTime?, outTime?, reason }` | attendance:manage over that employee. Reason is required and audited |
| DELETE | `/attendance/employees/:id/days/:date/manual` | attendance:manage. Goes back to the recorded punches |

Punches are append-only; HR corrects a day with a manual entry, never by editing a punch. Days are decided from each centre's policy (work hours, grace, full and half day minutes, weekly offs, punch radius), set on the centre.

Planned modules add endpoints in later phases; this file is updated with each.
