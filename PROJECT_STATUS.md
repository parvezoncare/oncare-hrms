# Oncare HRMS (PeopleOS) — Project status

Legend: **Tested** = automated tests pass. **Built, untested** = code exists, no automated test. **Planned** = not started.

## Verification snapshot

| Check | Result |
|---|---|
| `pnpm turbo run build typecheck test` | 20/20 tasks pass |
| Shared packages (Vitest) | business-rules 31, validation 44, api-client 9 |
| API unit + integration (Jest, real MongoDB `peopleos_test`) | 221 tests, 15 suites pass |
| Browser E2E (Playwright, real API + web + test DB) | 41 tests pass |

## Done and tested

**Foundation**
- Monorepo (pnpm + Turborepo), Docker dev MongoDB replica set (27018) and Redis (6380), own containers separate from other projects.
- Design system: Oncare purple and white theme, Lexend font, official Oncare logo, white sidebar with purple active state, command palette (Ctrl+K), breadcrumbs, skeletons, empty states, toasts, confirm dialogs, data tables, mobile drawer, keyboard skip link.

**Access and security**
- Sign-in with Argon2id, lockout, login history, rotating refresh tokens with theft detection, immediate session revocation, CSRF defence for web cookies, bearer tokens for mobile.
- TOTP two-step verification, secret encrypted at rest.
- **Email templates** (Oncare logo embedded, plain-text twin, IST times, escaped names): welcome/set password, reset password, password changed notice, test email. Company profile has an Email card showing whether SMTP is connected and a Send test email button. See `docs/EMAIL.md`.
- Password rule: 8 to 128 characters with upper case, lower case, number and symbol; show/hide on every password field.
- **Forgot password and invitation emails through Nodemailer** (single-use links, only a hash stored, all sessions revoked on reset, same answer for known and unknown emails). Without `SMTP_HOST` nothing is sent: development logs the message, tests capture it, and the screen tells the administrator.
- RBAC: permission catalog, 9 built-in roles, custom roles, scoped grants (organization, centre, team, self; legal-entity scope exists internally), privilege-escalation guard, last-Super-Admin guard, append-only audit log.

**Organization (single company: Oncare)**
- Company profile with statutory details (PAN, TAN, GSTIN, CIN, address). No "legal entity" concept for users; one is kept internally for payroll.
- Centres with type (head office / hospital / other). Departments belong to a centre, posts to a department; copy departments and posts from one centre to another; centre-scoped administration.

**People (Phase 3, first slice)**
- Employee directory with search and filters, add employee, profile, edit, transfer with employment history, archive and restore, create sign-in for an employee.
- Employee code generated per organization settings: **ONC-001, ONC-002 …** (prefix, padding and counter are settings). Concurrent hires get distinct codes.
- Mandatory details enforced: first name, last name, gender, date of birth (18+), mobile, joining date, centre, department, post, employment type. Aadhaar checksum, PAN, IFSC, mobile format validated.
- PAN, Aadhaar and bank account stored encrypted; masked unless the viewer has permission; duplicate PAN and Aadhaar detected without decrypting; audit entries never contain these values.
- Scope: centre-scoped HR sees only their centre; reporting managers see their team; employees see themselves.
- Department-in-centre and post-in-department are enforced by the services (MongoDB has no foreign keys) and covered by tests.
- **Bulk import** of employees from CSV (web page Employees > Import and `pnpm --filter @peopleos/api import:employees`): template with your real centres and posts, check-before-save preview, per-line errors, keeps old employee codes, manager by code, up to 2,000 rows, every row audited.
- **Org chart** (Employees > Org chart): reporting tree, limited by the viewer's scope, filter by centre.
**Attendance (Phase 4, first slice)**
- Punch in and out from the browser. Each centre has coordinates, a punch radius (default 100 m), work hours, grace minutes, full-day and half-day minutes and weekly offs. The server uses its own clock, decides IN or OUT, checks the distance (haversine) and refuses vague locations; a second tap within 30 seconds is ignored.
- Day results: Present, Half day, Absent (weekly offs and past absences are implied), late minutes. My attendance (month calendar) and Team attendance (daily roster with counts and filters, limited by scope).
- Manual attendance: HR or the centre manager sets or corrects a day with a mandatory reason; it is audited and marked "Set by HR"; it can be reverted to the recorded punches. Punches themselves are append-only.
- Not yet: selfie capture and storage, leave and holidays (days show weekly off or absent only), regularisation requests with approval, shifts and rosters, mobile app.

## Built to confirm with you

- Employee code format `ONC-001` is provisional, as agreed.
- Session lifetimes (web 12 h, mobile 30 d) and lockout (5 attempts, 15 min) are my assumptions.

## Not started (Planned)

- Custom fields, employee documents, export of employees.
- Shifts, rosters, holidays and selfie for attendance; **leave**; **approval workflow builder**.
- **Payroll** and statutory rules engine (needs a finance reviewer).
- **Mobile app** (`apps/mobile` is an empty placeholder).
- Recruitment, onboarding/offboarding, expenses, assets, performance, helpdesk, engagement, reports, AI assistant, Kredily migration centre, notifications beyond email.
- Role-specific dashboards for managers and employees (after the Super Admin and HR screens).

See `docs/FEATURE_PARITY.md` for the Darwinbox / Kredily / Frappe HR comparison and build order.

## Known gaps

1. MFA recovery codes are not built; an administrator can reset a lost device.
2. Redis/BullMQ are provisioned but unused until background jobs arrive.
3. ESLint is not configured; strict TypeScript is the gate. Sentry is an env placeholder. CI/CD and production Dockerfiles are not written.
4. Hospital centre addresses for Varthur and Kalyan Nagar have no PIN code, and centre latitude/longitude are not filled in yet, so punching is not geofenced until you add them in Organization > Centres.
5. Payroll will not be marked production-ready without independent statutory and financial validation.
6. The code is in git (github.com/parvezoncare/oncare-hrms). No production deployment or real employee import has been performed.
