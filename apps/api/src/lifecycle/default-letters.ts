import type { LetterKey } from "@peopleos/validation";

/** Names HR can write in double braces in a letter; each is replaced with the employee's own value. */
export const LETTER_PLACEHOLDERS = [
  "employee_name",
  "employee_code",
  "designation",
  "department",
  "centre",
  "manager_name",
  "date_of_joining",
  "probation_end_date",
  "confirmation_date",
  "last_working_date",
  "company_name",
  "today",
] as const;

export const LETTER_NAMES: Record<LetterKey, string> = {
  OFFER: "Offer letter",
  APPOINTMENT: "Appointment letter",
  CONFIRMATION: "Confirmation letter",
  EXPERIENCE: "Experience letter",
  RELIEVING: "Relieving letter",
};

/** Starting wording, one paragraph per blank line. HR changes it under Letter templates. */
export const DEFAULT_LETTERS: Record<LetterKey, string> = {
  OFFER: `Dear {{employee_name}},

We are pleased to offer you the position of {{designation}} in the {{department}} department at {{company_name}}, {{centre}}. Your expected date of joining is {{date_of_joining}}.

You will report to {{manager_name}}. The terms of your compensation and benefits are set out in the annexure shared with you separately. This offer is subject to satisfactory verification of your documents and references.

Please sign and return a copy of this letter to confirm your acceptance. We look forward to welcoming you to the team.

Yours sincerely,
Human Resources
{{company_name}}`,
  APPOINTMENT: `Dear {{employee_name}},

With reference to your acceptance of our offer, we are pleased to appoint you as {{designation}} in the {{department}} department at {{centre}}, with effect from {{date_of_joining}}. Your employee code is {{employee_code}}.

You will be on probation until {{probation_end_date}}. During this period either side may end the employment with the notice stated in the company's policy. On satisfactory completion you will be confirmed in writing.

You will report to {{manager_name}} and will follow the policies of {{company_name}} as they apply from time to time.

Yours sincerely,
Human Resources
{{company_name}}`,
  CONFIRMATION: `Dear {{employee_name}},

We are happy to inform you that, on a review of your performance, your services as {{designation}} in the {{department}} department are confirmed with effect from {{confirmation_date}}.

All other terms of your employment remain unchanged. We thank you for your contribution and wish you continued success with {{company_name}}.

Yours sincerely,
Human Resources
{{company_name}}`,
  EXPERIENCE: `To whom it may concern,

This is to certify that {{employee_name}} (employee code {{employee_code}}) worked with {{company_name}} as {{designation}} in the {{department}} department from {{date_of_joining}} to {{last_working_date}}.

During this period we found them sincere and dedicated to their work. We wish them the very best in their future career.

Issued on {{today}}.

Human Resources
{{company_name}}`,
  RELIEVING: `Dear {{employee_name}},

This is to confirm that your resignation has been accepted and that you stand relieved from the services of {{company_name}} as {{designation}} with effect from the close of working hours on {{last_working_date}}.

We confirm that you have completed the exit formalities. Your full and final settlement will be processed as per company policy.

We thank you for your service and wish you every success.

Yours sincerely,
Human Resources
{{company_name}}`,
};