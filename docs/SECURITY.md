# Security

## Implemented and tested

  Control   Detail  
 --- --- 
  Password storage   Argon2id (19 MiB, 2 passes, 1 lane, OWASP minimum), PHC format so parameters can be raised later  
  Password policy   12–128 chars with upper, lower, digit, symbol. Breached-password screening is planned  
  Brute force   5 failed sign-ins lock the account for 15 minutes (counts password and MFA failures). Per-IP throttling (10/min on auth endpoints, 120/min default). Unknown-email logins cost the same time as known ones  
  Sessions   15-minute JWT access token (HS256, issuer/audience pinned) + rotating refresh token. Session row checked on every request, so revoke/disable/role changes are immediate. Absolute lifetime: web 12 h, mobile 30 d (assumptions)  
  Refresh theft   A retired refresh token replayed after a 30 s grace revokes the whole session and writes an audit entry  
  Web cookies   `po_at` (SameSite=Lax) and `po_rt` (SameSite=Strict, path `/api/v1/auth`), httpOnly, Secure in production. Tokens are never in the response body for web  
  CSRF   Cookie-authenticated writes require `x-peopleos-client: web` and an allowed `Origin`; foreign-origin unsafe requests are rejected globally  
  MFA   TOTP (RFC 6238, tested against RFC vectors), ±1 step window, replay blocked, secret encrypted with AES-256-GCM bound to the user id  
  Authorization   Every endpoint is deny-by-default behind the global guard; scope is evaluated server-side against the resource. Frontend permission hints are cosmetic  
  Privilege escalation   Grant/role changes require holding the same permissions in a covering scope; Super Admin role is immutable; the last active Super Admin cannot be disabled or demoted  
  Files   Selfies and employee documents are stored outside the database in a private folder (`STORAGE_DIR`, default `<repo>/storage`, git-ignored) and are never served directly. Every download goes through an authorised endpoint (scope checked, documents audited, `Cache-Control: no-store`, always as an attachment). Uploads are identified by their first bytes, not their names or declared types, and limited to 8 MB (documents) and 300 KB (selfies). Not yet done: antivirus scanning, encryption of the files themselves at rest (use an encrypted volume or bucket), a retention and deletion schedule for selfies and removed documents (decide with HR and legal).
Audit   Append-only (schema guard in the application; database user limited to insert and find in production). Secrets redacted by key pattern. Written in the same transaction as the change  
  Transport/headers   Helmet on API; security headers on web; request ids; auth headers and cookies redacted from logs  
  Input validation   zod on every request body and query; unknown ids rejected as 422  

## Also implemented

- Forgot-password and invitation links: random 256-bit tokens, only the SHA-256 stored, single use, 30 min (reset) or 72 h (invite), previous links invalidated, every session revoked on use, identical response for known and unknown emails, emails sent without waiting (no timing signal).
- Identity numbers and bank account numbers: AES-256-GCM bound to the employee and field, last four characters kept for masked display, keyed hash for duplicate detection. Full values only for holders of `employee:read_sensitive`, and never in lists or audit entries.

## Planned

- Field-level encryption for PAN, Aadhaar, bank accounts (the `FieldEncryption` service exists; used for MFA now) and field-level read permissions (`employee:read_sensitive`, `employee:read_compensation`).
- Secure file upload (type sniffing, size limits, malware scanning, private bucket, signed URLs).
- MFA recovery codes, breached-password check, suspicious-login detection and alerts.
- Key rotation procedure for `FIELD_ENCRYPTION_KEY` and `JWT_SECRET`.
- Retention and deletion policy aligned with the Digital Personal Data Protection Act, 2023 and statutory record-keeping periods (to be confirmed with counsel). Payroll and attendance records are retained, not deleted.
- Backup/restore runbook with tested restores.
- Production database role without TRUNCATE on `AuditLog`.
- Independent penetration test before go-live.

## Secrets

`.env` is git-ignored; `.env.example` holds placeholders only. Production secrets come from the platform secret store. The seed script reads `SEED_ADMIN_*` from the environment and the account must change the password at first sign-in.
