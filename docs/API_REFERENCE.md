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
| POST | `/attendance/punch` `{ latitude?, longitude?, accuracy?, place?, source }` | attendance:punch. `place` is a readable name (160 characters at most) that the phone looked up for the position; it is saved only when a position is sent. The server picks IN or OUT and uses its own clock. At a centre with coordinates the position is required and must be within the centre's radius (`OUTSIDE_GEOFENCE`, `LOCATION_REQUIRED`, `LOCATION_INACCURATE`); a second punch within 30 seconds is refused (`TOO_SOON`) |
| GET | `/attendance/me/today`, `/attendance/me?month=YYYY-MM` | attendance:punch (your own employee record). The month view also gives each day `inPlace` and `outPlace` (`label`, `latitude`, `longitude`, `distanceM`, `withinGeofence`) for the first punch-in and the last punch-out; `label` is the phone's `place`, else the centre's name when the punch was inside its geofence. Today's punches carry `placeName`. |
| GET | `/attendance/team?date&centreId&status&search&page&pageSize` | attendance:read (scoped): the daily roster with counts |
| GET | `/attendance/employees/:id?month=` | attendance:read over that employee (404 otherwise) |
| PUT | `/attendance/employees/:id/days/:date` `{ status, inTime?, outTime?, reason }` | attendance:manage over that employee. Reason is required and audited |
| DELETE | `/attendance/employees/:id/days/:date/manual` | attendance:manage. Goes back to the recorded punches |

`POST /attendance/punch` also accepts `selfie` (a JPEG data URL, 300 KB at most); a centre with "Selfie with each punch" set refuses a punch without one (`SELFIE_REQUIRED`). `GET /attendance/employees/:id/events?date=` lists punches with `hasSelfie`; `GET /attendance/events/:eventId/selfie` returns the photo to the person or someone with attendance:read over them. A punch-in still open from before midnight (night shift) is closed by the next punch and counts on the day it started; an IN older than 18 hours is treated as a forgotten punch-out.

Punches are append-only; HR corrects a day with a manual entry, never by editing a punch. Days are decided from each centre's policy (work hours, grace, full and half day minutes, weekly offs, punch radius), set on the centre.

### Attendance corrections, leave and approvals
| Method | Path | Permission |
|---|---|---|
| POST | `/attendance/regularizations` `{ date, status, inTime?, outTime?, reason }` | attendance:punch. Last 30 days, one waiting request per day |
| GET | `/attendance/regularizations/me` | attendance:punch |
| POST | `/attendance/regularizations/:id/decision` `{ decision: APPROVE or REJECT, note }`; `/cancel` | attendance:approve over the employee (reject needs a note; nobody decides their own). Approval writes the manual day with the approver in the audit log |
| GET/POST/PUT/PATCH | `/leave-types`, `/leave-types/:id`, `/leave-types/:id/active` | list: leave:apply or leave:manage; changes: leave:manage |
| GET | `/leave/me/balances`, `/leave/me/requests` | leave:apply |
| GET | `/leave/employees/:id/balances` | leave:read over the employee |
| POST | `/leave/adjustments` `{ employeeId, leaveTypeId, days, note }` | leave:manage over the employee; note is required and audited; balance cannot go below zero |
| POST | `/leave/requests` `{ leaveTypeId, fromDate, toDate, halfDay?, reason }` | leave:apply. Counts working days only (weekly offs, roster days off and holidays excluded); refuses overlaps, too little balance, dates before joining or more than 60 days back, and requests across two leave years |
| POST | `/leave/comp-off-claims` `{ workedDate, halfDay?, reason }` | leave:apply. The worked date must be a weekly off or holiday for the person and have attendance (a half-day of attendance earns 0.5). Claims are listed as leave requests with `kind: COMP_OFF`; approval credits the Compensatory off leave type |
| POST | `/leave/encashments` `{ leaveTypeId, days, reason }` | leave:apply. Only for types marked encashable, within `maxEncashDays` a leave year and the available balance. Listed with `kind: ENCASHMENT`; approval writes a negative ledger adjustment. Approved comp-off claims and encashments cannot be cancelled by the employee |
| POST | `/leave/requests/:id/decision`; `/cancel` | decision: leave:approve over the employee, never your own. Approval re-checks the balance and writes a ledger entry. Cancel: the owner (pending, or approved and not yet started) or leave:manage (any approved) |
| GET | `/approvals` (`status, type, page, pageSize`), `/approvals/summary` | leave:approve and/or attendance:approve: one inbox for leave and corrections from the people you may decide for |

