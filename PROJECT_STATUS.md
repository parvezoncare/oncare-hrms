# Oncare HRMS (PeopleOS) — Project status

Legend: **Tested** = automated tests pass. **Built, untested** = code exists, no automated test. **Planned** = not started.

## Verification snapshot

| Check | Result |
|---|---|
| `pnpm turbo run build typecheck test` | 20/20 tasks pass |
| Shared packages (Vitest) | business-rules 37, validation 44, api-client 9 |
| API unit + integration (Jest, real MongoDB `peopleos_test`) | 266 tests, 20 suites pass |
| Browser E2E (Playwright, real API + web + test DB) | 51 tests pass |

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
- Employee code generated per organization settings: **ONC001, ONC002 …** (prefix, padding and counter are settings). Concurrent hires get distinct codes.
- Mandatory details enforced: first name, last name, gender, date of birth (18+), mobile, joining date, centre, department, post, employment type. Aadhaar checksum, PAN, IFSC, mobile format validated.
- PAN, Aadhaar and bank account stored encrypted; masked unless the viewer has permission; duplicate PAN and Aadhaar detected without decrypting; audit entries never contain these values.
- Scope: centre-scoped HR sees only their centre; reporting managers see their team; employees see themselves.
- Department-in-centre and post-in-department are enforced by the services (MongoDB has no foreign keys) and covered by tests.
- **Bulk import** of employees from CSV (web page Employees > Import and `pnpm --filter @peopleos/api import:employees`): template with your real centres and posts, check-before-save preview, per-line errors, keeps old employee codes, manager by code, up to 2,000 rows, every row audited.
- **Org chart** (Employees > Org chart): a pannable, zoomable chart limited by the viewer's scope, with a filter by centre, find-a-person, a details panel and a plain Directory view. Layout is d3-hierarchy (teams of four or more people with no reports are stacked in a block); cards are positioned by a small spring engine and the connectors are drawn on a canvas, so expanding or collapsing glides instead of jumping. Hovering or finding someone brings their reporting line forward and greys the rest. Zoomed far out it shows compact cards, then dots, with a minimap. It is keyboard navigable (arrow keys, + - 0) and calm under reduced motion. The design came from Claude (see docs/PROMPT_ORG_CHART_3D.md).
**Attendance (Phase 4, first slice)**
- Punch in and out from the browser. Each centre has coordinates, a punch radius (default 100 m), work hours, grace minutes, full-day and half-day minutes and weekly offs. The server uses its own clock, decides IN or OUT, checks the distance (haversine) and refuses vague locations; a second tap within 30 seconds is ignored.
- Day results: Present, Half day, Absent (weekly offs and past absences are implied), late minutes. My attendance (month calendar) and Team attendance (daily roster with counts and filters, limited by scope).
- Manual attendance: HR or the centre manager sets or corrects a day with a mandatory reason; it is audited and marked "Set by HR"; it can be reverted to the recorded punches. Punches themselves are append-only.
- **Selfie with a punch**: a centre can require one. The browser camera takes a small JPEG, the server checks and stores it privately, and HR sees it (with the distance from the centre) by opening a person's row in Team attendance.
- **Night shifts**: a punch-in from before midnight is closed by the next punch and counts on the day it started.
- **Holidays**: company-wide or per centre, public or optional. They show in attendance and are not counted as leave days or absences.
- **Shifts and rosters**: named shifts (including past midnight), a default shift per person, and a weekly roster per centre with day-off and shift cells. Late marks, weekly offs and leave day counts follow the person's shift or roster.
- **Leave**: leave types (a starting set: casual, sick, earned, loss of pay, maternity; edit freely), monthly or yearly credit, pro-rating for joiners, carry-forward limits, half days, a ledger-based balance, overlap and balance checks, approve or reject by the reporting manager, centre manager or HR (never your own), cancel, HR adjustments with a reason. Approved leave shows on attendance.
- **Approvals inbox**: leave requests and attendance corrections together, with a count on the dashboard. **Attendance correction requests** (last 30 days) are approved the same way and write the manual day.
- **Documents**: employee files with document types (Aadhaar, PAN, photo, council registration with expiry and more), upload by the employee or HR, verify or reject with a reason, download audited, mandatory types flagged as missing.
- **Custom fields**: HR adds text, number, date, dropdown and yes/no fields (optionally required or restricted); they appear on the hiring and edit forms and the profile.
- Not yet: approval workflow builder with several levels, email or push notifications for requests, comp-off, sandwich and encashment rules, leave on the payslip (payroll), document expiry reminders by email, antivirus scan of uploads.

