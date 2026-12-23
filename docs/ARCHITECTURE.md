# Architecture

Modular monolith in a pnpm + Turborepo monorepo. No microservices until a measured need exists.

```
apps/
  api/        NestJS REST API (modules: auth, access, audit, org, users/roles, health)
  web/        Next.js 16 App Router, Tailwind v4, TanStack Query, React Hook Form + zod
  mobile/     Expo app (placeholder, Phase 7)
packages/
  database/       Mongoose schemas and indexes, typed repositories, connection and bootstrap helpers
  shared-types/   enums, permission catalog, built-in roles, DTO types
  validation/     zod schemas shared by API (authoritative) and clients (form UX)
  business-rules/ pure functions: authorization scope evaluation (payroll/leave/attendance later)
  api-client/     typed fetch client, refresh-on-401, web (cookies) and mobile (bearer) modes
  ui-tokens/      design tokens + Tailwind theme CSS
  config/         tsconfig presets
infrastructure/docker/   dev MongoDB (replica set) + Redis
```

Internal packages are compiled with tsup to CJS + ESM + d.ts; Turborepo builds dependencies first.

## Request flow

1. Browser calls `/api/v1/*` on the web origin. Next rewrites to the API, so cookies are first-party and the browser never needs CORS.
2. `AuthGuard` (global) reads the access token (cookie or `Authorization: Bearer`), verifies the JWT, then reloads session, user and grants from the database. Revocation, disabling and role changes therefore apply on the next request.
3. `@RequirePermission` is the coarse gate (does the caller hold the permission in any scope?).
4. Services call `AccessService`, which wraps `@peopleos/business-rules` to check the scope against the concrete resource (centre, legal entity, owner, manager chain). List endpoints convert the scope into a database filter, so out-of-scope rows are never loaded.
5. Mutations run in a MongoDB transaction together with their audit entry.
6. `AllExceptionsFilter` returns `{ error: { code, message, details?, requestId } }`.

## Key decisions

| Decision | Reason |
|---|---|
| Scope model: ORGANIZATION / LEGAL_ENTITY / CENTRE / TEAM / SELF on each role assignment | Matches multi-centre operation; the same role can be held at different centres |
| Pure RBAC rules in `business-rules` | Exhaustively unit-testable, reusable on any client for UI hints |
| Employment is a history table (one current row per employee, enforced by a partial unique index) | Transfers and promotions preserve history; payroll needs point-in-time centre and legal entity |
| zod schemas shared across API and clients | One validation definition; the API still validates everything |
| Argon2id via Node's built-in crypto (Node ≥ 24.7) | No native add-on to build or ship |
| MongoDB (Mongoose 8) behind small typed repositories (`packages/database/src/repo.ts`); a single-node replica set in development | Chosen by the product owner to match the other Oncare systems. Multi-document writes need transactions, which need a replica set. Prisma 7 has no MongoDB support |
| Redis + BullMQ reserved for background jobs (notifications, payroll runs, imports) | Provisioned, not yet used |

## Planned structure for later modules

Each domain becomes a NestJS module with its own Mongoose schema, services, controllers, permissions in the shared catalog, and tests. Payroll, leave and attendance calculations live in `packages/business-rules` as pure, effective-dated functions so they can be tested exhaustively without a database.