Leave balances are a ledger (`leaveledgers`): monthly or yearly credits created on demand and idempotently, carry-forward up to each type's limit, used and reversed days, and manual adjustments. The leave year starts in the company's financial-year start month (April by default). Tracking starts in the leave year the system went live; earlier balances come from HR as opening adjustments.

### Holidays, shifts and rosters
| Method | Path | Permission |
|---|---|---|
| GET | `/holidays?year&centreId` | holiday:read |
| POST/PUT/DELETE | `/holidays`, `/holidays/:id` | holiday:manage (organization-wide) |
| GET/POST/PUT/PATCH | `/shifts`, `/shifts/:id`, `/shifts/:id/active` | list: shift:manage or attendance:read; changes: shift:manage (organization-wide). A shift ending earlier than it starts runs past midnight |
| GET/PUT | `/shifts/roster` (`centreId, weekStart`) `{ entries: [{ employeeId, date, value }] }` | shift:manage over each employee. `value` is a shift id, `OFF` or `DEFAULT` |
| PUT | `/shifts/default/:employeeId` `{ shiftId }` | shift:manage over the employee |

Which hours apply to a person on a date: the roster entry for that date (a shift, or a day off), then their default shift, then the centre's hours and weekly offs. Attendance days, lateness, leave day counts and the monthly view all follow this.

### Documents and custom fields
| Method | Path | Permission |
|---|---|---|
| GET/POST/PUT/PATCH | `/document-types`, `/document-types/:id`, `/document-types/:id/active` | list: any document permission; changes: document:manage |
| GET | `/employees/:id/documents` | document:read over the employee. Returns the files and the mandatory types still missing |
| POST | `/employees/:id/documents` (multipart: `file`, `documentTypeId`, `title?`, `expiryDate?`) | document:upload over the employee (yourself, or people you manage). 8 MB; PDF, JPEG, PNG, WebP or .docx, recognised by their first bytes, not their names |
| GET | `/documents/:docId/file` | document:read. Always a download; every download is audited |
| POST | `/documents/:docId/verify` `{ status: VERIFIED or REJECTED, reason }` | document:verify over the employee, never your own document |
| DELETE | `/documents/:docId` | the uploader while unverified, or document:manage. Marks it deleted; the file is kept |
| GET/POST/PUT/PATCH | `/custom-fields`, `/custom-fields/:id`, `/custom-fields/:id/active` | list: employee:read; changes: custom_field:manage. Key and type never change |

`customFields` on employee create and update is an object of values by field key (`null` clears one). Values are checked against the field type, required fields are enforced on hiring, and restricted fields need employee:read_sensitive to read or change.

Planned modules add endpoints in later phases; this file is updated with each.

## Notifications and approval flows

| Method | Path | Notes |
|---|---|---|
| GET | `/notifications?page&pageSize&unread` | The caller's own notifications, newest first. Shown under the bell |
| GET | `/notifications/unread-count` | `{ unread }`. The web app checks it every minute |
| POST | `/notifications/:id/read`; `/notifications/read-all` | Only the owner can mark their notifications read |
| GET | `/approval-flows` | organization:read. The flow for each kind (`LEAVE`, `COMP_OFF`, `ENCASHMENT`, `REGULARIZATION`, `SEPARATION`, `EXPENSE`) and the roles that can be chosen. `isDefault: true` means the reporting manager alone decides |
| PUT | `/approval-flows/:kind` `{ steps: [{ approver: MANAGER or SKIP_LEVEL or ROLE, roleKey?, minDays }] }` | organization:manage. Up to 5 steps; step 1 must apply to every request; a ROLE step needs a role that holds the approve permission for that kind. An empty list restores the default. Audited |

