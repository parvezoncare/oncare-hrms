/**
 * Oncare's company policies as plain text, typed from the policy documents (Aedos Health Solutions
 * Pvt Ltd, signed by the Director). Used by `import:policies`. Each policy is mandatory and published.
 */
export interface PolicySeed {
  title: string;
  category: string;
  version: string;
  summary: string;
  content: string;
}

const LEAVE = `AHSPL-HR-POLICY No.03 - LEAVE POLICY
Aedos Health Solutions Private Limited (Oncare Cancer Center)

OBJECTIVE
Outline leave entitlements for employees and provide guidelines for utilization of leave.

CONTENTS
Paid Leave, Casual and Sick Leave, Maternity Leave, Leave Without Pay, Paid Holidays, Compensatory off.
Interpretational authority in case of requirement: Authorized Person.

1. PAID LEAVE / EARNED LEAVE
Paid Leave is leave with pay. It is intended for rest, recreation, illness and personal reasons. The entire leave quantum is categorized as "Paid Leave".

Applicability
- All employees on the rolls of Aedos Health Solutions Pvt. Ltd.
- Consultants working with Aedos Health Solutions Pvt. Ltd. on a full-time basis.

Leave entitlement: 18 days per year (April to March)
- Leaves are credited to all employees at the beginning of the financial year, i.e. 1st April, on a pro rata basis. Employees joining in between the year get a proportionate leave balance for the calendar year.
- New joiners are entitled to avail the leave after completion of the probation period.
- No employee is permitted to avail earned leave for more than 30 days in 1 calendar year (April to March). In certain cases an employee can avail earned leave for more than 30 days in 1 calendar year by taking necessary approval from the Reporting Manager and HR.
- Intervening holidays or weekly-offs during the leave period are not counted as leave.
- Leave can be availed for full or half a day and in multiples of the same.
- It is necessary to avail 3 days of leave in a year (April to March), subject to availability of leave balance. For new joinees this rule is not applicable for the first year.
- If an employee resigns with advance leave claimed against his or her credit, the same will be deducted during Full and Final Settlement.
- If an employee, on a business trip or training at an overseas location, the period of assignment is treated as normal service and leaves as applicable in India are credited to his or her leave balance.

Leave approval process
Application for leave is routed through proper mail to HR and the Functional Head.

Leave policy
- If leave is planned for more than 3 days, employees should ensure sufficient advance application through mail to HR and the Functional Head.
- Post facto leave approval should be avoided. In genuine cases it is allowed, and such approval should be immediately submitted to HR.
- Depending on current workload demands, the approving authority may decline the leave request.

Accumulation of leave
Maximum Earned Leave accumulation allowed is up to 30 days. Earned Leave balance over and above 30 days lapses.

Leave encashment
Leave encashment is possible in the following instances: resignation, retirement, death, total permanent disablement.
Note:
- If an employee is relieved after the 15th day of the month, the leave account is credited with the full month's leave entitlement.
- Employees relieved before the 15th are not eligible for any credit for the last month.
- If an employee is relieved early by mutual consent, the earned leaves are adjusted with the remaining days of the notice period not served.

Compulsory encashment
A maximum of 30 earned leaves can be encashed at the time of relieving an employee. Over and above 30 leaves lapse and there is no encashment. Basic salary is considered for leave encashment.

Income tax
Leave encashment payment is subject to income tax deduction. It is included in the gross income of the respective financial year for the purpose of tax calculation.

Cancellation of leave
Employees can apply through mail for cancellation of leave requests.

2. CASUAL AND SICK LEAVE
Applicability
- All employees of Aedos Health Solutions Pvt. Ltd.
- Consultants working with Aedos Health Solutions Pvt. Ltd. on a full-time basis.

Leave entitlement
- Casual Leave: 6 days in a financial year.
- Sick Leave: 6 days in a financial year.

Other guidelines
- CL and SL are credited to the individual leave account at the beginning of the financial year on a pro rata basis.
- An employee is entitled to avail the leave from day one of joining.
- Employees shall not avail casual leave for more than 2 days in a month.
- CL cannot be clubbed with paid leave / earned leave or sick leave.
- Earned leave can be clubbed with sick leave if the sick leave balance is exhausted.
- Sick leave can be allowed in case of sickness only. Employees have to submit the fitness certificate issued by a competent doctor in case sick leave is more than 2 days.

Accumulation of casual and sick leave
Casual / Sick Leave cannot be carried forward to the next financial year and unavailed leave lapses.

Leave approval
Application for leave is routed through proper mail.

3. MATERNITY / PATERNITY LEAVE
- Any female employee can take a total of 26 weeks of leave as maternity leave: eight weeks immediately preceding the expected date of delivery and eighteen weeks immediately after the actual date of delivery.
- Any male employee can take a total of 02 weeks of leave as paternity leave.
- Maternity leave is only applicable to female employees who have spent the minimum number of days in the system (the scanned policy is hard to read here, HR to confirm: 60 or 80 days).

Entitlement
- For pregnancy: total maternity leave of 26 weeks, eight weeks immediately preceding the birth and eighteen weeks immediately after the actual date of birth. A woman who is already a mother of 2 children is eligible for 12 weeks of maternity leave from the 3rd child.
- For illness: in case of miscarriage or medical termination of pregnancy, an employee shall, on production of such proof as may be prescribed, be entitled, in addition to the period of absence allowed to her, to a paid leave for a maximum period of 6 weeks immediately following the day of her miscarriage or medical termination of pregnancy.
- In case of a tubectomy operation, a woman employee is entitled to paid leave of 2 weeks immediately following the day of her tubectomy operation.
- For adoption: maternity leave of 12 weeks to women employees who adopt a child below the age of 3 months, or a commissioning mother, i.e. mothers who have children through surrogacy.

Leave approval
Female employees must notify the company well in advance and in writing, and produce a medical certificate confirming the pregnancy and detailing the expected date of birth and the date on which maternity leave is to commence.

Other guidelines
- Payment of salary during maternity leave is at full pay. However, maternity leave is granted only if the employee has no more than two children born to her at the time of producing the medical certificate confirming her pregnancy.
- Any rest day or public holiday that falls during maternity leave is counted as part of the maternity leave and does not give rise to any additional leave or payments.
- This leave is over and above other leave entitlements.
- All the other rules governing this policy are subject to the provisions of the Maternity Benefit Act.

4. LEAVE WITHOUT PAY
Applicability
- All employees of Aedos Health Solutions Pvt. Ltd.
- Consultants working with Aedos Health Solutions Pvt. Ltd. on a full-time basis.
- Unapproved leaves by the immediate manager are considered Loss of Pay (LOP). The same has to be communicated by managers to their subordinates.
Under exceptional circumstances, such as serious illness, the company may authorize such leave only when all other forms of leaves are exhausted.

5. HOLIDAYS AND COMPENSATORY OFFS
Apart from the weekly offs, the Company announces a list of National Holidays and Festivals each year.
If the employee is working on off days to complete his or her backlog, he or she is not eligible for any comp off. Otherwise, for business requirements, employees should exercise the comp off within 2 months with prior functional head approval.

For and on behalf of COMPANY
MR. AMAR SNEH (Director)`;

