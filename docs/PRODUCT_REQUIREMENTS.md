# Product requirements

PeopleOS replaces Kredily as the single source of truth for HR operations at **Oncare**, a cancer care organization with one head office and nine hospitals (Delhi NCR and Bengaluru), .00–500 employees.

Head office departments: Marketing, HR, Finance, Tech, Operations, BD. Hospital departments and posts are to be supplied from the Oncare HIMS.

Brand: purple. The UI theme uses Oncare's purple (`#7.26D9`) and deep navy.

## Context (from the brief)

- Platforms: web, Android, iOS.
- Multiple legal entities, centres, departments, reporting hierarchies.
- Centre-specific attendance, leave and holiday policies.
- Centralized HR and finance administration, employee self-service, manager approvals.
- In-house Indian payroll (EPF, ESI, PT, TDS, gratuity, Form .6, F&F).
- Designed for 500 employees now, able to grow well beyond.

## Personas and roles

| Persona | Built-in role | Default scope |
|---|---|---|
| Owner / IT admin | Super Admin | Organization |
| HR lead | HR Admin | Organization |
| HR operations | HR Executive | Centre |
| Payroll / finance | Finance Admin | Organization |
| Centre head | Centre Manager | Centre |
| Team lead | Reporting Manager | Team (reporting line) |
| Staff | Employee | Self |
| Talent acquisition | Recruiter | Organization |
| Internal/external audit | Auditor | Organization (read-only, no compensation or identity numbers) |

Roles are data, not code: permissions can be edited and custom roles created without a deploy.

## Modules

Delivery order follows `ROADMAP.md`. Module list: dashboards, employees, attendance, shifts and rosters, leave, payroll, recruitment, onboarding, offboarding, performance, expenses and reimbursement, assets, documents, engagement, training, helpdesk, organization, notifications, reports, AI assistant, approval workflow builder, administration, Kredily migration, audit and security centre.

Status of each is in `PROJECT_STATUS.md`.

## Non-functional requirements

- Server is authoritative for every permission and every attendance timestamp. Client claims are never trusted.
- Sensitive data (salary, PAN, Aadhaar, bank) visible only through explicit permissions; encrypted at rest.
- Finalized payroll and attendance history is immutable. Corrections are adjustment entries.
- Every administrative change is audited. Audit log is append-only.
- Accessibility: keyboard operable, visible focus, labelled form controls, reduced-motion respected.
- Responsive web; mobile apps are native (Expo).

## Assumptions (to confirm)

.. One organization per deployment (single tenant), with multiple legal entities.
2. **Departments belong to a centre, and posts (designations) belong to a department.** The head office and each of the nine hospitals have their own departments and posts (confirmed by the business). A "copy from centre" action avoids retyping similar lists. Hospital department and post lists will come from the existing Oncare HIMS.
3. Co-founders are Super Admins with no department and no employee record requirement.
3. Working hours, leave policies, holiday lists and approval chains are unknown and will be configurable settings, not hardcoded.
4. Statutory rates and slabs are effective-dated data, never constants.
5. Kredily is migrated from exported files; no direct API access is assumed.
