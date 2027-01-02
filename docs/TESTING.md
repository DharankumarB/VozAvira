# Testing

## Suites at a glance

| Suite                | Location                                  | Engine                          | Tests | Needs external services? |
| -------------------- | ----------------------------------------- | ------------------------------- | ----- | ------------------------ |
| Shared contracts     | `packages/shared/tests/*.test.ts` | Vitest                          | 41    | No                       |
| API unit + integration | `apps/api/tests/unit`, `tests/integration` | Vitest + Supertest (in-memory repo, fake token verifier) | 120 | No |
| Migration proof      | `apps/api/tests/db/migration.test.ts`     | Vitest + PGlite (embedded PostgreSQL) | 11 | No server needed |
| Prisma-over-TCP      | `apps/api/tests/db/prisma.integration.test.ts` + `postgresPhase21{Rollback,Upgrade}.test.ts` + `postgresPhase22{Rollback,Concurrency,Upgrade}.test.ts` | Vitest + real Prisma Client against isolated throwaway databases | 68 (4 + 15 + 6 + 16 + 17 + 10) | Yes: `TEST_DATABASE_URL` (fail-closed) |
| Web component        | `apps/web/src/**/*.test.tsx`              | Vitest + React Testing Library  | 64    | No                       |
| Web e2e              | `apps/web/tests/e2e/*.spec.ts`            | Playwright (chromium + mobile-chrome projects) | 104 listed | Yes: API + PostgreSQL + Auth emulator |

Run everything that needs no services:

```bash
npm run test            # shared + API + web (225 tests)
npm run test:db --workspace=@vozavira/api   # +11 migration proofs
```

## What each suite proves

- **Shared** — permission matrix invariants (deny-by-default facts, platform
  admin excluded from clinical permissions, `PRIVILEGED_ROLES`).
- **API integration** — route-level behaviour end to end through Express:
  token errors (expired/invalid/revoked), fail-closed unconfigured auth,
  sync idempotency, disabled/suspended account matrices, unverified-email
  gating, strict-schema mass-assignment rejections, tenant isolation
  (Hospital A vs B fixtures, cross-tenant 403s), membership provisioning
  (incl. doctor-profile auto-creation as `UNVERIFIED`), audit writes,
  deterministic Prisma-error mapping (P2002→409, P2025→404), generic 500s.
  The verifier is a faithful fake — it proves middleware/service logic, not
  live Firebase cryptography.
- **Migration proof** — the checked-in `migration.sql` physically applies to
  an empty embedded PostgreSQL and enforces uniques/FKs/cascades/defaults.
- **Prisma-over-TCP** — the real Prisma Client against real PostgreSQL
  (exercises generated client + repositories end to end). CI-only by design.
- **Web component** — auth forms (validation, show/hide password, terms,
  enumeration-safe reset), patient-only registration (no role picker),
  session restoration and route guards (unauthenticated redirect with
  `next`, wrong-role 403, unverified gating), mobile drawer navigation,
  profile persistence through the API contract, landing anchors/FAQ.
  Firebase and the API client are mocked at the module boundary.
- **Playwright e2e** — real browser journeys against the built frontend:
  landing + anchors + legal pages, client-side auth validation, responsive
  overflow checks at 320–1920 px, and (with seeded staging) patient/doctor/
  receptionist/hospital-admin/platform-admin journeys incl. session restore,
  profile persistence, cross-tenant API rejection, and a retryable UI error
  state when the API fails.

## CI mapping (`.github/workflows/ci.yml`)

| Job            | Steps                                                                 |
| -------------- | --------------------------------------------------------------------- |
| `lint-format`  | `npm run format:check`, `npm run lint`                                |
| `typecheck`    | shared build + `prisma generate` + strict typecheck everywhere        |
| `unit-tests`   | shared, API, PGlite migration, web suites                             |
| `database`     | Postgres 16 service: `migrate deploy` on empty DB, `migrate diff` drift check vs shadow DB, seed smoke, Prisma-over-TCP suite |
| `build`        | `npm run build` (shared + API + web production builds)                |
| `security`     | `npm audit --audit-level=high` (tree currently audits clean: 0 findings) |
| `e2e`          | Postgres + Firebase Auth emulator + built API + Playwright install + full e2e run; report uploaded on failure |