export const LEAVE_POLICY: PolicySeed = {
  title: "Leave Policy",
  category: "Leave & Attendance",
  version: "AHSPL-HR-POLICY-No.03",
  summary: "Earned leave 18 days (Apr to Mar), CL 6 and SL 6 days, maternity/paternity, LWP, holidays and comp off.",
  content: LEAVE,
};

const PROBATION = `AHSPL-HR-POLICY No.04 - PROBATION POLICY
Aedos Health Solutions Private Limited (Oncare Cancer Center)

OBJECTIVE
The purpose of this policy is to define the probationary period for new employees of Aedos Health Solutions Private Limited (Oncare Cancer Center) and outline the expectations, monitoring, and confirmation process during this period.

SCOPE
This policy applies to all new employees (permanent category) of Aedos Health Solutions Private Limited.

PROBATION PERIOD
- All new employees are placed on probation for 2 months from their date of joining.
- The probation period may be extended by up to 1 month based on performance and management's discretion.
- During the probationary period, the employee's performance, conduct, and overall suitability for the role are evaluated.

CONFIRMATION OF EMPLOYMENT
- At the end of the probation period, if performance and conduct are satisfactory, the employee is issued a confirmation letter by HR.
- If performance is not satisfactory, the probation may be extended or employment may be terminated as per company guidelines.

SEPARATION DURING PROBATION
- Either party (employee or employer) may terminate the employment during probation by giving 07 days' written notice or salary in lieu thereof.
- In case of gross misconduct, termination may be immediate, without notice.

BENEFITS DURING PROBATION
- Employees on probation are eligible for statutory benefits (like PF, ESIC, etc.) as per applicable laws.
- Company-specific benefits may commence after confirmation, unless otherwise specified.

PERFORMANCE REVIEW
- The Reporting Manager, in coordination with HR, conducts periodic performance reviews during probation.
- Feedback and guidance are provided to help the employee align with company expectations.

POLICY REVIEW
This policy is reviewed periodically by the HR Department of Aedos Health Solutions Private Limited (Oncare Cancer Center) to ensure alignment with business and statutory requirements.

For and on behalf of COMPANY
MR. AMAR SNEH (Director)
** Policy is subject to management discretion.`;

