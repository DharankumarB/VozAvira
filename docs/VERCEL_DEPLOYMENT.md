# VozAvira — Vercel Deployment (D0 compatibility)

Status: **repository prepared; nothing deployed.** D0 changed no runtime
behaviour. Actual project creation, Neon provisioning, and first deploys are
gated phases (D1/D2 in `ROADMAP.md`) requiring explicit approval — D0 created
no cloud resources and triggered no deployments.

## Target topology

Two independent Vercel projects from this one monorepo, per environment:

| Project (suggested name) | Root Directory | Serves |
|---|---|---|
| `vozavira-frontend` | `apps/web` | Vite SPA (static) |
| `vozavira-backend` | `apps/api` | Express API as one Vercel Function |

The frontend calls the backend at the **absolute** `VITE_API_BASE_URL`
(e.g. `https://vozavira-backend.vercel.app/api/v1`). There is no rewrite or
proxy hop between projects; CORS on the backend is the control point (see
`DEPLOYMENT_SECURITY.md`). The local Vite dev proxy (`/api` →
`VITE_API_PROXY_TARGET`, default `http://localhost:4000`) is development-only
and does not exist in production builds.

## Backend: how Express runs on Vercel

Vercel's Node.js runtime zero-config-detects an Express entry file
(`app|index|server.{js,cjs,mjs,ts,cts,mts}` under the project root or `src/`)
and routes **every** request to it as a single Vercel Function. This repo
already had a serverful entry (`apps/api/src/server.ts`, used locally and by
CI e2e, the only `app.listen` site). D0 adds `apps/api/index.ts`, which
imports the shared bootstrap and `export default app` — no listen, no socket,
no timers.

Shared lifecycle (`apps/api/src/bootstrap.ts`):

* `loadConfig()` validates env once at cold start (fail-closed in production).
* Exactly one `PrismaClient`, cached on `globalThis` so warm invocations and
  duplicate module graphs reuse it — never constructed per request.
* Exactly one Firebase Admin app/verifier via the existing duplicate-safe
  `createFirebaseAuthVerifier` (`getApps().length === 0` guard).
* `createApp()` (unchanged) wires middleware, rate limiters, and routers.
  Authoritative state stays in PostgreSQL; module scope holds only clients.

`server.ts` was refactored to call the same `createServerApp()` and then
`listen` — local behaviour (startup logs, fail-closed exits, graceful SIGTERM
shutdown) is preserved and still covered by CI e2e.

### `apps/api/vercel.json` (committed)

* `framework: "express"`, function `index.ts` on `nodejs22.x`.
* `installCommand`: `cd ../.. && npm ci --include=dev` (workspace root — the
  monorepo install must happen at the root so `@vozavira/shared` resolves;
  `--include=dev` is load-bearing: `prisma`/`typescript`/`vite` are
  devDependencies, and a production-mode install must still provide them —
  D0.1 audit finding).
* `buildCommand`: builds `@vozavira/shared`, then runs `prisma generate`
  (with placeholder DATABASE_URL fallbacks so generate never needs a
  reachable DB). It deliberately does **not** run the API `tsc` build:
  `@vercel/node` transpiles the TypeScript entry graph itself, and emitting
  `dist/server.js` (a listen-based entry) could shadow `index.ts` during
  entry detection. Type safety is gated by CI's typecheck job instead.
  `package.json` `main` is `./index.ts` for the same reason.
* `regions: ["bom1"]` (Mumbai; co-locate the Neon compute in the same AWS
  region family — `ap-south-1` — when provisioning in D1).
* Security headers on all responses (defence in depth; the app also sets
  helmet headers itself). No rewrites: zero-config routing sends everything
  to the one function. No `maxDuration` override: Fluid compute defaults
  (300s) far exceed any current request; every endpoint is a short
  request/response — no streaming, SSE, or background jobs exist.
* The `framework: "express"` slug is confirmed valid (official vercel.json
  reference lists it). Entry detection selects the first of
  `app|index|server.{js,cjs,mjs,ts,cts,mts}` (root or `src/`) that imports
  `express` — `index.ts` therefore carries an express type import (erased
  at runtime) in addition to the explicit `functions` pin. Still unverified
  until the first real deploy (D3): function bundling of the workspace
  symlink and cold-start behaviour.