No job uses `continue-on-error`. Branch protection should require all seven
checks before merge (repository setting, not expressible in-tree).

## Running e2e locally

Playwright needs three backing services — the specs skip workspace journeys
(with the seed reason printed) when staging is absent, but landing/auth/
responsive specs still run:

```bash
# terminal 1: database + migrations (see docs/SETUP.md)
# terminal 2: auth emulator (project id must match terminals 3 and 4 —
# the Admin SDK validates aud/iss even for emulator tokens)
npx firebase-tools emulators:start --only auth --project vozavira-e2e
# terminal 3: API against the migrated DB, emulator verification on
FIREBASE_PROJECT_ID=vozavira-e2e FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npm run dev:api
# terminal 4: browser tests (builds the web app with demo Firebase config)
npx playwright install chromium   # once
VITE_FIREBASE_API_KEY=demo VITE_FIREBASE_AUTH_DOMAIN=demo.firebaseapp.com \
VITE_FIREBASE_PROJECT_ID=vozavira-e2e VITE_FIREBASE_APP_ID=1:0:web:demo \
VITE_FIREBASE_AUTH_EMULATOR_URL=http://127.0.0.1:9099 \
VITE_API_BASE_URL=http://localhost:4000/api/v1 \
npm run test:e2e
```

`tests/e2e/global-setup.ts` seeds emulator users through the real backend
sync + direct-DB role grants (the operator paths), then writes
`tests/e2e/.seeded.json` (git-ignored). CI's `e2e` job does exactly this and
sets `E2E_REQUIRE_SEED=1`, so a failed seed fails the job instead of silently
skipping the workspace journeys.

## Phase 2.1.2 real-PostgreSQL acceptance suites

`test:db:prisma` now also runs two isolated-database suites (each creates
and drops its own database; missing `TEST_DATABASE_URL` fails closed):

- **`postgresPhase21Rollback.test.ts` (15 tests)** — production services +
  Prisma repository on real PostgreSQL. Test-only triggers inject failures
  at hospital creation, membership creation, the approval-update claim,
  lifecycle-event creation and required audit writes (approval and
  lifecycle), asserting the persisted state after each rollback (no
  partial hospital/membership, application still UNDER_REVIEW at the same
  version, no orphan audit/lifecycle rows). Concurrency: approve/approve,
  approve-vs-reject, approve-vs-request-changes, concurrent lifecycle
  transitions, stale lifecycle version, identical-name approvals and
  concurrent duplicate registration references.
- **`postgresPhase21Upgrade.test.ts` (6 tests)** — Phase 1 migration only,
  synthetic legacy fixtures, then 2.1/2.1.2 migrations: preservation of
  ids/values/relationships, legacy nulls + `lifecycleVersion` 1, zero
  fabricated applications/history, Prisma read/write compatibility, empty
  `migrate diff`.
- A new forward migration (`20270103000000`) makes
  `Hospital.registrationReference` `@unique` (multiple NULLs still allowed)
  so concurrent duplicate-reference approvals cannot both commit; the
  in-transaction check remains the fast path.

These supersede the Phase 2.1.1 PARTIAL classifications for rollback and
duplicate handling (see `docs/PHASE_2_1_1_AUDIT.md` §5.1). The in-memory
failure-injection tests remain supplementary unit-level evidence.

## Phase 2.1 additions

