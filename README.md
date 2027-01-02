# VozAvira

**Care, without the wait.**

VozAvira is a multi-tenant healthcare platform by **VozLook Studios**. Phase 1
delivers the secure foundation everything else stands on: public landing page,
Firebase-backed authentication (email/password + Google, email verification),
and five role-based workspaces (Patient, Doctor, Receptionist, Hospital Admin,
Platform Admin) with strict multi-hospital tenant isolation and a
server-authoritative RBAC model.

> Phase 1 deliberately contains **no** appointment scheduling, live queue, QR
> check-in, AI, EHR, payments, messaging, prescriptions, pharmacy, or insurance
> features. Those modules appear in the UI only as clearly labelled
> “coming in a future phase” placeholders — no fake data is presented anywhere.

## Quick start

Prerequisites: **Node 22+**, **npm 10+**, **PostgreSQL 16** (or Docker), and
either a Firebase project **or** the local Firebase Auth emulator.

```bash
npm ci
npm run build:shared

# 1. Environment (placeholders only — never commit real secrets)
cp .env.example apps/api/.env        # edit DATABASE_URL etc.
cp .env.example apps/web/.env.local  # edit VITE_FIREBASE_* etc.

# 2. Database (example with Docker; any PostgreSQL 16 works)
docker run --name vozavira-pg -e POSTGRES_USER=vozavira \
  -e POSTGRES_PASSWORD=vozavira -e POSTGRES_DB=vozavira -p 5432:5432 -d postgres:16-alpine

# 3. Schema + client
npm run db:generate
npm run db:migrate:deploy

# 4. Seed synthetic dev data (optional; refuses to run in production)
ALLOW_SEED=true npm run db:seed

# 5. Run
npm run dev:api   # http://localhost:4000/api/v1/health
npm run dev:web   # http://localhost:5173
```

Full details — Firebase project setup or emulator mode, first platform-admin
bootstrap, staff provisioning — are in [docs/SETUP.md](docs/SETUP.md).

## Repository layout

```
apps/web        React 18 + TypeScript + Vite + Tailwind (landing, auth, 5 workspaces)
apps/api        Node + Express + TypeScript API, Prisma/PostgreSQL
packages/shared @vozavira/shared — roles, permissions, Zod schemas, error codes
docs/           Architecture, setup, testing, security, deployment, RBAC, API
.github/        GitHub Actions CI (lint, typecheck, tests, database, build, audit, e2e)
```

## Scripts

| Command                                    | Purpose                                                        |
| ------------------------------------------ | -------------------------------------------------------------- |
| `npm run build`                            | Build shared, API and web                                    |
| `npm run typecheck`                        | Strict typecheck for all workspaces                          |
| `npm run lint` / `npm run format:check`    | ESLint (max-warnings=0) / Prettier check                     |
| `npm run test`                             | Shared + API + web unit/integration suites                     |
| `npm run test:db --workspace=@vozavira/api`| Migration proof on embedded PostgreSQL (PGlite), no server needed |
| `npm run test:db:prisma` (in apps/api)     | Prisma-over-TCP suite (needs `TEST_DATABASE_URL`)            |
| `npm run test:e2e`                         | Playwright suite (needs emulator + API + PostgreSQL; see docs/TESTING.md) |
| `npm run db:generate`                      | Generate Prisma Client                                       |
| `npm run db:migrate:deploy`                | Apply migrations (production-safe)                           |
| `npm run db:seed`                          | Synthetic dev seed (`ALLOW_SEED=true`, never in production)  |
| `npm run bootstrap:admin`                  | Grant the first PLATFORM_ADMIN (operator runbook, docs/RBAC.md) |

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — system design, auth & tenancy model
- [Setup](docs/SETUP.md) — local development from scratch
- [Testing](docs/TESTING.md) — suites, commands, CI mapping, e2e staging
- [Security](docs/SECURITY.md) — implemented controls and limitations
- [RBAC](docs/RBAC.md) — roles, permission matrix, provisioning runbooks
- [API](docs/API.md) — endpoint & error reference (live spec: `GET /api/v1/openapi.json`)
- [Deployment](docs/DEPLOYMENT.md) — production checklist and operations

## Brand

VozAvira wordmark and palette (Midnight `#151126`, Voz Violet `#7950D4`,
Care Teal `#16A89A`, Lavender `#F5F3FF`) live in `apps/web/src/components/brand/`
and `apps/web/tailwind.config.ts`. The SVG logo is an original placeholder mark
ready to be replaced by final brand assets; app icons are generated PNGs in
`apps/web/public/icons/`.

## License

No license file is present yet; treat the project as all rights reserved until
the maintainers publish one. © VozLook Studios.