export const PROBATION_POLICY: PolicySeed = {
  title: "Probation Policy",
  category: "HR & Code of Conduct",
  version: "AHSPL-HR-POLICY-No.04",
  summary: "2-month probation (extendable by 1 month), confirmation and 7-day notice during probation.",
  content: PROBATION,
};

const ATTENDANCE = `AHSPL-HR-POLICY No.10 - ATTENDANCE POLICY
Aedos Health Solutions Private Limited (Oncare Cancer Center)

1. OBJECTIVE
This policy defines the rules and procedures for employee attendance to ensure punctuality, accountability, and smooth functioning of business operations.

2. WORKING HOURS
- Standard working hours are [e.g., 9:30 AM to 6:30 PM, Monday to Saturday] with 1-hour lunch/tea breaks included.
- Employees are expected to be present at their workstation and ready to work at the start of the shift as per business requirement.

3. ATTENDANCE RECORDING
- Attendance must be recorded daily through the Company's designated system (biometric, swipe card, or attendance register).
- Late arrival or early departure must be logged and will be monitored by HR.
- Any failure to record attendance will be treated as absence unless regularized with manager/HR approval.

4. LATE COMING AND EARLY LEAVING
- Up to [e.g., 2 late arrivals] in a month may be condoned.
- Habitual late coming / early leaving will be treated as loss of pay or adjustment against Casual Leave (CL).

5. ABSENTEEISM
- Any absence without prior approval or intimation will be treated as unauthorized absence.
- Repeated absenteeism may attract disciplinary action.

6. HALF-DAY AND SHORT LEAVE
- Employees leaving office for more than 4 hours will be treated as half-day leave.
- Short leave (less than 2 hours) may be allowed with prior approval from the reporting manager.

7. LEAVE INTEGRATION
- Employees must apply for leave through the HR system in advance.
- Unapproved absence will result in deduction from leave balance or salary (if no leave available).

8. OUTSTATION WORK / FIELD WORK
- Attendance for field visits, client meetings, or outstation assignments must be marked as "On Duty" with manager's approval.

9. GENERAL GUIDELINES
- Consistent punctuality and attendance form part of performance evaluation.
- Exceptions to this policy require prior approval of management.

10. POLICY REVIEW
This policy is reviewed periodically by the HR Department of Aedos Health Solutions Private Limited (Oncare Cancer Center) and may be updated as required.

For and on behalf of COMPANY
MR. AMAR SNEH (Director)`;