- **API integration** (`hospitalOnboarding.test.ts`, 27 tests): applicant
  draft/patch/submit/withdraw lifecycle, field-level submit validation,
  ownership 404s, mass-assignment rejection, version conflicts, unverified
  denial; platform review incl. self-approval denial, internal-note secrecy
  (asserted absent from applicant payloads), revision snapshots, filters
  and live stats; transactional provisioning (exactly-one hospital +
  initial admin, idempotent replay, approve/approve and approve/reject
  races, audit- and membership-failure rollback with state asserted
  unchanged, suspended-applicant and duplicate-registration conflicts,
  slug de-duplication); lifecycle suspension/disabling/reactivation
  (immediate member denial, other-hospital and patient-workspace
  preservation, reactivation eligibility, concurrent-transition
  single-winner with matching audit, rollback on audit failure).
  The in-memory repository emulates transactions with snapshot/restore and
  supports failure injection; real-PostgreSQL transactional evidence comes
  from the CI `database` job and the e2e concurrency journey below — the
  two layers are complementary and neither is claimed as the other.
- **Web components** (+17 tests): onboarding entry, applicant list,
  multi-step form persistence walk, reviewer-message display, platform
  directory/stats, review begin/approve/reject flows, lifecycle dialogs,
  restricted-organization panel, landing CTA. These caught a real Dialog
  focus-theft bug (inline `onClose` identity in the effect deps stole
  focus on every keystroke), fixed in the component.
- **E2E** (`onboarding-lifecycle.spec.ts`, 7 tests × 2 projects = 14):
  signed-out entry redirect; draft create → reload-persistence → submit;
  changes-requested loop asserting the internal note never renders for the
  applicant; approval → hospital workspace/profile; suspension restriction
  and reactivation recovery; rejection visibility; and an API-level
  concurrent-approval check against real PostgreSQL (one hospital, one
  membership, `alreadyApproved` exactly once).
- **Honesty note on counts:** Phase 1 counts above were updated because the
  suites grew; no Phase 1 assertion was weakened or removed (the only
  changed expectations are two error-code assertions in the new Phase 2.1
  suite documenting that permission checks run before the tenant guard).

## Phase 2.2 additions

- **Shared (41)** — department/membership/invitation state machines,
  normalizers, token-shape schemas, permission invariants (15 new
  permissions, hospital-admin only), strict invitee schemas.
- **API integration (120)** — 20 tests in
  `tests/integration/staffManagement.test.ts` (16 Phase 2.2 + 4
  Phase 2.2.1) plus tenancy/health updates: department
  conflicts/guards, assignment rules, lifecycle gating, invitation
  lifecycle (fragment-only link shape, digest ≠ raw token persisted,
  email binding, transactional inviter re-checks, smuggled-role
  rejection), restricted-workspace denial for suspended/revoked
  memberships on a pre-existing session token (patient workspace and
  other hospitals unaffected), raw-token log-capture/redactor
  assertions, and rollback on injected transactional-audit failure.
- **PGlite migration proof (11)** — Phase 2.2 block applies all
  migrations chunk-by-chunk exactly as the PostgreSQL harness splits
  them, proves the `INACTIVE → ARCHIVED` rename, normalized-name
  backfill on legacy rows, loud failure on legacy normalized
  collisions, `pendingKey` uniqueness + CHECK sync, and composite-FK
  cross-tenant rejection.
- **Real-PostgreSQL Phase 2.2 suites (CI `database` job, executed
  green — see `PHASE_2_2_REPORT.md` §3)** —
  `postgresPhase22Rollback.test.ts` (16): deterministic trigger
  failures at audit/membership/profile/claim write steps prove every
  multi-write operation (department create/update/archive, invitation
  create/rotate/revoke, acceptance provisioning + claim + audit,
  assignment joins, suspend/reactivate/revoke) leaves zero partial
  writes. `postgresPhase22Concurrency.test.ts` (17): paired races
  (double-accept, accept-vs-decline/rotate/revoke/hospital-suspension/
  inviter-loss/department-archive, dual-role concurrent accepts,
  duplicate department/invitation creation, archive-vs-assign/invite,
  double-suspend, suspend-vs-revoke, double-rotate, stale versions,
  expired-token races) assert exactly one winner and consistent
  persisted state. `postgresPhase22Upgrade.test.ts` (10): real
  2.1.2 → 2.2 upgrade preserving legacy users/hospitals/memberships/
  departments/profiles/applications/events/audits, normalization
  backfill, enum rename, composite-FK and pendingKey enforcement,
  loud failure on legacy normalized collisions, zero drift. All
  create/drop their own throwaway databases and fail closed without
  `TEST_DATABASE_URL`; they do not execute in the authoring sandbox
  (no PostgreSQL server or Prisma engines) — CI execution is the proof.
