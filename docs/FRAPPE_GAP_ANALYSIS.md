# Frappe HR compared with the Oncare HRMS

What Oncare's Frappe HR (oncarecancer.m.frappe.cloud) now has that this HRMS does not, found by reading it
through a signed-in browser on 28 Dec 2026. Only what the signed-in account may read was looked at, and nothing
was changed in Frappe.

## How it was read

- The account is an intern account: `/api/resource/Employee`, `frappe.client.get_list` and the Employee Information
  report only return its own record (or 403). Gender, date of birth, mobile and joining date of the other people
  therefore still need an HR Manager's CSV export of the Employee list, or a Frappe role for this account.
- What does work without extra rights:
  - `/api/resource/Workspace?fields=["name","module"]` lists the 40 workspaces; `/api/resource/Workspace/<name>` shows
    which custom block a workspace holds.
  - `/api/resource/Custom HTML Block/<name>` returns the block's HTML and JavaScript, and that code names the
    doctypes and fields the feature uses. This is the best source for the data model and the business rules.
  - `/api/resource/Company Policy?fields=[...]` lists the policies (the text is page images, see below).
- `extract_text` cuts at 20,000 characters, so long blocks are read in one go and anything after that is lost.

## Workspaces that are new compared with a standard Frappe HR

Celebrations, Policies, Probation, Tenure, Intern Attendance, My BGV, My ID Card, My Leave, Payroll Cycle, India
Payroll, Tax & Benefits, plus the standard ones (Employee Home, Leaves, Expenses, Performance, Recruitment, Shift &
Attendance, HR Setup, Payroll). The seven Custom HTML Blocks are: Oncare Celebrations, Oncare Policies, My Leave
Balance, Oncare ID Cards, Oncare BGV, Oncare Payroll Cycle, Oncare Probation.

## 1. Company policies (not in this HRMS)

Doctypes `Company Policy` and `Policy Acknowledgement`.

- Policy: title, category, version (for example `AHSPL-HR-POLICY-No.03`), effective date, mandatory, published, summary,
  content. The content of every policy checked is a set of scanned page images (`/private/files/P03-1.jpg` and so on),
  not text.
- Employee flow: list of cards with "Pending, must read and accept" or "Accepted on ...". A banner counts the mandatory
  policies still to accept. The reader is locked down: no copy, no print, a faint watermark of the employee's name,
  code and time. The accept checkbox unlocks only after scrolling to the end of the document.
- Acknowledgement: policy, version, employee, time and the statement text. A new version needs a new acceptance.
- HR flow: add a policy, and an "Acceptance status" table of who has not accepted each mandatory policy.

The 14 published policies (all mandatory):

| No. | Policy | Category | Key rule from the summary |
| --- | --- | --- | --- |
| 01 | Anti-Corruption Policy | HR & Code of Conduct | Zero tolerance; gifts, conflicts of interest, reporting |
| 02 | Disciplinary Policy | HR & Code of Conduct | Misconduct, types of action, inquiry and appeal |
| 03 | Leave Policy | Leave & Attendance | Earned leave 18 days (Apr to Mar), CL 6, SL 6, maternity/paternity, LWP, holidays, comp off |
| 04 | Probation Policy | HR & Code of Conduct | 2 months, extendable by 1 month; 7 days' notice during probation |
| 05 | Retirement Policy | HR & Code of Conduct | Retirement at 58; notice, benefits, re-employment |
| 06 | Whistle Blower Policy | HR & Code of Conduct | Safe, confidential reporting |
| 07 | Code of Conduct Policy | HR & Code of Conduct | Integrity, confidentiality, company property, patient care |
| 08 | Local Conveyance & Outstation Travel Policy | HR & Code of Conduct | Two-wheeler Rs 4.50/km, four-wheeler Rs 8.50/km, cabs at actuals; approval for outstation; claim within 15 working days |
| 09 | Performance Appraisal & Promotion Policy | HR & Code of Conduct | Annual appraisal in April to May; parameters, increments, promotion |
| 10 | Attendance Policy | Leave & Attendance | Working hours, late coming, absence, half day, on duty |
| 11 | Sales Incentive Policy | HR & Code of Conduct | Rs 1,500 per IPD from 8 IPDs, Rs 2,000 per IPD from 12 IPDs, monthly |
| 12 | Flexi Benefits Policy (FBP) | HR & Code of Conduct | Heads: fuel, driver, phone/internet, meal, books, uniform; claim with bills |
| 13 | Anti-Sexual Harassment (POSH) Policy | HR & Code of Conduct | Internal Committee and how to complain; effective 2025-01-02 |
| 14 | Equal Opportunity & Inclusion Policy | HR & Code of Conduct | Equal treatment in hiring, pay, promotion, training; effective 2026-02-02 |

## 2. Where Frappe's rules differ from what this HRMS assumes

