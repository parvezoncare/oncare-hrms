# Roadmap

Phases follow the brief's order. After each phase: run tests, verify APIs, DB and authorization, check responsiveness, update docs and `PROJECT_STATUS.md`.

| Phase | Scope | State |
|---|---|---|
| 1 | Architecture, design system | Done, tested |
| 2 | Authentication, RBAC, organization setup | Done, tested (API 266, E2E 51) |
| 3 | Employee management: profiles, employment history and transfers, custom fields, documents, bulk import/export, self-service profile, field encryption for PAN/Aadhaar/bank | In progress: directory, hire, profile, transfer, archive, login creation, encryption done; bulk import, org chart, documents and custom fields done; export next |
| 4 | Attendance and shifts: server-verified events, GPS/geofence with consent, IP rules, devices, rosters, corrections | Done and tested on the website: punch with geofence and selfie, night shifts, centre policy, month and roster views, manual corrections, shifts and rosters, holidays, correction requests. Mobile app still to do |
| 5 | Leave and approvals: policies per centre/category, accrual ledger, holiday calendars, approval workflow builder, notifications skeleton (BullMQ) | Leave types, ledger balances, requests, approvals inbox and holidays done and tested. Multi-level workflow builder and notifications next |
| 6 | Payroll engine and statutory rules engine, payslips, bank statements, F&F (needs finance reviewer) | Planned |
| 7 | Mobile apps (Expo): login with biometrics, attendance, leave, payslips, documents, push | Planned |
| 8 | Recruitment/ATS, onboarding, offboarding | Planned |
| 9 | Expenses and reimbursement, assets, documents vault | Planned |
| 10 | Analytics, reports, AI assistant (permission-scoped), performance, engagement, training, helpdesk | Planned |
| 11 | Kredily migration centre | Planned |
| 12 | Security audit, UAT, performance, production deployment | Planned |

## Before Phase 3 starts

Decisions needed: employee code format, mandatory employee fields, custom field types, document types and retention, whether departments are per-centre.