How a request moves: when it is made it copies the steps of the flow that apply to its size (`minDays`) and that someone can carry out (a skip-level step is dropped when the person's manager has no manager). Each decision is recorded in the request's trail. Approving a step that is not the last passes the request on and tells the next approvers; rejecting at any step ends it. Leave, comp-off, encashment and attendance correction responses carry `approval: { step, steps: [{ label }], trail }`. The manager step is decided by anyone whose access covers the person (or their named leave approver), except through a role that decides a later step. The inbox (`GET /approvals?status=PENDING`) lists only what is waiting at a step the caller decides.

Notifications are created when a request is made or passed on (to the people who decide that step) and when it is decided (to the person who asked). Each is also emailed when SMTP is configured.

## Probation, exits and letters

| Method | Path | Notes |
|---|---|---|
| GET | `/probation?withinDays=60` | employee:read, within the caller's scope. Active people with a probation end date and no confirmation, soonest first. `daysLeft` is negative once probation is over |
| POST | `/probation/:employeeId` `{ action: CONFIRM or EXTEND, date?, extendTo?, note? }` | employee:update. CONFIRM sets the confirmation date (today by default); EXTEND moves the end of probation later. The employee is notified |
| GET | `/separations/me` | The caller's own exits |
| POST | `/separations/resign` `{ lastWorkingDate, reason }` | leave:apply. Goes through the SEPARATION approval flow (decided by people who approve leave); one exit in progress per person |
| POST | `/separations` `{ employeeId, type, lastWorkingDate, reason }` | employee:archive over the person. HR ends someone's employment (resignation, termination, absconding; for absconding the last working day is the day HR records it). Approved straight away; the person is "serving notice". Not for yourself |
| GET | `/separations?status` | employee:archive. Exits in the caller's scope |
| POST | `/separations/:id/decision`; `/cancel` | decision: leave:approve, through the approval flow, never your own. Cancel: the employee while waiting, or HR (also an approved exit, which puts the person back to active) |
| GET | `/separations/:id/summary` | Leave balances left, requests still waiting, active reports |
| PUT | `/separations/:id/checklist/:key` `{ done, note? }` | HR ticks the exit formalities |
| POST | `/separations/:id/complete` `{ force?, settlementNote? }` | HR closes the exit: refused while the checklist is open or before the last working day (unless `force`), and while people still report to the person. The person becomes EXITED, their post ends on the last working day, their sign-in is disabled, sessions are ended and waiting leave requests are cancelled |
| GET | `/letters/templates` | organization:read. The five letters (OFFER, APPOINTMENT, CONFIRMATION, EXPERIENCE, RELIEVING) with their wording and the names that can be used in double braces |
| PUT/DELETE | `/letters/templates/:key` | organization:manage. Reword a letter (unknown placeholders are refused), or go back to the standard wording |
| GET | `/letters/employees/:id/:key` | employee:update over the person. The letter with their details filled in, as paragraphs. The web app prints it on the letterhead |
## Expenses
| Method | Path | Notes |
|---|---|---|
| GET | `/expenses/categories?page&pageSize&isActive` | expense:claim or expense:manage. The standard set (Travel, Food with a 1,500 cap, Stay, Phone with a 1,000 cap, Supplies, Other with a 500 cap and no receipt needed) is created the first time anyone asks |
| POST | `/expenses/categories` `{ code, name, maxPerClaim?, requiresReceipt }` | expense:manage. Duplicate code is refused (409) |
| PUT | `/expenses/categories/:id` | expense:manage. Code cannot change |
| PATCH | `/expenses/categories/:id/active` `{ isActive }` | expense:manage. Existing claims are kept |
| GET | `/expenses/me?status&page&pageSize` | expense:claim. The caller's own claims |
| POST | `/expenses` | expense:claim. Multipart form: `categoryId`, `expenseDate`, `amount` (rupees, at most 2 decimals), `description`, and an optional file `receipt` (PDF, JPEG, PNG or WebP up to 5 MB, checked by content, not by name). Over the category cap: 409 `OVER_LIMIT`. Missing receipt where required: 422. Goes through the EXPENSE approval flow |
| GET | `/expenses?status&page&pageSize` | expense:manage, within the caller's scope. All claims |
| GET | `/expenses/:id/receipt` | The claimant, an approver, or expense:manage within scope. Always sent as a download |
| POST | `/expenses/:id/decision` `{ decision, note? }` | expense:approve, through the approval flow, never your own claim. In the flow, "at least" for a step is in rupees |
| POST | `/expenses/:id/cancel` | The claimant, while it waits |
| POST | `/expenses/:id/pay` `{ reference? }` | expense:manage. Only an APPROVED claim; it becomes PAID. Payroll later picks up approved claims |
Claims also appear in `GET /approvals` with type `EXPENSE`. Amounts are stored in paise and returned in rupees.
## Payroll
Permissions: `payroll:manage` (Finance Admin and Super Admin) for everything except the employee's own payslips, which need `payroll:view`. Money in requests and responses is in rupees; it is stored in paise.
| Method | Path | Notes |
|---|---|---|
| GET | `/payroll/salaries?search&missing&page&pageSize` | payroll:manage. Active people with the monthly gross in force today (`gross: null` when none) |
| GET | `/payroll/salaries/:employeeId` | The structure in force and the history |
| PUT | `/payroll/salaries/:employeeId` `{ effectiveFrom, basic, hra, other, pfApplicable, esiApplicable, ptApplicable, payWithoutAttendance?, note? }` | A new row from that date (same date replaces). Refused (409 `PAYROLL_LOCKED`) if it starts in or before a final month. `payWithoutAttendance` pays in full every month regardless of attendance (a promoter or founder) |
| GET | `/payroll/runs` | Runs, newest first, with totals, including `held` (payslips held for next month, not yet released) |
| POST | `/payroll/runs` `{ month: "YYYY-MM" }` | Creates a DRAFT run and calculates it. Not for a future month; one run per month (409 `RUN_EXISTS`). Returns the run, its payslips and the people left out (`skipped`) |
| GET | `/payroll/runs/:id` | The run, payslips and `skipped` |
| POST | `/payroll/runs/:id/calculate` | Recalculates a draft. Adjustments and days-not-paid typed by hand are kept |
| PUT | `/payroll/payslips/:id/adjustments` `{ lopDays?, hold?, adjustments: [{ kind: ADD or DEDUCT, label, amount }] }` | Draft only. `lopDays` replaces what attendance says (blank to go back); `hold` replaces whether the payout is held (blank to go back to what joining implies) |
| POST | `/payroll/runs/:id/finalize` | Locks the run. Refused when someone would be paid less than nothing (`NEGATIVE_NET`) or when claims or encashments changed since the last calculation (`RUN_STALE`). Marks the included expense claims PAID (reference `Payroll YYYY-MM`), marks the encashments as paid, notifies employees. A held payslip's claims and encashments are left untouched |
| POST | `/payroll/payslips/:id/release` | payroll:manage. Pays out a held payslip once its run is final: marks its claims PAID and encashments paid, sets `releasedAt`. 409 `NOT_HELD`, `ALREADY_RELEASED` or `RUN_NOT_FINAL` |
| DELETE | `/payroll/runs/:id` | Draft only |
| GET | `/payroll/runs/:id/export` | CSV download. The account number is in full only for people who may see identity details, otherwise the last four digits |
| GET | `/payroll/me` | payroll:view. The caller's own payslips from final runs |
| GET | `/payroll/payslips/:id` | The employee (final runs only) or payroll:manage |
How a payslip is worked out (`packages/business-rules/src/payroll.ts`):
- Days not paid = absences + half of each half day + unpaid leave + days before joining or after the last working day. Each earning is paid for the paid days of the month. Absences and unpaid leave are counted over Oncare's attendance cycle, the 26th of the previous month to the 25th of this one (`attendanceCycleRange`), not the calendar month that salary itself covers; someone with `payWithoutAttendance` set on their salary has none of this, ever.
- PF: 12% of earned basic, which is capped at 15,000 a month (employer pays the same). ESI: 0.75% of earned gross (employer 3.25%), only when the full monthly gross is at most 21,000, rounded up to the rupee. Professional tax: 200 a month when earned gross is at least 25,000, 300 in February. These are defaults in one object (`DEFAULT_STATUTORY`) and need finance confirmation.
- Leave encashment is paid at basic divided by 30 per day. Approved, unpaid expense claims are added as reimbursement. Both sit outside the PF, ESI and tax base.
- A salary that starts on a date applies to the whole month it starts in (no splitting within a month).
- Someone who joins after the 25th of the month has their payslip held (`held`, `holdAuto`, `holdOverride` on the payslip): it is still calculated and costed that month, but its claims and encashments are not marked paid until `release`, normally alongside next month's payroll. A claim or encashment already reserved by a held, unreleased payslip is skipped when a later month's payslip is built, so it is never paid twice.
## Performance
Permissions: `performance:participate` (everyone: own goals and self review), `performance:review` (managers), `performance:manage` (HR Admin and Super Admin: cycles, every review, release).
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/performance/cycles` | manage. List cycles with counts of reviews by stage / create one (`name`, `startDate`, `endDate`), which starts as DRAFT |
| PUT/DELETE | `/performance/cycles/:id` | manage. Only while DRAFT |
| POST | `/performance/cycles/:id/launch` | manage. DRAFT becomes ACTIVE and every active person (joined by the end date) gets a review with their reporting manager at that moment. Everyone is notified |
| POST | `/performance/cycles/:id/release` | manage. Employees can now see the manager's side of completed reviews. Notifies those already completed |
| POST | `/performance/cycles/:id/close` | manage. ACTIVE becomes CLOSED; no more edits |
| GET | `/performance/cycles/:id/reviews?status&search&page` | manage. Every review in the cycle |
| GET | `/performance/me` | The caller's own reviews. The manager's rating is left out until results are released |
| GET | `/performance/team` | performance:review. Reviews where the caller is the reporting manager, those waiting for them first |
| GET | `/performance/reviews/:id` | The employee, their manager, or HR. `managerSideVisible: false` and the manager's ratings and comments nulled for the employee until release |
| POST | `/performance/reviews/:id/goals`; PUT/DELETE `/performance/goals/:id` | `{ title, description?, weight (1-100), progress }`. The employee, their manager or HR, only while the review is SELF_PENDING. At most 10 goals, weights never above 100% |
| POST | `/performance/reviews/:id/self` | `{ goals: [{ id, selfRating 1-5, selfComment? }], comment? }`. Only the employee. Goals must total exactly 100% and every goal must be rated. Moves the review to MANAGER_PENDING and tells the manager |
| POST | `/performance/reviews/:id/manager` | `{ goals: [{ id, managerRating 1-5, managerComment? }], rating 1-5, comment }`. The reporting manager or HR, never for oneself. Completes the review; `finalRating` is the goal ratings counted by weight |
| POST | `/performance/reviews/:id/reopen` | manage. Sends a COMPLETED review back to MANAGER_PENDING (cycle still ACTIVE) |
## Recruitment
Permissions: `recruitment:read` (see openings and candidates), `recruitment:manage` (Recruiter and HR Admin: everything below), `recruitment:interview` (managers and HR: see the interviews they are asked to take). An interviewer needs no other permission to see the candidate they interview.
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/recruitment/jobs` | read / manage. Openings with `counts { total, active, hired }` (`?status&search&page`). Create: `{ title, openings, centreId?, departmentId?, designationId?, employmentType, hiringManagerId?, description?, requirements? }` |
| PUT | `/recruitment/jobs/:id`; PATCH `/recruitment/jobs/:id/status` `{ status: OPEN or ON_HOLD or CLOSED }` | manage |
| GET | `/recruitment/jobs/:id/pipeline` | read. The opening and every candidate with stage, interview count and average feedback rating |
| POST | `/recruitment/jobs/:id/candidates` | manage. Multipart: `firstName, lastName, email, mobile?, source, currentCompany?, experienceYears?, currentCtc?, expectedCtc?` and an optional file `resume` (PDF or .docx up to 5 MB, checked by content). One candidate per email per opening (409 `ALREADY_APPLIED`); a closed opening takes none (409 `JOB_CLOSED`) |
| GET | `/recruitment/candidates?search&stage&jobId` | read. Search across openings |
| GET | `/recruitment/candidates/:id`; `/resume` | Recruiters, or an interviewer of this candidate. Interviewers get no pay, stage history or offer, and only their own interview rounds. The resume is always a download |
| POST | `/recruitment/candidates/:id/move` `{ stage: APPLIED or SCREENING or INTERVIEW or REJECTED or WITHDRAWN, note? }` | manage. Rejecting needs a reason. A rejected or withdrawn candidate can be moved back. Moving away from OFFER cancels the offer. A hired candidate cannot move |
| POST | `/recruitment/candidates/:id/offer` `{ ctc, joiningDate }` | manage. Only from INTERVIEW (or to change an open offer). Stage becomes OFFER |
| POST | `/recruitment/candidates/:id/offer-response` `{ accepted, note? }` | manage. Accepted keeps them at OFFER, ready to hire. Declined sets WITHDRAWN |
| POST | `/recruitment/candidates/:id/hire` `{ dateOfJoining, centreId, departmentId, designationId, employmentType, reportingManagerId? }` | manage and employee:create. Only after an accepted offer. Creates the employee (name, mobile and personal email from the candidate; the rest completed later) and sets HIRED |
| POST | `/recruitment/candidates/:id/interviews` `{ round, mode, scheduledAt, durationMinutes, location?, interviewerIds[] }` | manage. Moves an applied or screening candidate to INTERVIEW and notifies the interviewers |
| POST | `/recruitment/interviews/:id/cancel` | manage. Scheduled only |
| POST | `/recruitment/interviews/:id/feedback` `{ rating 1-5, recommendation: HIRE or MAYBE or NO_HIRE, comment }` | An interviewer of that round, once. The interview becomes COMPLETED when every interviewer has given feedback |
| GET | `/recruitment/interviews/me` | The caller's interviews with the candidate and job |
| GET | `/recruitment/people?search` | manage. Active employees to choose as interviewers or hiring manager |
Colleagues' feedback on a round is returned to an interviewer only after they have given their own; recruiters see all of it.
## Onboarding
Permissions: `onboarding:participate` (everyone: your own tasks, and your team's as a manager), `onboarding:manage` (HR Admin, HR Executive).
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/onboarding/templates` | manage. Checklists with their tasks; a standard checklist (10 tasks) is made the first time. Create `{ name, description?, tasks: [{ title, description?, assignee: EMPLOYEE or MANAGER or HR or IT or FINANCE, dueDays }] }`. Due days count from the joining date (negative for before) |
| PUT / PATCH | `/onboarding/templates/:id`; `/onboarding/templates/:id/active` | manage. Tasks keep their key when the title is unchanged. Changing a checklist affects only onboarding started afterwards |
| GET | `/onboarding/candidates` | manage. People who joined in the last 60 days, or have not joined yet, with no checklist |
| GET/POST | `/onboarding` | manage. List with progress (`?status&search`) / start `{ employeeId, templateId }`; one per person (409 `ALREADY_STARTED`). Notifies the employee and their manager |
| GET | `/onboarding/me`; `/onboarding/team` | The caller's own checklist (or null); checklists of people reporting to the caller |
| GET | `/onboarding/:id` | HR, the employee, or their reporting manager. Each task says whether the caller may tick it |
| PUT | `/onboarding/:id/tasks/:key` `{ done, note? }` | The employee for EMPLOYEE tasks, the manager for MANAGER tasks, anyone with onboarding:manage for any. When every task is done the checklist is COMPLETED and HR is told; unticking reopens it |
| DELETE | `/onboarding/:id` | manage |

## Assets
Permission: `asset:manage` (HR Admin) for the register. Anyone sees the assets given to them.
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/assets` | List (`?status&category&search&employeeId`) / add `{ name, category, assetTag?, serialNumber?, purchaseDate?, purchaseCost?, condition, centreId?, notes? }`. A blank tag becomes AST-0001, AST-0002, and so on; tags are unique (409 `TAG_EXISTS`) |
| GET | `/assets/summary`; `/assets/me`; `/assets/:id` | Counts by status and category; the caller's own assets; one asset (with its history for HR, without for the holder) |
| PUT | `/assets/:id` | manage |
| POST | `/assets/:id/assign` `{ employeeId, note? }` | Only an AVAILABLE asset, to a current employee, who is notified |
| POST | `/assets/:id/return` `{ condition, next: AVAILABLE or IN_REPAIR or RETIRED, note? }` | Closes the open history entry |
| POST | `/assets/:id/status` `{ status }` | AVAILABLE, IN_REPAIR or RETIRED. Refused while it is with someone |
| POST | `/assets/:id/acknowledge` | The holder confirms they received it |

## Helpdesk
Permissions: `helpdesk:raise` (everyone), `helpdesk:manage` (HR Admin, HR Executive).
| Method | Path | Notes |
|---|---|---|
| POST | `/helpdesk/tickets` `{ subject, description, category, priority }` | Numbered from 1001. Reply-by time: URGENT 4 h, HIGH 8 h, MEDIUM 24 h, LOW 72 h (clock hours). People who work on tickets are notified |
| GET | `/helpdesk/tickets/me` | The caller's tickets (`?group=open or done`) |
| GET | `/helpdesk/tickets` | manage. `?status&group&priority&category&assignee=me or none or a user id&overdue=true&search` (subject, or `#number`) |
| GET | `/helpdesk/summary`; `/helpdesk/agents` | manage. Counts, overdue, unassigned, average hours to first reply; the people a ticket can be assigned to |
| GET | `/helpdesk/tickets/:id` | The requester or manage. Internal notes are left out for the requester |
| POST | `/helpdesk/tickets/:id/comments` `{ body, internal? }` | Requester or manage. A first public reply from an agent stops the overdue clock, takes the ticket and moves OPEN to IN_PROGRESS. A requester reply to a WAITING or RESOLVED ticket moves it back to IN_PROGRESS. Internal notes are for agents only |
| POST | `/helpdesk/tickets/:id/assign` `{ assigneeUserId or null }` | manage. Must be someone who holds the helpdesk permission |
| POST | `/helpdesk/tickets/:id/status` `{ status: IN_PROGRESS or WAITING or RESOLVED or CLOSED }` | manage; the requester may close their own |
| POST | `/helpdesk/tickets/:id/reopen` | Requester or manage, within 7 days of closing |

## Reports
Permission: `report:read` (HR Admin, Finance Admin, Super Admin). A report that shows pay, claims, hiring, assets or tickets also needs `payroll:manage`, `expense:manage`, `recruitment:read`, `asset:manage` or `helpdesk:manage`; a report the caller may not open returns 404.
| Method | Path | Notes |
|---|---|---|
| GET | `/reports` | The reports the caller may open: `headcount`, `movement` (joiners, leavers, attrition), `leave`, `payroll`, `expenses`, `recruitment`, `assets`, `helpdesk` |
| GET | `/reports/:key?from&to&centreId&format=json or csv` | `{ title, scope, columns, rows, totals, notes }`, or a spreadsheet download. The default period is the last 90 days. Opening or downloading a report is audited |

## Policies
Permissions: `policy:read` (every role, like `holiday:read`), `policy:manage` (HR Admin and Super Admin: write, publish, delete, see acceptance). Content is plain text, authored by HR, not the scanned PDFs Frappe HR used.
| Method | Path | Notes |
|---|---|---|
| GET | `/policies` | read. Published policies, mandatory first; HR (manage) also sees drafts. Each item carries the caller's own `accepted`/`acceptedOn` for its current `version` |
| GET | `/policies/:id` | read. 404 for a draft unless the caller has manage |
| POST | `/policies/:id/accept` | read. Records acceptance of the policy's current version for the caller's own employee record. Calling it again when already accepted changes nothing (409 `NO_EMPLOYEE_PROFILE` with no linked employee) |
| GET | `/policies/:id/status` | manage. `{ policy, accepted, total, pending }`: active employees (status ACTIVE or ON_NOTICE) who have not accepted the current version |
| POST | `/policies` `{ title, category?, version?, effectiveDate?, mandatory, published, summary?, content }` | manage |
| PUT | `/policies/:id` | manage. Changing `version` makes every existing acceptance stale (they were recorded against the old version), so everyone must accept again |
| DELETE | `/policies/:id` | manage. Also removes every acceptance of it |

## Background verification (BGV)
Permissions: `bgv:read` (own record, and HR's `bgv:verify` also reads anyone in scope), `bgv:submit` (Employee role only: give consent, fill in your own items), `bgv:verify` (HR Admin, HR Executive: verify, reject, waive, and the status dashboard). The 13 checks are fixed by the catalog in `@peopleos/business-rules` (`BGV_CHECK_TYPES`): PAN, Aadhaar, personal email, personal mobile, address proof, highest education certificate, bank proof and both references are mandatory; other education certificates, previous employment letter, last 3 months' payslips and police verification are optional (an employee can mark them not applicable).
| Method | Path | Notes |
|---|---|---|
| GET | `/bgv/status` | verify. `?filter=NOT_STARTED\|WAITING_FOR_HR\|NEEDS_CORRECTION\|FULLY_VERIFIED`. Every employee in scope with their consent, verified/total count and overall status |
| GET | `/employees/:id/bgv` | read. Consent, all 13 items (synthesized even before anything is submitted), progress counts and overall status |
| POST | `/employees/:id/bgv/consent` | submit, self only. Idempotent |
| POST | `/employees/:id/bgv/items` (multipart: `checkType`, optional `value`, `notApplicable`, optional `file`) | submit, self only. 409 without consent first. Format is checked on submit (PAN, Aadhaar Verhoeff checksum, mobile, email, IFSC + account number, a phone or email for a reference); the value is also compared with the employee's own profile (PAN's surname letter, PAN/Aadhaar by blind index, email, mobile, IFSC, account's last 4 digits, current address) and flagged (not blocked) when it differs. An item already `VERIFIED` or `WAIVED` cannot be resubmitted (409); a `REJECTED` one can |
| POST | `/employees/:id/bgv/items/:checkType/verify` `{ status: VERIFIED\|REJECTED\|WAIVED, remarks? }` | verify, never on your own record. `remarks` required for `REJECTED` |
| GET | `/employees/:id/bgv/items/:checkType/file` | read. Streams the attached file, same storage and type-sniffing as Documents |

## Hiring requests (managers)
Permissions: `recruitment:request` (Reporting Manager, Centre Manager, HR Executive, HR Admin), `recruitment:approve` (HR Admin: first approval), `recruitment:approve_final` (Super Admin: second approval, never the same person as the first). A request is a job opening with status `PENDING_APPROVAL` until both approvals are in; then it is `OPEN`. A rejection needs a reason and sets `REJECTED`.
| Method | Path | Notes |
|---|---|---|
| GET | `/recruitment/requests` | Approvers (and recruitment:manage) see every waiting or turned-down request; a manager sees only their own. `canDecide` says whether the caller may approve |
| POST | `/recruitment/requests` `{ title, openings, centreId?, departmentId?, designationId?, employmentType, description?, requirements? }` | recruitment:request. The caller becomes the hiring manager |
| POST | `/recruitment/requests/:id/decision` `{ decision: APPROVE or REJECT, note? }` | The first APPROVE is HR's, the second the Super Admin's. Not on your own request |

Job openings (`POST/PUT /recruitment/jobs`) also take `ctcMin` and `ctcMax` (rupees per year); they are returned only to people with `recruitment:manage`.

## New joiner form (pre-joining)
HR sends a private link; the new joiner fills in their details and uploads documents (including the signed offer letter) without signing in; HR checks each document, creates the employee, and the HRMS sign-in is emailed to the official address on the joining day. Permission: `joining:manage` (HR Admin, HR Executive, Super Admin). The link holds a random token (only its SHA-256 is stored) and works for 14 days; sending the form back or resending issues a new token and kills the old one. PAN, Aadhaar and bank account number are stored encrypted.

HR routes:
| Method | Path | Notes |
|---|---|---|
| GET | `/joining-forms?status&search&page` | list |
| POST | `/joining-forms` `{ name, email, mobile?, centreId, departmentId, designationId, employmentType, dateOfJoining, reportingManagerId? }` | creates the form and emails the link; the response always includes `link` (shown once) for when email is not set up |
| GET | `/joining-forms/:id` | details, documents, masked sensitive values unless the caller has `employee:read_sensitive`, `canCreateEmployee` and `blockers` |
| POST | `/joining-forms/:id/resend` / `/cancel` | new link / close the form |
| GET | `/joining-forms/:id/documents/:key/file` | download (audited) |
| POST | `/joining-forms/:id/documents/:key/decision` `{ status: APPROVED or REJECTED, reason? }` | only on a submitted form; a rejection needs a reason |
| POST | `/joining-forms/:id/send-back` `{ note }` | back to the new joiner with a new link |
| POST | `/joining-forms/:id/create-employee` `{ workEmail }` | needs a submitted form with every document approved. Creates the employee (next ONC code, status PRE_JOINING), files the documents as verified and sets the photo; if the joining day is today or past the sign-in goes out at once |
| POST | `/joining-forms/activate-due` | runs the joining-day step now (it also runs every 15 minutes by itself) |

Public routes (no sign-in, the token is the key): `GET /join/:token`, `PUT /join/:token` (draft save of any known field), `POST /join/:token/documents/:key` (multipart `file`), `DELETE /join/:token/documents/:key`, `POST /join/:token/submit`. Documents: PHOTO, AADHAAR, PAN, BANK_PROOF, EDUCATION, SIGNED_OFFER are required; RESUME, EXPERIENCE, OTHER optional. Approved documents cannot be replaced.

Joining day: employees with status `PRE_JOINING` whose joining date has come become `ACTIVE`, get a user (Employee role, own records only) on their official email, and receive the "set your password" email. If email is not set up or fails, the HR users get a notification.