| Area | Frappe / policy | This HRMS today |
| --- | --- | --- |
| Leave entitlement | Earned leave 18 (year Apr to Mar), CL 6, SL 6 | CL 12, SL 12, EL 15 with 30 carry (assumed, never confirmed) |
| Salary period | Calendar month, 1st to last day | Same |
| Loss of pay window | Attendance cycle 26th of the previous month to 25th of the month | Calendar month |
| Loss of pay count | Absent days + half days x 0.5 + leave without pay; unmarked working days are NOT counted unless HR adds them | Absent, half days and unpaid leave of the calendar month |
| Promoters | ONC001, ONC002, ONC020 are paid in full without attendance | Not modelled |
| Joiners after the 25th | Slip is calculated and costed in that month, paid with the next month's salary (Salary Withholding) | Not modelled |
| LOP review | A saved, editable "Payroll LOP Sheet" per month with remarks, applied to draft slips | LOP is computed inside the payroll run |
| First cycle | Frappe's first attendance cycle starts 1 Jan 2027 (December was paid from Kredily, the old system) | n/a |
| Probation | 2 months plus 1 extension, 7 days' notice | Probation list exists; the length is per employee |
| Travel | Per-km rates and a 15-working-day claim limit | Expense categories with a per-claim limit only |
| Flexi benefits | Six heads claimed with bills | Not modelled |
| Sales incentive | Per-IPD slabs | Not modelled |

## 3. Background verification (BGV), not in this HRMS

Doctypes `BGV Record` (one per employee: employee, consent, consent_on) with child rows `BGV Document` (check_type,
details, attachment, submitted_on, verification_status Verified / Rejected / Waived, verified_on, hr_remarks,
not_applicable).

Thirteen checks: PAN Card, Aadhaar Card, Personal Email, Personal Mobile, Address Proof, Highest Education
Certificate, Other Education Certificates (optional), Previous Employment Letter (optional), Last 3 Months Payslips
(optional), Bank Proof, Police Verification (optional), Reference 1, Reference 2. The employee ticks a consent first
("true and genuine, consent to verification with issuing authorities, previous employers and references"), fills each
item, uploads a PDF or image up to 5 MB, and HR verifies, rejects with a remark, or waives each item.

Automatic checks on submit: PAN format and 4th letter P (individual) and 5th letter equal to the surname's first
letter; Aadhaar 12 digits, not starting 0 or 1, Verhoeff checksum; personal email format and not an Oncare address;
Indian mobile; IFSC format and an account number of 9 to 18 digits; references need a phone or email. Each is compared
with the value in the HR record and flagged when it differs. HR sees all employees with progress and a filter
(waiting for HR, needs correction, fully verified, not started).

Employee fields this uses: pan_number, custom_aadhaar_number, personal_email, cell_number, current_address, bank_name,
bank_ac_no, company_email, prefered_email.

## 4. Not yet read

ID Cards, Celebrations, My Leave Balance (blocks); the workspaces Tenure, Intern Attendance, India Payroll,
Tax & Benefits, Performance, Recruitment, HR Setup; and the page images of 8 of the 14 policies (Anti-Corruption,
Disciplinary, Retirement, Whistle Blower, Code of Conduct, Performance Appraisal & Promotion, POSH, Equal
Opportunity & Inclusion). Re-verified 29-Dec-2026: the account's access is unchanged — still only its own Employee
record (`INT-TMP-03`), the `Company Policy` list (confirmed all 14 are mandatory and published), and the Custom
HTML Block / Workspace definitions. Other employees' personal data (gender, DOB, mobile, PAN, Aadhaar, bank,
address) still 403s; an HR Manager CSV export or a wider Frappe role is the only way to get it, not something
readable from here.

### Probation Policy (read in full, 29-Dec-2026)

Applies to all new employees in the **permanent category** only. 2 months' probation from date of joining,
extendable by 1 month at management's discretion. HR issues a confirmation letter if performance/conduct are
satisfactory; otherwise probation is extended or employment ends per company guidelines. Either side may end
employment during probation with **7 days' written notice or salary in lieu**; gross misconduct ends it immediately,
no notice. Statutory benefits (PF, ESI) apply during probation as per law; company-specific benefits may start only
after confirmation. The reporting manager, with HR, does periodic performance reviews during probation.

### Attendance Policy (read in full, 29-Dec-2026)

Standard hours (example given in the template, likely centre/role-specific in practice): 9:30 AM–6:30 PM, Monday to
Saturday, with a 1-hour lunch/tea break. Attendance recorded daily (biometric/swipe/register); unrecorded attendance
counts as absence unless regularized by manager/HR. **Up to 2 late arrivals a month may be condoned**; habitual late
coming/early leaving is LOP or adjusted against CL. Unapproved absence is unauthorized and may draw disciplinary
action. **Leaving office for more than 4 hours is a half-day**; **short leave under 2 hours** is allowed with the
reporting manager's prior approval (a concept this HRMS has no equivalent for — closest is a half-day leave).
Leave must be applied for in advance; unapproved absence with no leave balance is a salary deduction. Field/outstation
work must be marked "On Duty" with manager approval.

