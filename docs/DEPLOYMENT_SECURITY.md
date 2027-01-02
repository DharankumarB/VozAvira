# VozAvira — Deployment security review (D0)

Scope: what changes (and deliberately does not) when the existing Phase 1/2.x
system moves from a single local server to two Vercel projects + Neon +
Firebase. Application security baseline remains `docs/SECURITY.md`; this
document covers the deployment-specific deltas and their evidence.

## Transport & headers

* TLS everywhere: Vercel terminates HTTPS on both projects; the frontend
  `VITE_API_BASE_URL` must be `https://…` in deployed envs; production config
  rejects non-https CORS origins and emulator hosts at startup.
* Backend (`helmet()` in `app.ts`, unchanged) + committed `vercel.json`
  headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `X-Frame-Options: DENY`, HSTS `max-age=63072000; includeSubDomains; preload`)
  — HSTS only takes effect over HTTPS, which Vercel provides.
* Frontend (`apps/web/vercel.json`): strict CSP — `default-src 'self'`,
  `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'`; `connect-src` allows self + Firebase/Google auth
  endpoints + API origin is same-purpose cross-origin fetch (backend origin
  must be added to `connect-src` if it differs from a wildcard-friendly
  pattern — **D2 action**: set `connect-src` to include the exact backend
  origin(s) for each environment, or keep `https://*.vercel.app` only while
  staging uses vercel.app subdomains; never `*`). `img-src` allows
  `lh3.googleusercontent.com` (Google avatars). `style-src 'unsafe-inline'`
  is required by the current CSS-in-JS-free Tailwind inline styles… verify at
  D2 smoke; tighten if the built app allows.
* `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
  on the frontend.

## Cache policy (D0 §29)

* API: `Cache-Control: no-store` on **every** response (set in `app.ts`
  before routes, so errors and 404s are covered). Authenticated clinical
  data can never sit in a CDN, shared proxy, or browser bfcache. Covered by
  `deployment.test.ts` (health + 401 assertions). Vercel does not cache
  Function responses with `no-store`.
* Frontend: hashed `/assets/*` immutable for a year; HTML shell `no-cache`
  (revalidate every load, so new deploys take effect immediately and the
  shell never pins a stale bundle).

## CORS & the two-origin model

Backend CORS is an exact-match allowlist (`CORS_ALLOWED_ORIGINS`), credentials
off, `Authorization` bearer header allowed, disallowed origins get
`callback(null, false)` (no CORS headers — browser blocks). No wildcard is
possible in production (startup rejects it). Consequences for previews:

* Every *stable* frontend origin that must call the API (production domain,
  staging domain) needs an explicit `CORS_ALLOWED_ORIGINS` entry on the
  backend **and** an entry in Firebase authorized domains.
* Vercel preview URLs are per-deployment unique hostnames. They will fail
  CORS **and** Firebase auth-domain checks unless allowlisted. This is safe
  by default (previews can't sign in or call the API) but limits preview
  utility. Options ranked in `FIREBASE_STAGING_SETUP.md`; wildcard CORS is
  explicitly rejected as an option.

## Rate limiting on serverless (known limitation, Phase 2.4)

Both limiters (`express-rate-limit`) are **in-memory per process**. On
Vercel, each warm function instance has its own counter; cold starts reset
counters; concurrent instances don't share them. Effective limits are
therefore *approximate and weaker* than on a single server (an attacker
spread across instances gets roughly instances× the allowance), while
legitimate users behind NAT see roughly single-instance behaviour. This is
the pre-existing architecture (documented since Phase 1) — D0 does not
change it, and introducing Redis/Upstash is a paid-service decision requiring
approval (deferred to Phase 2.4 planning). Mitigations that DO hold on
Vercel: Vercel's platform edge protections, per-function concurrency, and the
fact that auth verification itself (Firebase) has provider-side limits.
**Residual risk accepted for staging; must be revisited before any
production clinical use.**

## Invitation links (D0 §11 review)

Staff invitations carry a fragment token (`#token=…`) — the token never
reaches a server in the URL path/query and is not logged. The shareable
absolute link shown to the hospital admin is built in the browser as
`${window.location.origin}/register/invitation#token=…`
(`HospitalInvitationsPage.tsx`).

Assessment: **accepted as-is, deliberately.** The origin used is the
deployment the admin is already authenticated on — for preview deployments
that is precisely correct (a hard-coded production origin would generate
production links from staging, a worse failure). The hostile-origin scenario
requires the victim to be signed in on an attacker-controlled origin serving
a pixel-perfect clone — at which point the session itself is already phished;
the link origin is not the weak point. Residual hardening (future phase, not
D0): pin a `VITE_PUBLIC_APP_ORIGIN` per environment and warn when
`location.origin` differs. No code change in D0; finding recorded here and in
the D0 report.

## Secrets & environment isolation

* Backend secrets (DATABASE_URL strings, Firebase Admin private key) live
  only in the backend Vercel project's env vars. Frontend gets public
  `VITE_FIREBASE_*` + API URL only. A test fails if `.env.example` ever
  documents a non-public `VITE_` name.
* Separate Neon database + Firebase project per environment (staging first).
  Vercel env scoping (Production vs Preview vs Development) must be set
  deliberately in D2 — by default a var added to a project applies to all
  preview deployments too, which would point unreviewed preview code at the
  staging database. Recommended D2 posture: secrets scoped to Production
  (+ a dedicated staging scope via a separate staging backend project, which
  is the cleaner mapping: one Vercel backend project per environment).
* Build-time: the backend `buildCommand` uses placeholder DB URLs only when
  the real env vars are absent at build; `prisma generate` never connects.
  Real URLs in build env are still secrets — keep build logs private.

## SSRF / open-proxy check

No user-controlled absolute backend URL exists: `VITE_API_BASE_URL` is
build-time configuration; the relative `/api/v1` fallback plus Vite dev proxy
is local-only. No request reflects user-supplied hosts into fetches, redirects
are not issued by the API, and the SPA rewrite is a fixed internal mapping.

## What remains unverified until D1/D2 (honest list)

Live TLS/HSTS behaviour, CSP not breaking Firebase popup auth in production
origins, actual CORS preflight behaviour cross-project, Neon pool behaviour
under Vercel concurrency, and Firebase authorized-domain enforcement on
preview hosts. Each has a named smoke step in `RELEASE_RUNBOOK.md`.