export const ATTENDANCE_POLICY: PolicySeed = {
  title: "Attendance Policy",
  category: "Leave & Attendance",
  version: "AHSPL-HR-POLICY-No.10",
  summary: "Working hours, recording attendance, late coming, absence, half day and on-duty.",
  content: ATTENDANCE,
};

const TRAVEL = `AHSPL-HR-POLICY No.08 - LOCAL CONVEYANCE AND OUTSTATION TRAVEL POLICY
Aedos Health Solutions Private Limited (Oncare Cancer Center)

OBJECTIVE
The objective of this policy is to reimburse employees of Aedos Health Solutions Private Limited (Oncare Cancer Center) for travel expenses incurred for official duties, ensuring fair, transparent, and efficient processes.

SCOPE
This policy applies to all employees of Aedos Health Solutions Private Limited who are required to travel within the city / local limits for official purposes.

LOCAL CONVEYANCE
a) Use of personal vehicle
- Two-wheeler: reimbursed at Rs 4.50 per km.
- Four-wheeler: reimbursed at Rs 8.50 per km.
Employees using their own vehicle must maintain accurate records of distance travelled (with start and end location) and submit the same with the reimbursement claim.

b) Online cab services / public transport
- Actual expenses incurred using Ola / Uber / other online cab services, auto-rickshaw, metro, or other public transport may be claimed.
- Valid bills / receipts must be submitted along with the claim.

OUTSTATION TRAVEL
a) Prior approval
- All outstation travel must be approved by Management in advance.
- Travel requests should mention purpose, destination, and estimated costs.

b) Reimbursement
- Actual expenses on travel (train, flight, cab, bus, etc.) are reimbursed, subject to submission of valid receipts / invoices.
- Stay and meals, if reimbursable, must be as per management approval and supported by bills.

COMPANY-ARRANGED TRANSPORT
Where applicable, the company may arrange travel directly, in which case no reimbursement is applicable.

REIMBURSEMENT PROCESS
- Employees must submit the claim in the HR app (Expenses), with supporting bills / receipts attached as a PDF, image or Excel file.
- All claims must be submitted within 15 working days from the date of travel.
- Claims are approved first by the employee's Reporting Manager and then by HR. Duplicate bills or claims are rejected automatically.

GENERAL GUIDELINES
- Only official travel is eligible for reimbursement.
- Travel between residence and office is not reimbursed, unless explicitly approved for official work.
- Employees are encouraged to use the most cost-effective and safe mode of travel.
- Falsification or exaggeration of claims results in disciplinary action under the company's Disciplinary Policy.

POLICY REVIEW
This policy is reviewed periodically by the HR and Finance Department of Aedos Health Solutions Private Limited (Oncare Cancer Center) and may be updated as required.

For and on behalf of COMPANY
MR. AMAR SNEH (Director)
** Policy is subject to management discretion.`;

export const TRAVEL_POLICY: PolicySeed = {
  title: "Local Conveyance & Outstation Travel Policy",
  category: "HR & Code of Conduct",
  version: "AHSPL-HR-POLICY-No.08",
  summary: "Two-wheeler Rs 4.50/km, four-wheeler Rs 8.50/km, cabs at actuals, outstation approval; claims within 15 working days.",
  content: TRAVEL,
};