### Local Conveyance & Outstation Travel Policy (read in full, 29-Dec-2026)

Local: own two-wheeler ₹4.50/km, own four-wheeler ₹8.50/km (distance log with start/end locations required); cabs,
auto, metro, public transport at actuals against bills. Outstation: needs prior management approval (purpose,
destination, estimated cost); actual travel/stay/meal expenses reimbursed against bills, subject to approval.
Claims go through Frappe HR Expenses, approved first by the reporting manager then HR, **within 15 working days of
travel**; duplicate bills/claims are auto-rejected. Travel between home and office is never reimbursed unless
explicitly approved as official work. Falsifying or inflating a claim is handled under the Disciplinary Policy.

### Flexi Benefits Policy / FBP (read in full, 29-Dec-2026) — not modelled in this HRMS

This is a **salary-structuring** benefit, not a simple expense category: an employee opts to route part of their
own CTC into one or more heads — fuel, driver's salary (if provided a car), phone/internet, meal vouchers, books
and periodicals, uniform/attire allowance (role with a dress code) — and claims it back against real bills.
Claims for the financial year must reach HR/Finance by **end of February**; approved claims against valid bills are
tax-free reimbursement, anything unclaimed by the cutoff (or unsupported) is added back to taxable salary. FBP is
optional, available only if it's part of the employee's salary structure, and management can amend or withdraw it.

### Sales Incentive Policy (read in full, 29-Dec-2026) — not modelled in this HRMS

For the sales team only, on **unique IPD (in-patient department) admissions** they are directly responsible for
generating; a repeat admission of the same patient does not count twice. Calculated monthly, paid with the
following month's salary, subject to Finance + HR verifying the IPD count.

- Below 8 unique IPDs in the month: **no incentive at all**.
- 8 to 11 unique IPDs: **₹1,500 per IPD** for every one of them (e.g. 9 IPDs → ₹13,500).
- 12 or more unique IPDs: **₹2,000 per IPD for every one of them that month**, not a mix of rates — crossing 12
  bumps the whole month's count to the higher rate (e.g. 13 IPDs → ₹26,000, not 12×1,500 + 1×2,000).

Disputes on IPD count/eligibility are decided by Management and are final. Incentive is over and above fixed salary
and subject to normal statutory deductions.

## 5. Suggested order

1. DONE: leave types now follow the Leave Policy (read from its five page images): EL 18 (carry/accumulation cap 30), CL 6 (max 2 days in a month), SL 6, maternity 182 days, paternity 14, miscarriage 42, tubectomy 14, adoption 84, comp off to be used within 2 months, LOP. Rules a leave type cannot hold (EL only after probation, CL not joined to EL/SL, sick certificate over 2 days, EL paid out only at exit) are written in each description. Applied to the dev database too.
2. DONE: payroll rules now follow the attendance cycle (26th to 25th), promoters/founders can be marked exempt from attendance on their salary, and a joiner after the 25th has their payslip held until released with a later month's payroll (claims and encashments wait too, and are never paid twice). Not built: a separate, standalone "LOP sheet" to review before creating slips, since the existing per-payslip LOP and hold overrides on a draft already give HR that control.
3. DONE: company policies module added (plain text, not scanned/watermarked page images — a deliberate simplification). HR can create/edit/publish a policy (title, category, version, effective date, mandatory flag, summary, content) and see an acceptance-status table of who has and hasn't accepted each mandatory policy. Every employee can read published policies and accept them; a new version resets their acceptance. `policy:read` is granted to every role, `policy:manage` to HR_ADMIN/SUPER_ADMIN only.
4. DONE: background verification. One consent plus the 13 checks from the Frappe doctype (PAN, Aadhaar, personal email, personal mobile, address proof, highest education certificate, other education certificates, previous employment letter, last 3 months' payslips, bank proof, police verification, and two references; the last four and police verification are optional, the rest mandatory). An employee gives consent, then fills each item (a value, a file, or both) and HR verifies, rejects with a reason, or waives it. PAN, Aadhaar (Verhoeff checksum), mobile, email and IFSC/account format are checked the moment they are submitted, and PAN's surname letter, PAN/Aadhaar/mobile/email/IFSC/account are compared against the employee's own profile and flagged — not blocked — when they differ, exactly as the Frappe automatic checks do. HR gets a dashboard filterable by not started, waiting for HR, needs correction, fully verified. Not built: Frappe's own scanned/watermarked document store (reuses the same plain file storage as Documents) and its hard-coded reference-check workflow beyond "give a phone or email".
5. The rest once read.
