# VozAvira — D0 Deployment Compatibility Report

Phase: **D0 — Vercel Deployment Compatibility** (preparation only).
Baseline: `main` @ `6accaa595838a27905c7b02789f2421c81f52a7f` (PR #4 merge).
Verdict: **READY FOR INDEPENDENT REVIEW** — conditional on all 7 CI gates
green on the exact D0 PR head (recorded in the PR). No cloud resource was
created, no deployment triggered, no external database migrated, no
`main`-direct write, no force-push. D1 (Neon provisioning) is the recommended
next step after approval. Phase 2.3 was not started.

## 1. What changed (and what did not)

Added: `apps/api/index.ts` (serverless entry), `apps/api/src/bootstrap.ts`
(shared lifecycle), `apps/api/vercel.json`, `apps/web/vercel.json`, D0 tests
(13 API + 4 web), this doc set.

Changed minimally: `server.ts` refactored onto `bootstrap.ts` (same
behaviour); `Cache-Control: no-store` on all API responses; `DATABASE_URL`
URL-validated + `DATABASE_URL_UNPOOLED` recognized with a fail-closed
production guard; `directUrl` line in `schema.prisma` (datasource config,
**no new migration, all committed migrations byte-unchanged**);
`DATABASE_URL_UNPOOLED` added to CI env blocks that run migrations/generate;
`index.ts` added to the API typecheck program; `.env.example` documents the
direct URL.

Unchanged: every route, service, repository, schema model, migration, auth
flow, RBAC/tenancy rule, and all Phase 1/2.1/2.2/2.2.2 behaviour. Local dev
commands untouched.

## 2. Compatibility matrix (summary)

| Area | Verdict | Evidence / doc |
|---|---|---|
| Frontend Vite SPA → Vercel static | Compatible | `apps/web/vercel.json` (SPA rewrite, cache split, security headers); local prod build passes; `deploymentConfig.test.ts` |
| Backend Express → Vercel Function | Compatible by construction | Zero-config entry detection (official Vercel Express docs); `index.ts` exports factory app, no `listen`; bootstrap singleton tests |
| Monorepo / shared package | Compatible | Root `npm ci` + `build:shared` in both committed build commands; shared-import guard test from API workspace |
| Prisma → Neon (pooled + direct) | Compatible (Prisma 6 pattern) | `directUrl` + fail-closed pooled-without-direct guard + unit tests; `NEON_DATABASE_SETUP.md` |
| Migrations | Unchanged, controlled | No new migration; `migrate deploy` documented as operator-run via direct URL only; CI drift check untouched |
| Firebase Admin (serverless) | Compatible | Duplicate-safe init, env-field credentials, fail-closed verifier; `FIREBASE_STAGING_SETUP.md` |
| Firebase client (browser) | Compatible | Public config + fail-closed placeholder checks already existed; absolute API URL verified by test |
| CORS / preview origins | Compatible with documented limits | Exact allowlist enforced; preview sign-in blocked by default (safe) — options in `DEPLOYMENT_SECURITY.md` |
| Rate limiting | Known limitation accepted | In-memory per instance; Phase 2.4 owns distributed limiting; documented, unchanged |
| Cache headers | Fixed in D0 | `no-store` on all API responses + test; frontend immutable/no-cache split |
| Invitation fragment links | Preserved; origin choice accepted | Fragment never leaves browser; `window.location.origin` rationale in `DEPLOYMENT_SECURITY.md` |
| Health/ready | Compatible | Unchanged semantics; `/health` DB-free, `/ready` DB ping — ideal for function smoke checks |
| Secrets hygiene | Clean | Env inventory doc; no-secret `VITE_` test; placeholders only in `.env.example` |

## 3. Evidence

Local (sandbox; Prisma engines unavailable locally — pre-existing limitation,
CI is authoritative for `prisma generate`/real-PG):

* Shared tests 41/41; API unit+integration 133/133 (120 baseline + 13 D0);
  Web RTL 68/68 (64 baseline + 4 D0); web typecheck clean; web production
  build succeeds. API typecheck clean except the sandbox's missing Prisma
  engine binaries (all errors confined to `prismaRepository.ts` implicit-any
  cascade from failed local generate; CI generates properly).

CI (must be green on exact PR head before review — recorded at PR):
7 gates — typecheck, unit & integration, real-PostgreSQL (+migration drift
check), production builds, dependency audit, web RTL, Playwright e2e
(111 passed / 1 skipped expected). Real-PostgreSQL suite (70 tests) proves
migrations + Prisma repository behaviour unchanged against a real database.

## 4. Explicitly NOT verified in D0 (gated to D1/D2)

Live Vercel project creation/build/function behaviour (incl. `framework:
express` slug acceptance — fallback documented), Neon provisioning and
pooled-connection behaviour under concurrency, live Firebase/Google OAuth
and email delivery, preview-origin behaviour, CSP sufficiency against real
Firebase popup auth. Vercel mechanism choices follow current official
documentation (Express zero-config entry detection; Fluid-compute duration
defaults; Neon pooled/direct guidance for Prisma 6).

## 4a. D0.1 independent acceptance addendum

An independent audit of this implementation (PR #5 at `60ae400f`) found and
corrected nine defects — four HIGH (Express entry-detection import,
wrong-entry packaging risk via `dist/server.js`/`main`, devDependencies
omission risk in production installs, CSP `connect-src` blocking the
backend origin), four MEDIUM (SPA fallback swallowing missing assets,
helmet/edge header conflicts, unconditional `window.location.origin` for
invitation links → now `VITE_PUBLIC_APP_ORIGIN` pinning, CI count
reporting), and one LOW (whole-URL pooler substring matching → hostname-
scoped). Full findings, severities, root causes, and per-area evidence:
`docs/D0_1_ACCEPTANCE_AUDIT.md`. Superseded statements in §2/§3 above:
the API `tsc` step no longer runs in the Vercel build, `package.json` `main`
is `./index.ts`, install commands use `npm ci --include=dev`, the SPA
rewrite excludes static assets, and invitation origins are pinnable per
environment. Current counts (annotation-verified in CI): Shared 41,
API 136, Web RTL 75, PGlite 11, Real-PostgreSQL 70, Playwright 111 passed /
1 skipped. Verdict after corrections: **READY FOR INDEPENDENT REVIEW /
APPROVED for controlled merge** under the §14 conditions; live-environment
verification (D2/D3) and automation wiring (D6) remain explicitly pending,
including the staging access-control gate in `DEPLOYMENT_SECURITY.md`.

## 5. Preserved open items (unchanged by D0)

§44 observations (department search name-only; invitation GET-by-id may not
sweep-expire; no axe scan; revoke-endpoint rate-limit note; J15 tolerates
403|404; distributed rate limiting → Phase 2.4) and §45 limitations (live
Firebase/Neon/Vercel unverified; pen test + legal/privacy review pending; no
compliance certification; no email/SMS/WhatsApp delivery; doctor membership
≠ professional verification; hospital approval ≠ licensing) all stand.
D0 is staging-compatibility preparation, not clinical production readiness,
and no real patient/clinical data was introduced.
