# Frappe HR (oncarecancer.m.frappe.cloud) findings

Read on 2026-12-23 through a restricted login (an intern account), read-only. No employee data is stored in this file.

## What the account could and could not read

| Data | Result |
|---|---|
| Employee list (`/api/resource/Employee`) | Only the logged-in user's own record (role permission). |
| Org chart API (`hrms...organizational_chart.get_children`) | Readable. Gives id, name, designation, department, branch, work email, manager for **91 active employees** (IDs ONC001 to ONC175, plus INT-TMP-02/03). |
| Branch, Holiday List, Designation | 403 Not Permitted. |
| Department | 25 company departments, readable (names only). |
| Leave Type, Shift Type | Readable (see below). |
| Leave Application, Attendance, Payroll and other modules | No access or no records visible to this user. |

The raw org extract is in `apps/api/data/frappe/org-nodes.psv` (git-ignored, contains PII).

Not available from this login and needed for our importer: gender, date of birth, mobile, date of joining, grade, employment type, personal details, bank/PAN/UAN. An HR Manager must export the Employee list (Employee > Menu > Export, or Reports > Employee Information) and share it.

## Shape of the company in Frappe

- One company: AEDOS HEALTH SOLUTIONS PVT LTD (employees use `@oncarecancer.com`).
- Branches in use: Registered Office, Corporate Office, HO-BLR, SDEL, WDEL, Noida, GGN, GZB, Varthur BLR, Kamala Nagar BLR, Kalyan Nagar BLR, JP Nagar BLR.
- Departments (suffix " - AHSPL"): Accounts, Branding, City Ops, Clinic Affairs, Customer Service, Dispatch, Finance, Human Resources, Insurance, Legal, Licensing and Compliances, Management, Marketing, Medical Directorate, offline Sales, Operations, pharma, Procurement & Compliances, Production, Purchase, Quality Management, Research & Development, Sales, Tech.
- Employee ID format `ONC###` (our default is `ONC-###`).
- Each employee has `reports_to`, `leave_approver`, `expense_approver`, `shift_request_approver`, `default_shift`, `holiday_list`.
- Custom fields on Employee: marriage anniversary, probation days/status/end date, offer letter and appointment letter (with dates), manager email, Aadhaar, PF excluded, tax HRA exemption and declared deductions, insurance status.
- Headcount by branch (active, from org chart): Head Office side 46 (Registered Office 36, HO-BLR 9, Corporate Office 1), centres 45 (SDEL 6, Noida 5, GGN 5, GZB 5, WDEL 5, JP Nagar 5, Kalyan Nagar 5, Kamala Nagar 4, Varthur 4). Clinic Affairs is 44 of 91.

### Branch to our centre mapping (proposal)

| Frappe branch | Our centre |
|---|---|
| Registered Office, Corporate Office, HO-BLR | HO (Head Office) |
| Varthur, BLR | BLR-VTH |
| Kalyan Nagar, BLR | BLR-KLN |
| JP Nagar, BLR | BLR-JPN |
| Kamala Nagar, BLR | BLR-RJN? (needs confirmation: our centre is Rajajinagar) |
| Noida / GGN / GZB | NOI / GGN / GZB |
| WDEL / SDEL | DEL-W / DEL-S |

## Leave types in Frappe

| Type | Rules |
|---|---|
| Casual Leave | Earned monthly (first day, rounds to 0.5), carry forward on (cap 0), max 3 continuous days, encashment on, holidays counted inside leave. |
| Sick Leave | Earned monthly, holidays counted inside leave. |
| Earned Leave / Privilege Leave | Earned monthly (Earned) / plain (Privilege). |
| Compensatory Off | Compensatory type, negative balance allowed. |
| Leave Without Pay | Negative allowed, `is_lwp` not ticked. |
| Maternity Leave | Max 182 days. |
| Work From Home | Negative allowed, holidays not counted. |

## Shift types in Frappe

General Shift (10 Hrs / 9 Hrs): 07:00 to 23:30. Night Shift (10 Hrs / 9 Hrs): 19:00 to 07:00. All use auto attendance from check-ins, first check-in and last check-out, check-in allowed 60 minutes before start and check-out 60 minutes after end, auto attendance on holidays.

| Shift | Half day below | Absent below |
|---|---|---|
| 10 Hrs | 9.83 h | 5 h |
| 9 Hrs | 8.83 h | 4.5 h |

Late entry, early exit and overtime are switched off.

## Gaps against our HRMS (candidates to build)

1. Compensatory off: request worked-on-holiday, approval, credit to a CO balance with expiry.
2. Work From Home as a request type that still counts as present.
3. Leave policy option to count holidays and weekly offs inside a leave (Frappe `include_holiday`).
4. Leave encashment.
5. Attendance status from worked hours (half day / absent thresholds per shift). Ours uses centre policy; compare thresholds above.
6. Per-employee approvers (leave, expense, shift request) and `reports_to` as the default approver. Ours approves by RBAC scope.
7. Expense claims and advances, with approver.
8. Payroll: salary structure, salary slips, tax declarations (HRA, deductions), PF/ESIC/UAN fields.
9. Employee lifecycle: probation tracking and confirmation, offer and appointment letters, transfer, promotion, separation, exit interview, full and final.
10. Performance (appraisal cycles, KRAs) and Recruitment (job opening, applicant, offer). Not seen in use, so lower priority.

## What was imported (2026-12-23)

- 86 of the 91 people from the org chart are in the dev database, each with centre, department, post, work email and reporting manager. 76 have their Frappe photo. Employee codes keep Frappe's IDs (ONC001 ... ONC175); the next new code is ONC176. The code format is now `ONC` + 3 digits (no hyphen).
- Left out on purpose: Insurance and Medical Directorate (5 people). Managers who were left out leave their reports without a manager (10 doctors under the Medical Superintendent, one TPA executive under the Insurance manager). Importing the Frappe export after removing those two names from `FRAPPE_SKIPPED_DEPARTMENTS` (`apps/api/src/employees/frappe-mapping.ts`) adds them and fixes the managers.
- Gender, date of birth, mobile and joining date are empty. These people show "Profile incomplete" in the list and on their profile.

## Completing the data: one import

HR exports the Employee list from Frappe HR as **CSV** (Employee list, Menu, Export, file type CSV, all columns) and uploads it in Employees > Import (or `pnpm --filter @peopleos/api import:employees file.csv --apply`).

- The file is read as it is: Frappe's column names (ID, First Name, Last Name, Gender, Date of Birth, Date of Joining, Cell Number, Company Email, Personal Email, Branch, Department, Designation, Reports To, Employment Type, Status, address, emergency contact, bank, PAN, UAN, ESIC, Aadhaar, probation end date) are recognised.
- Rows are matched by employee code. A code that already exists completes that person: only cells with a value are written, a blank cell never erases anything. A code that does not exist adds a new person.
- Managers can appear anywhere in the file. Branch, department and designation are mapped with `frappe-mapping.ts`. Rows with status Left, or in a skipped department, are listed as skipped, not as errors.
- Entering a joining date also dates the person's first employment record.
- Photos: `pnpm --filter @peopleos/api import:photos <folder>` (files named ONC020.jpg ...), or the Photo button on a profile. The 81 downloaded photos are in `apps/api/data/frappe/photos` (git-ignored).
