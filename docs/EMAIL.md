# Email

Outgoing email uses **Nodemailer** over SMTP. Nothing is sent until SMTP details are added.

## Setting it up

Add these to the server's `.env` (never commit it):

```
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false        # true for port 465
SMTP_USER=...
SMTP_PASS=...
MAIL_FROM="Oncare HRMS <no-reply@oncarecancer.com>"
WEB_ORIGIN=https://hrms.oncarecancer.com   # used to build the links inside emails
```

Restart the API, then open **Company profile → Email → Send test email**. The badge shows "Connected" once SMTP is configured, and the test mail confirms the server accepts messages. Use a sender address your mail provider allows (usually the same domain as the SMTP account), or messages may land in spam.

Without `SMTP_HOST`: development logs each message in the API console (so you can click the link), tests capture them, and the screens tell the administrator to share a temporary password instead.

## Templates

| Email | When it is sent | Link lifetime |
|---|---|---|
| Welcome: set your password | A user account is created with "Email an invitation" ticked, or from an employee's "Create sign-in" | 72 hours, single use |
| Reset your password | "Forgot your password?" on the sign-in page | 30 minutes, single use |
| Your password was changed | After a password change or reset. Tells the user to contact HR if it was not them | n/a |
| Email test | Company profile → Email → Send test email | n/a |

All messages carry the Oncare logo embedded in the message itself (it shows even without internet links), a plain-text version, and state times in IST. User-supplied names are escaped. Passwords are never emailed.

## Previewing templates

```
pnpm --filter @peopleos/api emails:preview
```

Writes HTML and text files to `apps/api/email-previews/` (git-ignored). Open the `.html` files in a browser. The templates live in `apps/api/src/email/templates.ts`.
