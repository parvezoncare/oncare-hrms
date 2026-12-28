# Feature parity: Darwinbox (primary benchmark), Kredily, Frappe HR

Goal: Oncare can switch off Kredily without losing any workflow it relies on, and the product feels as complete and configurable as enterprise HRMS suites. **Darwinbox is the main reference** (used widely by large Indian companies and MNCs); Frappe HR is the reference for open-source configurability (custom fields, workflows, rules without code).

Sources: public product pages and documentation of each product, plus general product knowledge. This is a planning document, not a promise of identical behaviour. Confirmed Oncare requirements are marked **(confirmed)**.

Status: **Done** = built and tested. **Next** = next phase. **Planned** = later.

## Confirmed Oncare requirements

| Requirement | Detail |
|---|---|
| Geolocation attendance with time (confirmed) | Employees check in/out from the phone; the server records the time and checks the location against the centre's geofence. Client-supplied time or GPS is never trusted |
| Manual attendance too (confirmed) | HR and managers can mark or correct attendance by hand (for staff without phones, device failures, off-site duty). Every manual entry needs a reason, shows who entered it, and is audited |
| Employee code ONC001 (confirmed, provisional) | Prefix, padding and counter are settings. Done |
| Mandatory employee details (confirmed) | First name, last name, gender, date of birth (18+), mobile, joining date, centre, department, post, employment type. PAN, Aadhaar and bank details are required before payroll, not before hiring. Done |
| Email via Nodemailer (confirmed) | Invitations and password resets. Done. Notifications for approvals, payslips etc. arrive with their modules |
| Build for Super Admin first (confirmed) | Super Admin and HR screens first; what each individual employee, manager and finance user sees is designed afterwards |

## Core HR

| Capability | Darwinbox | Kredily | Frappe HR | PeopleOS |
|---|---|---|---|---|
| Employee master with history | yes | yes | yes | **Done**: profile, employment history, transfers, archive |
| Auto employee code | yes | yes | yes | **Done** (ONC001) |
| Centre / department / post structure | yes | location, dept | company, branch, dept | **Done**, departments per centre, posts per department |
| Org chart | yes | yes | yes | Built, with a spring-animated chart, level-of-detail zoom, minimap and keyboard navigation |
| Custom fields and forms | yes | limited | yes (no code) | Fields built (text, number, date, dropdown, yes/no; required and restricted); custom forms and sections beyond that Planned |
| Documents, letters, e-sign | yes | partial | attachments | Documents built (types, upload, verify, expiry flags); letters built (offer, appointment, confirmation, experience, relieving, with editable wording); e-sign Planned |
| Bulk import/export | yes | yes | yes | Import built (CSV); export next |
| Employee self-service and manager self-service | yes | yes | yes | After Super Admin screens |
| Roles, scoped permissions, audit trail | yes | basic | yes | **Done** |
| Workflow engine (multi-level approvals, no code) | yes | basic | yes | Single-level approval by scope built (leave, corrections); the multi-level builder is Planned |

## Time and attendance

| Capability | Darwinbox | Kredily | Frappe HR | PeopleOS |
|---|---|---|---|---|
| Mobile check-in with geofence / geotag, selfie | yes | yes | check-in log | Built for the browser (geofence, selfie, night shifts) and in the phone app (first version, not yet tried on a real device) |
| Manual marking and regularisation with approval | yes | yes | Attendance Request | Built: manual marking, and correction requests approved by the manager or HR |
| Biometric / device integration | yes | yes | via integration | Planned |
| Shifts, rosters, rotating and night shifts | yes | basic | Shift Type / Assignment | Built: shifts (including past midnight), default shift, weekly roster. Rotation patterns and swap requests Planned |
| Late, early, half-day, overtime, comp-off rules | yes | yes | yes | Planned |
| Holiday calendars per location | yes | yes | Holiday List | Built (company-wide or per centre) |

## Leave

