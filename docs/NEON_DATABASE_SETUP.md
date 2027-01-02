# VozAvira — Neon PostgreSQL setup (D0 plan)

Status: **plan only.** D0 created no Neon project/database and ran no
migration against any external database. Provisioning is phase D1 (approval
gated). This document records the exact intended configuration so D1 is a
checklist execution, not a design session.

## Connection model: two URLs, by design

Neon exposes a **pooled** endpoint (`-pooler` in the hostname, PgBouncer in
transaction mode) and a **direct** endpoint (no `-pooler`). VozAvira uses both:

| Variable | Endpoint | Used by | Why |
|---|---|---|---|
| `DATABASE_URL` | pooled (`-pooler`) | Prisma runtime queries in Vercel Functions | Serverless instances are short-lived and numerous; transaction-mode pooling multiplexes them (up to 10k client connections). Prisma's own pool per instance must stay tiny — the client-side pool no longer needs to be large because PgBouncer does the multiplexing. |
| `DATABASE_URL_UNPOOLED` | direct | Prisma migrations (`migrate deploy`) only, via schema `directUrl` | Migrations need session-level state (advisory locks). Transaction-mode pooling breaks that. The direct endpoint caps at `max_connections` per compute size (e.g. 112 at 0.25 CU) — fine for one-at-a-time operator-run migrations. |

Wiring (Prisma 6.x, this repo's version): `datasource db { url =
env("DATABASE_URL")  directUrl = env("DATABASE_URL_UNPOOLED") }` in
`apps/api/prisma/schema.prisma`. No new migration was created for this —
datasource configuration is not schema, and all committed migrations are
byte-unchanged. Local/CI set both variables to the same direct URL, so local
behaviour is identical to before.

Fail-closed guard: `apps/api/src/config/env.ts` rejects production startup
when `DATABASE_URL` contains a `-pooler.` host and `DATABASE_URL_UNPOOLED` is
unset or malformed (field-named errors only, never values). Covered by
`tests/unit/deployment.test.ts`.

Notes:

* No `@prisma/adapter-neon` driver adapter: Prisma 6 + pooled TCP via
  PgBouncer is the documented path for this major version; the websocket
  adapter is a Prisma 7-era alternative and would be a stack change.
* Keep `?sslmode=require` on both strings. Connection-limit query params
  (`connection_limit=1..2`, `pool_timeout`) are an operator tuning knob for
  D1 load observation, not a code requirement.
* Create the PrismaClient once per process (bootstrap `globalThis` cache) —
  never per request. Neon guidance is explicit: per-invocation clients
  exhaust connections almost immediately.

## Environments & branching

Recommended (D1 decision point): one Neon project per environment
(staging first), or one project with branches. Non-negotiables either way:

* Staging and any future production are **separate databases with separate
  credentials**; the backend Vercel project for an environment gets only that
  environment's pooled URL as `DATABASE_URL`.
* Preview deployments (if enabled) must NOT silently share the staging
  database with write access from unreviewed code. Prefer: previews point at
  a throwaway Neon branch/database, or previews are frontends-only against
  staging API with read-only expectations documented — decide in D2 before
  enabling preview auto-deploys. See `DEPLOYMENT_SECURITY.md`.
* Neon compute auto-suspends when idle (scale-to-zero); first query after
  idle pays a wake latency. `/ready` remains the honest readiness signal.

## Migration procedure (controlled, never in the build)

Migrations are **operator-run**, never part of a Vercel build or deploy hook:

1. Merge to the deploy branch; CI real-PostgreSQL job proves migrations apply
   to an empty database and match `schema.prisma` (existing drift check).
2. Operator runs, from a workstation with the **direct** URL in env:
   `DATABASE_URL_UNPOOLED=<direct> npm run db:migrate:deploy` (run via the
   api workspace: `npm run db:migrate:deploy --workspace=@vozavira/api`).
   `DATABASE_URL` may be unset for this command; `directUrl` takes precedence
   for CLI operations.
3. Verify: `prisma migrate status`, then deploy backend, then
   `GET /api/v1/ready` → 200, then smoke (`/health`, login page).
4. Rollback posture: the repo has no down-migrations by design. Before any
   migration that drops/renames data, take a Neon branch snapshot/point-in-time
   restore point and prefer expand-then-contract across releases. Application
   rollback = redeploy previous build (see `RELEASE_RUNBOOK.md`); schema
   rollback = Neon restore, because destructive migrations are not auto-reversed.

## What D1 must verify (cannot be verified in D0)

* Pooled URL works through Vercel Function → Prisma (cold + warm).
* `migrate deploy` via direct URL applies all committed migrations to a fresh
  Neon database.
* Connection counts under concurrent load stay sane (Neon dashboard).
* Region alignment: Neon compute in `ap-south-1` ↔ Vercel `bom1`.