const FLEXI = `AHSPL-HR-POLICY No.12 - FLEXI BENEFITS POLICY
Aedos Health Solutions Private Limited (Oncare Cancer Center)

1. OBJECTIVE
The Flexi Benefits Plan (FBP) allows employees to structure a part of their salary in a tax-efficient manner by opting for reimbursements against actual expenses incurred.

2. ELIGIBLE COMPONENTS
Employees can opt for one or more of the following flexible allowance heads:
1. Fuel Reimbursement - fuel expenses for a personal car / two-wheeler used for official purposes.
2. Driver Salary Reimbursement - salary paid to a driver (for employees provided with a car facility).
3. Telephone / Internet Reimbursement - expenses on mobile, landline, or data connection used for official purposes.
4. Meal / Food Coupons - meal vouchers or reimbursements as per Income Tax exemptions.
5. Books and Periodicals - expenses incurred towards professional books, magazines, journals, etc.
6. Uniform / Attire Allowance - (if applicable for roles with a dress code).
(The Company may add or modify components from time to time as per statutory guidelines.)

3. CLAIM AND DOCUMENTATION
- Employees must submit valid bills / receipts against the selected FBP components.
- Claims should be submitted periodically through the HR / Finance portal.
- All claims for the financial year must be submitted latest by February month-end to enable processing in payroll.
- Any unclaimed amount by the cutoff date is treated as taxable salary.

4. TAX TREATMENT
- Approved claims against valid documents are treated as tax-free reimbursements as per the Income Tax Act.
- Unclaimed or ineligible amounts are added to the employee's taxable income and taxed accordingly.

5. GENERAL GUIDELINES
- FBP is optional and available only to employees as per their salary structure.
- Employees are responsible for the authenticity of bills submitted. False claims may attract disciplinary action.
- Management reserves the right to amend or withdraw this policy at its discretion.

For and on behalf of COMPANY
MR. AMAR SNEH (Director)`;

export const FLEXI_POLICY: PolicySeed = {
  title: "Flexi Benefits Policy (FBP)",
  category: "HR & Code of Conduct",
  version: "AHSPL-HR-POLICY-No.12",
  summary: "Flexi benefit heads (fuel, driver, phone/internet, meal, books, uniform) and how to claim with bills.",
  content: FLEXI,
};

const SALES_INCENTIVE = `AHSPL-HR-POLICY No.11 - SALES INCENTIVE POLICY
Aedos Health Solutions Private Limited (Oncare Cancer Center)

1. OBJECTIVE
To motivate and reward the Sales Team for achieving monthly patient acquisition targets, this policy defines the criteria and calculation method for incentives on IPDs (In-Patient Department admissions).

2. ELIGIBILITY
- All sales team members directly responsible for generating patient IPDs are covered under this policy.
- Only unique IPDs are considered (i.e., no repeat admissions of the same patient are counted).
- Incentives are calculated monthly.

3. INCENTIVE STRUCTURE
Slab 1 - 8 IPDs (unique count)
If a sales team member achieves 8 unique IPDs in a month, they are eligible for an incentive of Rs 1,500 per IPD.
Example: 9 IPDs in a month = 9 x 1,500 = Rs 13,500.

Slab 2 - 12 IPDs (unique count)
If a sales team member achieves 12 or more unique IPDs in a month, they are eligible for an incentive of Rs 2,000 per IPD.
Example: 13 IPDs in a month = 13 x 2,000 = Rs 26,000.

Important condition
- Incentive is paid only if the minimum threshold of 8 unique IPDs is met.
- No incentive is paid for less than 8 IPDs.
- If a sales team member crosses 12 IPDs, then all IPDs for that month are paid at Rs 2,000 each (not a mix of slabs).

4. PAYOUT
- Incentives are calculated on a monthly basis and paid along with the following month's salary on management approval.
- Incentive payout is subject to verification of unique IPD records by the Finance and HR team.

5. GENERAL TERMS
- The Company reserves the right to amend or withdraw this policy at its discretion.
- Any dispute regarding IPD count or eligibility will be resolved by Management, and its decision shall be final.
- Incentives are over and above fixed salary and are subject to statutory deductions (if any).

For and on behalf of COMPANY
MR. AMAR SNEH (Director)`;

export const SALES_INCENTIVE_POLICY: PolicySeed = {
  title: "Sales Incentive Policy",
  category: "HR & Code of Conduct",
  version: "AHSPL-HR-POLICY-No.11",
  summary: "Monthly incentive for the sales team: Rs 1,500 per IPD from 8 IPDs, Rs 2,000 per IPD from 12 IPDs.",
  content: SALES_INCENTIVE,
};

export const POLICIES: PolicySeed[] = [LEAVE_POLICY, PROBATION_POLICY, ATTENDANCE_POLICY, TRAVEL_POLICY, FLEXI_POLICY, SALES_INCENTIVE_POLICY];
