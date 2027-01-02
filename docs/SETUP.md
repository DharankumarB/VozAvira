# Local setup

## Prerequisites

- Node.js 22+ and npm 10+
- PostgreSQL 16 (local install or Docker — no compose file is shipped; a
  one-shot `docker run` is shown below)
- A Firebase project **or** the Firebase Auth emulator (either works; the
  emulator needs no account and no Java unless you also run Firestore)

## 1. Install and build shared types

```bash
npm ci
npm run build:shared
```

## 2. Configure environment

`.env.example` (repo root) documents every variable with placeholders. Copy it
per app — values must **never** be committed with real secrets:

```bash
cp .env.example apps/api/.env
cp .env.example apps/web/.env.local
```

API (`apps/api/.env`, loaded via dotenv by the server):

| Variable                                | Purpose                                                                 |
| --------------------------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`                          | PostgreSQL connection string (required in production)                   |
| `NODE_ENV`                              | `development` \| `test` \| `production`                                 |
| `PORT`                                  | API port (default 4000)                                                 |
| `CORS_ALLOWED_ORIGINS`                  | Comma-separated allowlist (default `http://localhost:5173`; production requires explicit `https://` origins, no wildcard) |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | API rate-limit budget (default 60000 ms / 300)                        |
| `FIREBASE_SERVICE_ACCOUNT_PATH`         | Path to a service-account JSON (server-only) **or** use the next three |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Admin credentials (server-only; keep the key quoted, `\n`-escaped) |
| `FIREBASE_AUTH_EMULATOR_HOST`           | e.g. `127.0.0.1:9099` — emulator mode only, never in production         |

Web (`apps/web/.env.local`, Vite `VITE_*` public config — safe to embed by
design, but still never put Admin credentials here):

| Variable                            | Purpose                                            |
| ----------------------------------- | -------------------------------------------------- |
| `VITE_FIREBASE_API_KEY` … `VITE_FIREBASE_APP_ID` | Public Firebase web config from your Firebase app |
| `VITE_FIREBASE_AUTH_EMULATOR_URL`   | e.g. `http://127.0.0.1:9099` — emulator mode only  |
| `VITE_API_BASE_URL`                 | API base (default `/api/v1`, proxied in dev)       |

The web app **fails closed** with a clear “sign-in is not configured” state if
the `VITE_FIREBASE_*` values are missing — it never falls back to a fake
session.

## 3. Database

With Docker:

```bash
docker run --name vozavira-pg -e POSTGRES_USER=vozavira \
  -e POSTGRES_PASSWORD=vozavira -e POSTGRES_DB=vozavira \
  -p 5432:5432 -d postgres:16-alpine
```

Then apply the checked-in migration and generate the Prisma Client:

```bash
export DATABASE_URL=postgresql://vozavira:vozavira@localhost:5432/vozavira
npm run db:generate
npm run db:migrate:deploy
```

## 4. Firebase: real project or emulator

**Real project:** in the Firebase console enable **Authentication → Sign-in
method → Email/Password** and **Google**, create a Web app, copy its config
into `apps/web/.env.local`, add your dev/production domains to
**Authentication → Settings → Authorized domains**, and create a service
account (Project settings → Service accounts) for the API env vars. Grant it
only what it needs (Firebase Auth Admin / token verification roles).

**Emulator (no account needed):**

```bash
npx firebase-tools emulators:start --only auth   # uses ./firebase.json (127.0.0.1:9099)
```

Set `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099` in `apps/api/.env` and
`VITE_FIREBASE_AUTH_EMULATOR_URL=http://127.0.0.1:9099` plus any placeholder
`VITE_FIREBASE_*` values in `apps/web/.env.local`. The API then verifies
emulator-issued tokens without Admin credentials. The emulator, web and API
must all use the same project ID (the Admin SDK validates `aud`/`iss` even
for emulator tokens) — e.g. start the emulator with
`--project vozavira-e2e`, set `VITE_FIREBASE_PROJECT_ID=vozavira-e2e`, and set
`FIREBASE_PROJECT_ID=vozavira-e2e` (a public project identifier, not a
credential) in the API env. **Never** set either emulator variable in a
production deployment; the API refuses to start in production if
`FIREBASE_AUTH_EMULATOR_HOST` is set.

## 5. Seed, bootstrap, provision

```bash
ALLOW_SEED=true npm run db:seed   # synthetic hospitals/users for dev; refuses NODE_ENV=production
```

The seed is developer scaffolding only — it never creates verified clinical
data and cannot run in production.

First platform administrator (operator action; sign the user up in Firebase
first so a server user exists after first sync, or let the script guide you):

```bash
npm run bootstrap:admin   # see docs/RBAC.md for the runbook
```

Day-to-day staff provisioning uses the audited API endpoint
(`POST /api/v1/hospitals/:hospitalId/memberships`, hospital/platform admins)
or the operator CLI `npm run provision:staff --workspace=@vozavira/api`.
Public registration can only ever create patients — there is no role picker
anywhere in the product.

## 6. Run

```bash
npm run dev:api   # http://localhost:4000/api/v1/health
npm run dev:web   # http://localhost:5173 (proxies /api to :4000)
```

Verify with `curl http://localhost:4000/api/v1/health` and by registering a
patient account at <http://localhost:5173/register>, verifying the email
(emulator UI/localhost mail), and landing in the patient workspace.
