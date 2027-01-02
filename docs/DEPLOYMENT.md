# Deployment (production checklist)

Phase 1 is a static web build + a Node API + PostgreSQL + Firebase Auth.
This checklist assumes a single-region deployment behind HTTPS.

## 1. Firebase project

- [ ] Create/select a dedicated production Firebase project.
- [ ] Enable **Authentication → Email/Password** and **Google** sign-in.
- [ ] Add every production domain to **Authorized domains**.
- [ ] Restrict the Web API key (HTTP referrers) in Google Cloud console.
- [ ] Create a service account for the API with the minimum Firebase Auth
      roles; store the JSON/values only in the server's secret manager —
      never in the repo or the web build.
- [ ] Consider App Check, breach-password protection, and MFA enforcement
      for admin accounts (application-level MFA is a later phase).
- [ ] **Do not** set `FIREBASE_AUTH_EMULATOR_HOST` or
      `VITE_FIREBASE_AUTH_EMULATOR_URL` anywhere in production.

## 2. Environment (API server only)

| Variable | Production requirement |
| -------- | ---------------------- |
| `NODE_ENV` | `production` (forces DATABASE_URL + HTTPS CORS allowlist at startup) |
| `DATABASE_URL` | Managed PostgreSQL 16 URL with TLS (`sslmode=require`) |
| `CORS_ALLOWED_ORIGINS` | Explicit comma-separated `https://` origins of the web app; wildcard is rejected |
| `FIREBASE_SERVICE_ACCOUNT_PATH` *or* `FIREBASE_PROJECT_ID` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY` | Admin credentials from the secret manager |
| `RATE_LIMIT_*` | Tune to expected traffic; move to a shared store when scaling beyond one instance |

Web build variables (`VITE_FIREBASE_*`, `VITE_API_BASE_URL`) are public by
design — embed the Firebase **web** config only.

## 3. Build and migrate

```bash
npm ci
npm run build:shared
npm run db:generate --workspace=@vozavira/api
npm run db:migrate:deploy --workspace=@vozavira/api   # applies pending migrations; safe to re-run
npm run build:api
npm run build:web   # with production VITE_* values in the environment
```

Serve `apps/web/dist` statically with SPA fallback to `index.html`.
Start the API with `node apps/api/dist/server.js` behind a TLS-terminating
reverse proxy. Health probes: `GET /api/v1/health` (liveness),
`GET /api/v1/ready` (readiness incl. DB), `GET /api/v1/openapi.json`.

## 4. First-run operations

1. Deploy migrations, then start the API.
2. Register the first platform admin in Firebase (email/password), sign in
   once so the server user is synced, then run
   `npm run bootstrap:admin` with server credentials available.
3. Create the first hospital(s) and hospital-admin memberships via the
   audited provisioning flow (see docs/RBAC.md). There is intentionally no
   public hospital-creation endpoint in Phase 1.
4. Smoke-test: login, email verification, patient workspace, hospital-admin
   surfaces, `GET /admin/system-health` (must report live Firebase, not
   emulator/unconfigured).

Never run `npm run db:seed` in production — the script refuses when
`NODE_ENV=production` and requires explicit `ALLOW_SEED=true` elsewhere.

## 5. Rollback & migrations

- Migrations are forward-only in Phase 1: prefer a corrective migration over
  editing applied ones. Keep DB backups before `migrate deploy`.
- Code rollback: redeploy the previous build artifacts (`dist` snapshots);
  the schema changes in Phase 1 are additive, so older code tolerates newer
  schema. Re-run the full CI check suite on the rollback candidate first.

## 6. D0 — Vercel deployment compatibility (added)

The repo is prepared for two Vercel projects (`vozavira-frontend` →
`apps/web`, `vozavira-backend` → `apps/api`) on Neon + Firebase without any
runtime behaviour change. Start with `docs/VERCEL_DEPLOYMENT.md` (settings
tables), then `docs/NEON_DATABASE_SETUP.md`, `docs/FIREBASE_STAGING_SETUP.md`,
`docs/ENVIRONMENT_VARIABLES.md`, `docs/DEPLOYMENT_SECURITY.md`, and
`docs/RELEASE_RUNBOOK.md`. Summary + acceptance evidence:
`docs/D0_DEPLOYMENT_COMPATIBILITY_REPORT.md`. Nothing has been deployed;
live provisioning/verification are gated phases D1/D2.

## 7. Pre-launch gates (not yet satisfied by Phase 1 alone)

- [ ] All seven CI jobs green on the release commit, including `e2e`.
- [ ] Independent security review / penetration test (see docs/SECURITY.md).
- [ ] Final Privacy/Terms legal review (pages ship marked provisional).
- [ ] Uptime/error monitoring wired to `x-correlation-id` logs; alert on
      `/ready` failures and spike in `INTERNAL_ERROR`.
- [ ] Backup/restore drill for PostgreSQL performed.
