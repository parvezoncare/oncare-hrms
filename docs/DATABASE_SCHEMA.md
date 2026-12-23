# Database schema

PostgreSQL 17, Prisma 7. Schema files: `packages/database/prisma/schema/*.prisma`. Migrations: `packages/database/prisma/migrations`.

Conventions: UUIDv7 primary keys; `deletedAt` for soft delete; `@db.Date` for calendar dates; historical rows are never overwritten.

## Implemented (Phase 1–2)

| Domain | Tables |
|---|---|
| Organization | `Organization`, `LegalEntity`, `Centre` (type: HEAD_OFFICE / HOSPITAL / OTHER), `Department` (belongs to a centre; parent tree within the centre), `Designation` (a post; belongs to a department) |
| People | `Employee` (personal, contact, emergency contact, encrypted PAN / Aadhaar / bank with last-4 and keyed hashes), `Employment` (history). Employee codes come from `Organization.employeeCodePrefix / Padding / Next` |
| Access | `User`, `Role`, `Permission`, `RolePermission`, `UserRoleAssignment`, `Session`, `LoginHistory`, `PasswordResetToken` (hash only, single use) |
| Audit | `AuditLog` |

### Integrity rules beyond the Prisma schema (migration `integrity_constraints`)

- `Employment` references `(departmentId, centreId)` and `(designationId, departmentId)` through composite foreign keys, so the database guarantees an employee's department belongs to their centre and their post to their department. A department's parent must be in the same centre (composite FK). Department codes are unique per centre; post codes unique per department.
- One current `Employment` row per employee (`effectiveTo IS NULL` partial unique index).
- `effectiveTo >= effectiveFrom`; an employee cannot be their own reporting manager.
- `UserRoleAssignment` scope identifiers must match `scopeType` (CHECK); `scopeKey` gives a null-safe unique key per (user, role, scope).
- `AuditLog` rejects UPDATE and DELETE by trigger. TRUNCATE is not blocked (tests need it); production DB roles must not hold TRUNCATE on it.

### Notable columns

- `User.passwordHash`: Argon2id PHC string. `User.mfaSecretEnc`: AES-256-GCM envelope bound to the user id. `User.mfaLastStep`: last accepted TOTP step (replay defence).
- `Session.refreshHash` / `previousRefreshHash`: SHA-256 of refresh secrets; plaintext tokens are never stored.
- `Centre.legalEntityId` is immutable after creation (payroll history depends on it).

## Planned

Attendance (`AttendanceEvent`, `AttendanceDay`, `Shift`, `Roster`), leave (`LeaveType`, `LeaveLedger`, `LeaveRequest`, `Holiday`), payroll (`SalaryStructure`, `SalaryComponent`, `PayrollRun`, `PayrollRecord`, `PayrollLineItem`, `Payslip`, `StatutoryRule`, `TaxDeclaration`), approvals (`ApprovalWorkflow`, `ApprovalRequest`), recruitment, documents, expenses, assets, performance, notifications, helpdesk, training. Each arrives with its phase and a migration.
