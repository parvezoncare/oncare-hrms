# Testing

## Layers and commands

| Layer | Tool | Where | Command |
|---|---|---|---|
| Pure rules, validation, API client | Vitest | `packages/*/src/*.test.ts` | `pnpm turbo run test` |
| API unit + integration | Jest + Supertest against real Postgres | `apps/api/src/*.spec.ts`, `apps/api/test/*.e2e-spec.ts` | `pnpm --filter @peopleos/api test` |
| Browser E2E | Playwright (system Chrome) | `apps/web/e2e` | see below |
| Mobile | planned (React Native Testing Library, Maestro/Detox) | – | – |

Everything: `pnpm turbo run build typecheck test`.

## Prerequisites

`pnpm infra:up` (Postgres on 5433, Redis on 6380), `.env` from `.env.example`, migrations applied to both `peopleos` and `peopleos_test` (`pnpm --filter @peopleos/database exec prisma migrate deploy`, with `DATABASE_URL` pointed at the test DB for the second).

API tests refuse to run unless `TEST_DATABASE_URL` contains `peopleos_test`, and truncate that database. The Jest script passes `--experimental-vm-modules` because Prisma 7's query compiler uses dynamic import.

## E2E

Before the first run, apply migrations to the test database too. Build the API first (`pnpm --filter @peopleos/api build`), then in `apps/web`: `pnpm exec playwright test`. It wipes `peopleos_test`, seeds a Super Admin via the real seed script, starts the API on 4100 and Next on 3100, and runs files in order (state carries between files, so run the whole suite). Stale servers on 4100/3100 from an aborted run must be stopped first.

## Coverage today

- Auth: login, lockout, unknown-vs-wrong-password parity, cookie vs bearer, CSRF, refresh rotation and theft detection, revocation timing, temp-password flow, MFA (including replay, lockout, token audience confusion).
- Authorization: cross-centre and cross-entity isolation, 404-vs-403, permission gate, privilege escalation, last Super Admin, immediate effect of role changes.
- Data integrity: employment history constraints, role-assignment shape checks, referential integrity, audit append-only, no audit row for failed changes.
- Contract: Prisma enums equal shared enums; permission catalog and role definitions consistent.
- UI flows end to end: first sign-in, org setup, users and scoped access, audit, MFA enrolment, sessions, command palette, mobile layout, keyboard skip link.

## Gaps

No coverage reporting yet, no ESLint, no unit tests for web components, no visual regression, no load or security scanning, no mobile tests. Payroll, leave and attendance suites arrive with those modules.