Leave types and policies by category and location, accrual, carry-forward, encashment, half-day, sandwich rules, team calendar, comp-off. Built: types, monthly or yearly credit, pro-rating, carry-forward, half days, ledger balances, requests and approval, HR adjustments, comp-off claims, work from home, encashment requests, calendar-day leave (maternity), a named leave approver per employee, multi-step approval flows (manager, manager's manager, any role, optionally only for longer requests), in-app and email notifications for approvals. Planned: sandwich rules, comp-off expiry, a team leave calendar, leave on payslips (with payroll).

## Payroll (India)

Salary structures, CTC breakup, monthly run with preview and approval, LOP from attendance, arrears and revisions, PF, ESI, Professional Tax, TDS with regime choice and declarations, payslips, bank advice, Form 16 data, loans and advances, bonus and incentives, gratuity, full and final settlement. Darwinbox and Kredily cover these natively; Frappe HR through India localisation. **First version built**: a salary structure per person (basic, house rent, other, with history), a monthly run that takes loss of pay from attendance and unpaid leave, pays approved leave encashments and approved expense claims, and works out PF, ESI and professional tax (Karnataka). A draft run can be recalculated and adjusted by hand (days not paid, a bonus, tax deducted at source); making it final locks it, pays the expense claims and gives employees their payslips. Export to CSV for the bank. **Not built**: TDS calculation (HR types the amount as an adjustment), arrears and back-dated revisions, mid-month salary changes, loans and advances, bonus and gratuity, full and final settlement, Form 16, other states' professional tax. The statutory figures need a finance reviewer before real use.

**Hospital-specific gaps in all three products** (to design for): 24x7 rotating shifts and night allowance; visiting consultants and per-visit doctor pay with different TDS treatment; clinical licence and registration expiry reminders; a possible link with the Oncare HIMS.

## Talent and operations

| Area | Darwinbox | Kredily | Frappe HR | PeopleOS |
|---|---|---|---|---|
| Recruitment / ATS, offers | yes | add-on | yes | **First version built**: job openings, candidates with resumes, a pipeline board, interviews with private feedback, offers and hiring into an employee record. No public careers page or applicant portal, no emailing candidates, no offer letter, no interview calendar sync |
| Onboarding and exit, F&F | yes | yes | yes | Probation and confirmation, resignations and HR-started exits with a checklist built. Onboarding checklists with templates and task owners are built; the money in the full and final settlement is planned |
| Performance: goals, appraisal cycles, 360 | yes | add-on | yes | **First version built**: review cycles, weighted goals, self review, manager review, final rating, results released by HR. 360 feedback, calibration, competencies and ratings-linked pay revisions are not built |
| Learning | yes | - | basic | Planned |
| Expenses and travel | yes | yes | yes | **Done** (claims with receipts, per-category caps, approval flow, mark paid). Travel requests and advances are not built |
| Helpdesk / grievance | yes | - | yes | **First version built**: tickets with priority and reply-by time, internal notes, assignment, status, reopen. No email-in, attachments or confidential grievance route |
| Engagement, surveys, recognition | yes | partial | - | Planned |
| Analytics and scheduled reports | yes | yes | report builder | **First version built**: eight fixed reports with a period and centre filter and a spreadsheet download. No report builder, charts or scheduled emails |
| Native mobile apps | yes | yes | mobile web | **First version built** (Expo, Android and iOS from one code base): punch, leave, payslips, approvals, notifications, helpdesk, assets. No push notifications, offline mode or store release yet |
| Notifications: email, WhatsApp, push | yes | yes | email | Email **Done** (invites, reset); rest Planned |

## Recommended order from here

1. **People foundation**: done except export.
2. **Attendance, leave, approvals** on the website and in the mobile app: done.
3. **Payroll**: first version built (see above); finance review pending.
4. Mobile app hardening: push notifications, biometric unlock, a real-device test and the first store build.
5. **Kredily migration** rehearsal using the bulk import built in step 1.