## Built to confirm with you

- Employee code format `ONC001` (prefix `ONC`, three digits) is confirmed by Oncare.
- Leave now also covers comp-off claims, work from home (counts as present, no balance), encashment requests, calendar-day leave types and a named leave approver per employee (Employee edit > Approvals). Leave type kinds: REGULAR, COMP_OFF, WFH.
- Session lifetimes (web 12 h, mobile 30 d) and lockout (5 attempts, 15 min) are my assumptions.

## Not started (Planned)

- Export of employees.


- Mobile app extras: push notifications, biometric unlock, offline use, expense claims with a receipt photo, attendance corrections, comp-off and encashment, and the org chart on the phone.
- Engagement, AI assistant, Kredily migration centre, notifications beyond email, a public careers page.
- Role-specific dashboards for managers and employees (after the Super Admin and HR screens).

See `docs/FEATURE_PARITY.md` for the Darwinbox / Kredily / Frappe HR comparison and build order.

## Known gaps

1. MFA recovery codes are not built; an administrator can reset a lost device.
2. Redis/BullMQ are provisioned but unused until background jobs arrive.
3. ESLint is not configured; strict TypeScript is the gate. Sentry is an env placeholder. CI/CD and production Dockerfiles are not written.
4. Hospital centre addresses for Varthur and Kalyan Nagar have no PIN code, and centre latitude/longitude are not filled in yet, so punching is not geofenced until you add them in Organization > Centres.
5. Payroll will not be marked production-ready without independent statutory and financial validation.
6. The code is in git (github.com/parvezoncare/oncare-hrms). No production deployment or real employee import has been performed.
- Approvals can have several steps per kind of request (Administration > Approval flows). Approvers and requesters are notified under the bell and by email.
- Payroll (first version): Payroll > Salaries sets each person's monthly pay; Payroll > Payroll runs works out a month (loss of pay from attendance, PF, ESI, professional tax, encashment, expense reimbursement), lets finance adjust a payslip, then makes it final. Employees read and print payslips under Payroll > My payslips. TDS, arrears, mid-month salary changes, loans, bonus and full and final settlement are not built, and the statutory rates need a finance reviewer.
- Payroll follows Oncare's own rules, read from its live Frappe HR (see `docs/FRAPPE_GAP_ANALYSIS.md`): loss of pay is counted over the attendance cycle (26th of the previous month to the 25th of this one), not the calendar month; a salary can be marked "pay without attendance" for a promoter or founder; and someone who joins after the 25th has their payslip held, costed that month but released (claims and encashments paid) only with a later month's payroll.
- Mobile app (first version, `apps/mobile`, Expo / React Native): sign in with the two-step code, punch in and out (sends the phone's position where the centre uses a geofence, opens the front camera where it asks for a selfie), leave balances and applying, payslips, approvals for managers, notifications, attendance by month, my assets, and the helpdesk. It uses the same API through the shared client in bearer-token mode. The screens and the sign-in, tabs and ticket flow were checked in a browser build against the real API; location, the camera and the system secure storage have not been run on a real phone yet. See `apps/mobile/README.md`.
- Onboarding checklists (first version): HR keeps checklist templates (Onboarding > Checklists) and starts one for a new joiner. Each task goes to the person who does it: the employee, their reporting manager, or HR, IT and finance (any person with the onboarding permission can tick those). People see theirs under My onboarding, managers see their new joiners, HR sees progress and overdue tasks for everyone.
- Assets (first version): a register of laptops, phones, SIMs, ID cards and so on, each with a history of who held it. HR gives an asset to a person, who is told and confirms receipt (My assets), and HR takes it back with its condition, sending it for repair or retiring it.
- Helpdesk (first version): anyone raises a ticket; people with the helpdesk permission work them from the Ticket queue (assign, reply, internal notes, status). Each ticket has a reply-by time from its priority (4, 8, 24 or 72 hours) and shows as overdue when it passes with no reply. A requester can close their own ticket and reopen it for 7 days.
- Reports (first version): eight reports (headcount, joiners and leavers with attrition, leave taken, payroll cost, expense claims, hiring pipeline, assets, helpdesk), each with a period and centre filter where it makes sense and a spreadsheet download. A report that shows pay, claims, hiring, assets or tickets also needs the permission for that area.
- Policies (first version, web Policies and mobile More > Policies): HR writes and publishes company policies in plain text (title, category, version, effective date, mandatory or informational); every employee reads them and accepts the mandatory ones, with a banner showing how many are still pending. Changing a policy's version resets everyone's acceptance. HR sees who has accepted and who is still pending for a mandatory policy. Unlike Frappe HR's version (scanned page images, a locked reader with a watermark), content here is plain text HR types in; no scroll-gating or print-blocking is built.
- Background verification (first version, web employee profile > Background check tab and HR's `/bgv` dashboard; mobile is read-only with consent): an employee gives consent, then fills Frappe's 13 checks (PAN, Aadhaar, personal email, personal mobile, address proof, highest education certificate, bank proof and two references are mandatory; other education certificates, previous employment letter, last 3 months' payslips and police verification are optional and can be marked not applicable). HR verifies, rejects with a reason, or waives each item, and has a dashboard filterable by not started, waiting for HR, needs correction, fully verified. PAN, Aadhaar, mobile, email and IFSC/account are format-checked on submit and compared against the employee's own profile, flagging a mismatch for HR's attention without blocking the submission, the same as Frappe's automatic checks. Not built: Frappe's scanned/watermarked document store (reuses plain file storage like Documents) and filling or uploading a check from the mobile app (view and give consent only; fill on the web).
- HR feedback round (30-Dec-2026): departments Sales (renamed from BD), Offline Sales, Insurance, Branding, Medical Directorate, Clinical Affairs, Licensing and Compliances and Data added at Head Office (the Frappe import maps to them; Insurance and Medical Directorate are no longer skipped); Part time removed from employment types; probation shows a status (Ongoing, Extended once HR extends it, Completed once confirmed) on the profile and the probation list; the Phone and internet expense category is gone and receipts may also be Excel (.xlsx, .xls); managers can ask for a hire (Recruitment > Hiring requests, permission recruitment:request on manager roles), it becomes an open position only after HR (recruitment:approve) and then a different Super Admin (recruitment:approve_final) approve, and HR can set a yearly CTC range on an opening (only people with recruitment:manage see it); team attendance shows where each person punched in and out; exits no longer offer Retirement or End of contract, and an Absconding exit takes the day HR records it as the last working day; a punch locks the punch button for 2 hours on web and mobile (the server refuses an earlier punch; env PUNCH_LOCK_SECONDS, tests set 30); the employee form says Designation instead of Post.
- New joiner form (web, People > New joiners; the new joiner's page is /join/<private link>): instead of adding an employee by hand, HR sends a joining form. The new joiner fills in their details, address, emergency contact, PAN, Aadhaar and bank, and uploads six required documents (photo, Aadhaar, PAN, bank proof, education certificate, signed offer letter) plus optional ones, then submits. HR sees the form, approves or rejects each document (a rejection needs a reason and the form can be sent back with a new link), then creates the employee with the official email: the next ONC employee ID is generated, the documents are filed as verified and the photo becomes the profile picture. On the joining day the employee becomes active and their HRMS sign-in (a set-your-password email to the official address) is sent automatically, checked every 15 minutes and at server start. Needs SMTP to email anything; without it HR copies the link and is told when a sign-in could not be emailed. Not built: mobile screens for HR, reminders to a new joiner who has not submitted.
- Recruitment (first version): recruiters open positions (Recruitment > Job openings), add candidates with a PDF or Word resume, and move them across Applied, Screening, Interview, Offer and Hired. Interviews are scheduled with one or more interviewers, who are notified, see the candidate without pay details, and give a rating, a recommendation and comments; they see colleagues' feedback only after giving theirs. An offer records the yearly pay and joining date; once it is accepted, HR hires the candidate, which creates the employee record (gender, date of birth and the like are completed afterwards). Not built: a public careers page, emailing candidates, offer letters, calendar invites.
- Performance (first version): HR creates a review cycle (Performance > Review cycles) and starts it, which gives every active person a review. Each employee adds weighted goals (they must add up to 100%) and rates themselves; the reporting manager (or HR when there is none) rates every goal and the whole; the final rating is the goal ratings counted by weight. Employees see the manager's side only after HR releases results. 360 feedback, calibration, competency frameworks, mid-cycle check-ins and linking ratings to pay are not built.
- Expenses: employees claim with a receipt (My expenses), approvers decide in Approvals through a flow set in Administration > Approval flows (the step threshold is in rupees), finance marks approved claims as paid (Expenses > Pay claims), and HR manages categories and caps (Administration > Expense categories). Approved claims are picked up by payroll and marked paid when the month is made final.
- Employee lifecycle: probation list with confirm or extend, resignations through the approval flow, HR-started exits with a checklist and a closing step that ends the person's post and sign-in, and printable letters whose wording HR can change (Administration > Letter templates).
