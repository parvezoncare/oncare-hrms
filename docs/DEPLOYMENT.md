# Deployment

**Status: development infrastructure only. No staging or production environment exists, and nothing has been deployed.**

## Local development

```
pnpm install
cp .env.example .env        # generate real values for JWT_SECRET and FIELD_ENCRYPTION_KEY (commands in the file)
pnpm infra:up               # Postgres :5433, Redis :6380 (own containers; does not touch other projects)
pnpm --filter @peopleos/database exec prisma migrate deploy
pnpm db:seed                # first Super Admin from SEED_ADMIN_* (change password at first sign-in)
pnpm dev                    # API :4000, web :3000
```

Requires Node ≥ 24.7 and pnpm 10.

## Environments (to build)

| Env | Purpose | Notes |
|---|---|---|
| development | local | docker-compose.dev.yml |
| staging | UAT, migration rehearsal with anonymized or approved data | same images as production |
| production | live | managed Postgres with PITR, private S3-compatible bucket, secrets from a secret manager |

## To do before the first deployment

- Production Dockerfiles for API and web (multi-stage, non-root, health checks on `/api/health` and `/api/health/ready`).
- CI: install, build, typecheck, tests (with a Postgres service), Playwright E2E, dependency audit; CD with manual approval for production.
- Migrations run as a separate step (`prisma migrate deploy`) before new API pods start; backward-compatible migrations only.
- Backups and tested restores; retention per `SECURITY.md`.
- Sentry DSN and structured log shipping; uptime and alerting.
- Rollback: redeploy the previous image; database rolled forward with compensating migrations, never edited by hand.
- Set `TRUST_PROXY=true` behind a load balancer, `WEB_ORIGIN` to the real origin, `NODE_ENV=production` (enables Secure cookies).
- Production database role must not have TRUNCATE on `AuditLog`.