## Frontend: static SPA

`apps/web/vercel.json` (committed): `framework: "vite"`, `outputDirectory:
dist`, install/build commands mirroring the backend (root install,
`build:shared`, then `apps/web` build = `tsc --noEmit && vite build`).

* **SPA fallback:** rewrite `/(.*) → /index.html` so client-side routes
  (`/login`, `/hospital/...`, `/register/invitation/:token`-style paths)
  resolve on refresh/deep-link. Static assets under `/assets/` are served
  directly (Vite emits content-hashed filenames).
* **Cache split:** `/assets/(.*)` → `public, max-age=31536000, immutable`;
  everything else (HTML shell) → `no-cache`. Authenticated API data is never
  served by this project at all; the API itself sends `Cache-Control:
  no-store` on every response (D0 §29, enforced in `app.ts` + tests).

## Settings tables (enter exactly; do not override committed config)

### Backend project (`vozavira-backend`)

| Setting | Value |
|---|---|
| Root Directory | `apps/api` |
| Framework Preset | Express (from `vercel.json`) |
| Install Command | *(from `vercel.json`)* `cd ../.. && npm ci` |
| Build Command | *(from `vercel.json`)* |
| Output Directory | *(leave default — API has no static output)* |
| Node.js Version | 22.x |
| Region | `bom1` (Mumbai) |
| Environment variables | See `ENVIRONMENT_VARIABLES.md` (backend table). `NODE_ENV=production`, pooled `DATABASE_URL`, direct `DATABASE_URL_UNPOOLED`, Firebase Admin fields or service-account JSON, `CORS_ALLOWED_ORIGINS` = frontend production origin(s). |

### Frontend project (`vozavira-frontend`)

| Setting | Value |
|---|---|
| Root Directory | `apps/web` |
| Framework Preset | Vite (from `vercel.json`) |
| Install Command | *(from `vercel.json`)* `cd ../.. && npm ci` |
| Build Command | *(from `vercel.json`)* |
| Output Directory | `dist` (from `vercel.json`) |
| Node.js Version | 22.x |
| Environment variables | `VITE_FIREBASE_*` (public staging config), `VITE_API_BASE_URL=https://<backend-origin>/api/v1`. Never any server secret (guarded by test). |

Both projects: attach to the same Git repo/branch rules; enable Vercel's
automatic deployment **only** when the gated phases approve it (D0/D0.1
verified no GitHub→Vercel integration exists today: no PR check, no
deployments, no environments on this repo). Preview deployments get their own
origins — see the preview/CORS/Firebase-domain analysis in
`DEPLOYMENT_SECURITY.md` before enabling them for environments that must
actually sign in.

## Release pipeline & staging gate (D0.1)

Vercel does **not** wait for GitHub Actions. Recommended posture (full
procedure in `RELEASE_RUNBOOK.md`): leave Git auto-deploy **off**; after (1)
merge with all 7 CI gates green on the exact SHA, (2) controlled migration
via the direct DB URL, promote/deploy that exact commit on the backend,
verify `/health` + `/ready`, then deploy the frontend and smoke-test.
Post-merge CI on `main` is verification, not a trigger — if it fails after a
manual promotion, roll back per the runbook. Deploy hooks/automation are a
later phase (D6); nothing is wired today.

**Staging access gate:** do not expose a public staging deployment until the
D2 access-control decision is recorded (see `DEPLOYMENT_SECURITY.md`):
frontend Standard Protection (all plans, Vercel Authentication) plus an
explicit backend-exposure decision. No paid service is assumed.

## What did NOT change

All Phase 1/2.x behaviour, routes, auth, RBAC/tenancy, Schemas, and
migrations are untouched. `server.ts` semantics preserved. Local dev
(`npm run dev:api` / `dev:web`) unchanged. The only runtime-adjacent changes
are additive: `Cache-Control: no-store`, `DATABASE_URL_UNPOOLED` validation,
and the `directUrl` datasource line (inert for runtime queries).
