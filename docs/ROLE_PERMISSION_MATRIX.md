# Role and permission matrix

Source of truth: `packages/shared-types/src/permissions.ts` and `roles.ts`. After first seeding the database is authoritative; administrators may change role permissions in the UI. A test (`contract.spec.ts`) keeps the catalog and system roles consistent.

Scope = where an assignment applies: Org (organization), LE (legal entity), Centre, Team, Self.

| Role | Default scope | Organization | Legal entity / Centre / Dept / Designation | Employee | Users | Roles | Audit |
|---|---|---|---|---|---|---|---|
| Super Admin | Org | read, manage | read, manage | all incl. sensitive and compensation | read, manage | read, manage | read |
| HR Admin | Org | read, manage | read, manage | read, create, update, archive, sensitive | read, manage | read | – |
| HR Executive | Centre | read | read | read, create, update | – | – | – |
| Finance Admin | Org | read | read | read, compensation | – | – | – |
| Centre Manager | Centre | read | read | read | – | – | – |
| Reporting Manager | Team | – | – | read | – | – | – |
| Employee | Self | – | – | read | – | – | – |
| Recruiter | Org | read | read | – | – | – | – |
| Auditor | Org | read | read | read | read | read | read |

Rules worth knowing:

- User, role and audit-log administration need an **organization-wide** assignment. A centre-scoped holder is refused.
- `employee:read_sensitive` (PAN, Aadhaar, bank) is held only by Super Admin and HR Admin. `employee:read_compensation` only by Super Admin and Finance Admin. Auditor deliberately has neither.
- Permissions for attendance, leave, payroll, recruitment and other modules are added to these roles when each module ships.

## Attendance permissions
| Role | punch (self) | read | manage (mark or correct) |
|---|---|---|---|
| Super Admin | yes | yes | yes |
| HR Admin, HR Executive | yes | yes | yes |
| Centre Manager | yes | yes | yes (own centre) |
| Finance Admin | no | yes | no |
| Reporting Manager | no | yes (team) | no |
| Employee | yes | no | no |
| Auditor | no | yes | no |
| Recruiter | no | no | no |

`attendance:punch` needs the login to be linked to an employee record. When a release adds permissions to a built-in role, the API adds exactly those to existing roles on start (it remembers what it already offered), and never restores one an administrator removed. The Hospital login roles created from the HIMS roles (Doctor, Nurse and so on) start with `employee:read` and `attendance:punch` (view own profile, punch in and out); the Super Admin adds anything more in Roles and permissions.
