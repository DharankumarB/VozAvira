# VozAvira — Environment variable inventory (D0)

Single source of truth: `apps/api/src/config/env.ts` (zod schema, field-named
errors only — values are never printed) and `.env.example` (placeholders
only). Rules: server secrets exist **only** in the backend project; nothing
server-side may use a `VITE_` prefix (enforced by a deployment test);
frontend `VITE_FIREBASE_*` values are public-by-design identifiers.

## Backend (`vozavira-backend` Vercel project / server env)

| Variable | Required in production | Default (dev) | Notes |
|---|---|---|---|
| `NODE_ENV` | yes — `production` | `development` | Drives fail-closed checks. |
| `DATABASE_URL` | yes | — | Pooled Neon URL (`-pooler` host, `sslmode=require`) on Vercel. Must be a valid URL (zod `.url()`). |
| `DATABASE_URL_UNPOOLED` | yes when `DATABASE_URL` is pooled | — | Direct Neon URL for migrations (`directUrl`). Production startup fails closed if pooled-without-direct. Local/CI: same value as `DATABASE_URL`. |
| `CORS_ALLOWED_ORIGINS` | yes | `http://localhost:5173` | Comma-separated **exact** origins. Production rejects `*` and non-https origins at startup. Add staging/production frontend origins; preview origins need explicit entries (see `DEPLOYMENT_SECURITY.md`). |
| `PORT` | no (ignored by Vercel routing; used by local `server.ts`) | `4000` | Keep set locally; harmless on Vercel. |
| `FIREBASE_PROJECT_ID` | yes (credential option B)¹ | — | Staging Firebase project id. |
| `FIREBASE_CLIENT_EMAIL` | yes (option B)¹ | — | Service-account client email. |
| `FIREBASE_PRIVATE_KEY` | yes (option B)¹ | — | Service-account private key, `\n`-escaped. Secret — backend project only. |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | no — local option A only | — | Path to JSON outside repo. Not usable on Vercel (no committed file). |
| `FIREBASE_AUTH_EMULATOR_HOST` | **must be absent** | — | Production startup rejects it (emulator skips signature verification). Local/CI only. |
| `RATE_LIMIT_WINDOW_MS` | no | `60000` | Global limiter window. |
| `RATE_LIMIT_MAX` | no | `300` | Global limiter cap/window. In-memory per instance on Vercel — see `DEPLOYMENT_SECURITY.md` §rate limiting. |
| `STAFF_INVITATION_TTL_HOURS` | no | `72` | Invitation lifetime (1–8760). Server-configured only. |
| `STAFF_INVITATION_RATE_LIMIT_MAX` | no | `60` | Per-window cap for invitation endpoints. Same in-memory caveat. |
| `LOG_LEVEL` | no | `info` | Read directly by bootstrap (not part of zod schema). |

¹ Option A (`FIREBASE_SERVICE_ACCOUNT_PATH`) and option B (fields) are
alternatives; when neither is configured the backend fails closed (503 from
auth verifier on protected routes; production refuses to start).

## Frontend (`vozavira-frontend` Vercel project)

| Variable | Required | Default (dev) | Notes |
|---|---|---|---|
| `VITE_API_BASE_URL` | yes when deployed | `/api/v1` (+ Vite dev proxy) | Absolute backend URL in deployed envs, e.g. `https://vozavira-backend.vercel.app/api/v1`. Trailing slash stripped by client. |
| `VITE_FIREBASE_API_KEY` | yes² | placeholder (fails closed) | Public web config. |
| `VITE_FIREBASE_AUTH_DOMAIN` | yes² | placeholder | `<project>.firebaseapp.com`. |
| `VITE_FIREBASE_PROJECT_ID` | yes² | placeholder | Must match backend's Firebase project. |
| `VITE_FIREBASE_STORAGE_BUCKET` | yes² | placeholder | Public identifier. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | yes² | placeholder | Public identifier. |
| `VITE_FIREBASE_APP_ID` | yes² | placeholder | Public identifier. |
| `VITE_FIREBASE_AUTH_EMULATOR_URL` | no — local/CI only | unset | Never set in deployed builds. |
| `VITE_API_PROXY_TARGET` | no — local dev only | `http://localhost:4000` | Read by `vite.config.ts` dev server only; irrelevant on Vercel. |
| `VITE_PUBLIC_APP_ORIGIN` | **yes for stable staging/production** | unset (current origin) | Trusted frontend origin pinned into generated invitation links (D0.1 §7). Origin only (scheme+host[+port]); malformed values are ignored. Set per environment; never hard-code a production URL in source. |

² `isFirebaseConfigured` requires API key, auth domain, project id, app id to
be non-empty and non-placeholder; otherwise the UI shows a configuration
notice instead of a sign-in form (fail-closed, pre-existing behaviour).

## Rotation & handling

* Rotate DB and Firebase credentials in the provider UI first, then update
  the Vercel project's env vars (redeploy triggers with new build/runtime
  env), then revoke the old credential. Never paste secrets into git, issues,
  or chat. `.env.example` contains placeholders only — a deployment test
  guards the `VITE_` allowlist; keep it that way.
* Distinct values per environment (staging ≠ production). Preview deployments
  inherit project env unless scoped otherwise in Vercel — scope secrets to
  Production/Preview deliberately in D2 (see `DEPLOYMENT_SECURITY.md`).