- **Web RTL (64)** — 11 Phase 2.2 tests (invitation acceptance incl.
  fragment capture/stripping and no-storage assertions, departments
  archive blocking, staff suspend gating/admin exclusion), 2
  `RequireAuth` tests for the inactive-membership workspace admission,
  and 3 `DoctorOverviewPage` restricted-workspace tests (suspended /
  revoked minimal display with no profile fetch; active control).
- **D0 deployment guards (API 13 + Web 4)** — committed `vercel.json`
  shapes (Express backend with shared/prisma-generate build, SPA fallback +
  cache/security header split on the frontend), serverless entry contract
  (`index.ts` exports the app, `bootstrap.ts` never listens and caches one
  PrismaClient on `globalThis`, `server.ts` remains the only `listen` site),
  production DB-URL rules (pooled-without-direct fails closed, malformed URLs
  rejected by field name only), `Cache-Control: no-store` on health + error
  responses, `.env.example` public-`VITE_` allowlist, shared-package
  resolution from the API workspace, and apiClient absolute-vs-relative base
  URL resolution. See `docs/D0_DEPLOYMENT_COMPATIBILITY_REPORT.md`.
- **Playwright J1–J21 (`staff-management.spec.ts`, 42 executions)** —
  department CRUD/archive guard, one-time fragment links (never
  rendered twice, stripped from URL, single-use), expiry distinct
  state (fixture aged via direct test-DB update, mirroring
  global-setup seeding), email mismatch with unconsumed link,
  unverified-invitee state with unconsumed link (J19, added by the
  Phase 2.2.2 audit), rotate/revoke kill-old-link, decline,
  suspend↔reactivate visibility from both admin and staff sides
  including mid-session suspension on reload (J20, audit-added),
  permanent revocation, department reassignment with the doctor ≥1
  rule, archive+restore success end-to-end (J18, audit-added),
  cross-tenant UI+API isolation, overview counts moving with real
  activity, and no horizontal overflow on hospital admin pages at
  375px measured after data load (J21, audit-added — caught a real
  `sr-only`-in-table-header layout defect, fixed). Listed locally
  (112 total); executed in CI `e2e` job: **111 passed / 1 skipped /
  0 failed** (Phase 2.2.2 audit verification run `53300397886`).

## Honest limitations

- The authoring sandbox for Phase 1 had no browser binaries, no PostgreSQL
  server, no Java, and no route to Prisma engine downloads. The Prisma-over-
  TCP suite executed and passed in CI (`database` job). The first `e2e` CI
  run passed only the non-workspace tier (33 passed, 20 workspace tests
  skipped, 1 intentional mobile-project skip): the seed failed because the
  API defaulted to a different emulator project ID than the tokens' issuer.
  That mismatch is corrected in CI/local instructions and the seed is now
  mandatory in CI; the corrected CI run executed the full suite (53 passed,
  1 intentional mobile-project skip, 0 failed). Live-
  Firebase verification has **not** been performed and must not be claimed;
  the emulator path is the substitute. Everything listed as “no services
  needed” was executed locally and passes (114 + 6 tests, typechecks,
  builds, lint).
- No test is skipped in the mandatory suites. Locally, e2e workspace specs
  skip only when the staging seed is unavailable (with the reason printed);
  in CI the seed is mandatory (`E2E_REQUIRE_SEED=1`) and a seed failure fails
  the `e2e` job.
