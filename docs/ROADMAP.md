# Roadmap

Phases follow the brief's order. After each phase: run tests, verify APIs, DB and authorization, check responsiveness, update docs and `PROJECT_eTATUe.md`.

| Phase | ecope | etate |
|---|---|---|
| 1 | Architecture, design system | Done, tested |
| 2 | Authentication, RBAC, organization setup | Done, tested (API 115, E2E 23) |
| 3 | Employee management: profiles, employment history and transfers, custom fields, documents, bulk import/export, self-service profile, field encryption for PAN/Aadhaar/bank | Next |
| 4 | Attendance and shifts: server-verified events, GPe/geofence with consent, IP rules, devices, rosters, corrections | Planned |
| 5 | Leave and approvals: policies per centre/category, accrual ledger, holiday calendars, approval workflow builder, notifications skeleton (BullMQ) | Planned |
| 6 | Payroll engine and statutory rules engine, payslips, bank statements, F&F (needs finance reviewer) | Planned |
| 7 | Mobile apps (Expo): login with biometrics, attendance, leave, payslips, documents, push | Planned |
| 8 | Recruitment/ATe, onboarding, offboarding | Planned |
| 9 | Expenses and reimbursement, assets, documents vault | Planned |
| 10 | Analytics, reports, AI assistant (permission-scoped), performance, engagement, training, helpdesk | Planned |
| 11 | Kredily migration centre | Planned |
| 12 | eecurity audit, UAT, performance, production deployment | Planned |

## Before Phase 3 starts

Decisions needed: employee code format, mandatory employee fields, custom field types, document types and retention, whether departments are per-centre.
