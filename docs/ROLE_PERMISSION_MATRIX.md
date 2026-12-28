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

## Attendance, leave, shifts, documents and holidays
| Role | Attendance | Leave | Shifts | Documents | Holidays |
|---|---|---|---|---|---|
| Super Admin | everything | everything | manage | everything | manage |
| HR Admin | punch, read, manage, approve | apply, read, approve, manage | manage | read, upload, verify, manage | read, manage |
| HR Executive | punch, read, manage, approve (own centres) | apply, read, approve | manage (own centres) | read, upload, verify | read |
| Centre Manager | punch, read, manage, approve (own centre) | apply, read, approve | manage (own centre) | read | read |
| Reporting Manager | read, approve (team) | read, approve (team) | none | none | read |
| Finance Admin | read | read | none | none | read |
| Employee | punch | apply | none | read and upload (own) | read |
| Auditor | read | read | none | none (documents hold identity details) | read |
| Recruiter | none | none | none | none | read |

Nobody can approve their own leave or correction, or verify their own document, whatever they hold. Custom fields: `custom_field:manage` is held by Super Admin and HR Admin; anyone who can read employees sees the fields, and fields marked restricted need `employee:read_sensitive`.

`attendance:punch` needs the login to be linked to an employee record. When a release adds permissions to a built-in role, the API adds exactly those to existing roles on start (it remembers what it already offered), and never restores one an administrator removed. The Hospital login roles created from the HIMS roles (Doctor, Nurse and so on) start with `employee:read` and `attendance:punch` (view own profile, punch in and out); the Super Admin adds anything more in Roles and permissions.

## Expenses
| Role | Claim | Approve | Manage (categories, mark paid) |
|---|---|---|---|
| Employee | yes | – | – |
| HR Executive | yes | – | – |
| Reporting Manager | – | yes (their team) | – |
| Centre Manager | yes | yes (their centre) | – |
| Finance Admin | yes | yes | yes |
| HR Admin, Super Admin | yes | yes | yes |
Approval also depends on the flow set for expenses: a step can be the reporting manager, the manager's manager, or anyone holding a role that has `expense:approve`.
## Payroll
| Role | See own payslips | Set salaries, run payroll, export |
|---|---|---|
| Employee, HR Executive, Reporting Manager, Centre Manager | yes | – |
| HR Admin | yes | – |
| Finance Admin | yes | yes |
| Super Admin | yes | yes |
HR Admin does not manage payroll because only Finance Admin and Super Admin may see compensation. Change this on the Roles page if your process differs.
## Performance
| Role | Own goals and self review | Review the people who report to them | Run cycles, see every review, release results |
|---|---|---|---|
| Employee, Finance Admin | yes | – | – |
| Reporting Manager, Centre Manager, HR Executive | yes | yes | – |
| HR Admin, Super Admin | yes | yes | yes |
Whether someone is a person's reviewer comes from the reporting manager on their employment when the cycle starts, not from the role. When a person has no reporting manager, HR reviews them.
## Recruitment
| Role | Openings and candidates | Create openings, move candidates, offer, hire | Take interviews |
|---|---|---|---|
| Recruiter | yes | yes (hiring also needs `employee:create`, which a Recruiter does not hold) | – |
| HR Admin | yes | yes | yes |
| HR Executive | read | – | yes |
| Centre Manager, Reporting Manager | – | – | yes |
| Employee | – | – | only when asked, through the notification link |
Anyone named as an interviewer can open that candidate and give feedback whatever their role.
## Onboarding, assets, helpdesk and reports
| Role | My onboarding, my assets, raise tickets | Run onboarding | Asset register | Work on tickets | Reports |
|---|---|---|---|---|---|
| Employee, Reporting Manager, Centre Manager | yes | â€“ | â€“ | â€“ | â€“ |
| HR Executive | yes | yes | â€“ | yes | â€“ |
| HR Admin | yes | yes | yes | yes | yes (not payroll) |
| Finance Admin | yes | â€“ | â€“ | â€“ | yes, including payroll cost |
| Super Admin | yes | yes | yes | yes | all |