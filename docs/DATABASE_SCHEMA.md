# Database schema

MongoDB 7 (single-node replica set in development, a managed replica set in production), accessed through Mongoose 8. Schemas, indexes and the typed repositories are in `packages/database/src` (`schemas.ts`, `types.ts`, `repo.ts`, `database.ts`).

Conventions: UUIDv7 string `_id` (exposed as `id`, time-ordered so sorting by id breaks createdAt ties); nullable fields are stored as explicit `null`; `deletedAt` for soft delete; calendar dates stored as UTC midnight `Date`; historical rows are never overwritten. Collections and indexes are created on API start (`Database.connect()`); there are no SQL migrations. A change to an index is a change to `schemas.ts`.

## Implemented (Phase 1–2)

| Domain | Collections |
|---|---|
| Organization | `organizations`, `legalentities`, `centres` (type: HEAD_OFFICE / HOSPITAL / OTHER), `departments` (belongs to a centre; parent tree within the centre), `designations` (a post; belongs to a department, carries its `centreId`) |
| People | `employees` (personal, contact, emergency contact, encrypted PAN / Aadhaar / bank with last-4 and keyed hashes), `employments` (history). Employee codes come from `Organization.employeeCodePrefix / Padding / Next` |
| Access | `users`, `roles` (permission codes embedded in `permissions`), `userroleassignments`, `sessions`, `loginhistories`, `passwordresettokens` (hash only, single use) |
| Attendance | `attendanceevents` (append-only punches with position and distance), `attendancedays` (one derived or manual result per employee per date). Each centre carries its coordinates, punch radius and attendance policy |
| Time off | `holidays`, `leavetypes`, `leaveledgers` (every credit, use and adjustment; the balance is their sum), `leaverequests`, `regularizations` (attendance correction requests), `shifts`, `rosterentries` |
| Files and fields | `documenttypes`, `employeedocuments` (metadata; the bytes are in file storage), `customfields`; employees carry `customFields` and an optional default `shiftId` |
| Audit | `auditlogs` |

### Integrity rules

MongoDB has no foreign keys, so the rules are split between unique indexes, schema validators and the service layer. Every multi-document write runs in a transaction together with its audit entry.

Enforced by the database (unique and partial indexes):
- One current `employments` row per employee: unique index on `employeeId` restricted to `effectiveTo: null`.
- Unique: user email, employee code per organization, centre code per organization, department code per centre, post code per department, role key per organization, `(user, role, scopeKey)` per assignment.
- Unique when present (partial index on string values): employee work email, PAN hash and Aadhaar hash per organization; the employee linked to a user.

Enforced by schema validators (Mongoose, on every insert):
- `effectiveTo >= effectiveFrom`; an employee cannot be their own reporting manager.
- `userroleassignments` scope identifiers must match `scopeType`.
- `auditlogs` reject update and delete through the application layer. In production the application's MongoDB user must also be limited to `insert` and `find` on this collection, so even a compromised process cannot rewrite history.

Enforced by the services (previously composite foreign keys):
- An employment's department must belong to its centre and its post to its department (`DEPARTMENT_NOT_IN_CENTRE`, `POST_NOT_IN_DEPARTMENT`); a department's parent must be in the same centre (`PARENT_OTHER_CENTRE`); a manager chain cannot loop.
- A centre, department, post or legal entity cannot be deactivated while current employments reference it.
- A role cannot be deleted while assignments use it.

### Notable fields

- `User.passwordHash`: Argon2id PHC string. `User.mfaSecretEnc`: AES-256-GCM envelope bound to the user id. `User.mfaLastStep`: last accepted TOTP step (replay defence).
- `Session.refreshHash` / `previousRefreshHash`: SHA-256 of refresh secrets; plaintext tokens are never stored.
- `Centre.legalEntityId` is immutable after creation (payroll history depends on it).
- `Designation.centreId` is copied from its department at creation (a department never changes centre), so scope filters on posts need no join.

## Planned

Payroll (`SalaryStructure`, `SalaryComponent`, `PayrollRun`, `PayrollRecord`, `PayrollLineItem`, `Payslip`, `StatutoryRule`, `TaxDeclaration`), approvals (`ApprovalWorkflow`, `ApprovalRequest`), recruitment, documents, expenses, assets, performance, notifications, helpdesk, training. Each is a new schema in `packages/database/src/schemas.ts`.
