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
  endpoints + `https://*.vercel.app` for the cross-origin backend (without
  it, production API calls are CSP-blocked — D0.1 audit finding). **D2
  action**: once the backend has a custom domain, tighten `connect-src` to
  that exact origin; never `*`. `img-src` allows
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

## Staging access-control plan (D0.1 §9) — deployment gate

Process-local rate limiting does not enforce global limits across serverless
instances (see above), so staging must not rely on it as an exposure control.
**Gate: no public staging deployment until these D2 steps are recorded as
done:** (1) the plan's Deployment Protection capabilities are verified in the
actual Vercel dashboard; (2) frontend protection enabled; (3) backend
exposure decision recorded; (4) staging data isolation confirmed (separate
Neon DB + Firebase project, synthetic data only).

What current official Vercel documentation supports (verify in-dashboard at
D2; plans change):

* **Standard Protection is available on all plans** with the Vercel
  Authentication method (team members only). Password Protection is a paid
  Pro add-on per project and is **not** assumed; Trusted IPs is Enterprise.
* **Frontend staging project:** enable Standard Protection — browser visits
  then require Vercel sign-in. This gates the app shell and casual access.
* **Backend staging project:** do **not** put Vercel Authentication in front
  of the browser-called API: cross-origin fetches cannot present the
  protection cookie for another domain, and the automation bypass secret
  would have to ship in the client bundle (i.e. become public). Accepted
  staging posture instead: backend URL is reachable, but every data route
  requires a valid Firebase ID token for the *staging* project (401/403
  otherwise), staging holds synthetic data only, and `/health`/`/ready`
  expose only sanitized status. Protecting only the frontend would be
  insufficient theatre without this backend analysis — hence the explicit
  recorded decision. Revisit before any production data: custom domain +
  edge access control (e.g. IP allowlist/WAF per plan) is a production-phase
  decision, not assumed here.
* No paid Redis/Upstash or Phase 2.4 work is introduced by this plan.

## Invitation links (D0 §11, revised by D0.1 §7)

Staff invitations carry a fragment token (`#token=…`) — the token never
reaches a server in the URL path/query and is not logged. The shareable
absolute link is composed client-side by `buildInvitationLink`
(`apps/web/src/lib/invitationLink.ts`):

* **Trusted-origin pinning (required for stable environments):** when
  `VITE_PUBLIC_APP_ORIGIN` is set for the deployment, links always use that
  origin (path/query suffixes stripped, non-http(s) values ignored). Set it
  per environment (staging/production frontends) — it is build-time config,
  not a hard-coded URL in source beyond the env value itself.
* **Fallback:** when unset (local dev, CI, previews), the current browser
  origin is used. The origin can never be supplied by an API request
  parameter or influenced by backend Host/forwarded headers, because the
  backend only returns a relative `invitationPath` and the browser composes
  the absolute link from build-time config + `location`.
* **Preview boundary:** a link generated on a preview deployment resolves
  invitees against that preview frontend origin; with pinning, even
  previews generate stable-environment links. Preview *builds* ship only
  public config (`VITE_FIREBASE_*`, API URL) — they never receive Admin
  credentials or database secrets, which exist solely in the backend
  project's env. Enforceable environment boundaries are therefore:
  per-environment Firebase project + Neon database + backend env vars, and
  the pinned origin per frontend build (see `ENVIRONMENT_VARIABLES.md`).
* Token handling (unchanged, test-verified): fragment-only transport,
  stripped from the visible URL after capture, never written to
  localStorage/sessionStorage, raw tokens never logged; verified-email and
  single-use enforcement remain server-side.

Coding note: the original D0 accepted `window.location.origin`
unconditionally; D0.1 hardened this to the pinned-origin design above.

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
