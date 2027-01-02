# VozAvira Phase 2.2 — Department & Staff Management

Hospital-side organization administration: real department lifecycle
(ACTIVE ⇄ ARCHIVED with dependency guards), a tenant-scoped staff
directory with department assignment management, email-bound one-time
staff invitations with fragment-only links, and a membership lifecycle
(suspend/reactivate/revoke) — all transactional in PostgreSQL with the
audit row in the same transaction. Membership activation is
deliberately **not** professional verification: doctors still onboard
as `UNVERIFIED` (Phase 2.3 owns credential verification), and
invitation links are copied/shared manually because VozAvira sends no
email/SMS/WhatsApp in this phase.

---

## 1. Scope delivered

- **Shared contracts** (`packages/shared`): `DEPARTMENT_STATUSES`
  (ACTIVE/ARCHIVED), `StaffInvitationStatus`, invitable roles
  (`DOCTOR`, `RECEPTIONIST`), explicit state machines
  (`canTransitionDepartment/Membership/Invitation`), normalizers
  (email trim/lower; department name trim/collapse/lower; code
  trim/upper), 15 new hospital-admin permissions (permission matrix 28 → 43) and
  the Phase 2.2 error codes, strict Zod schemas (invitee surfaces are
  token-only), and the Phase 2.2 API types (department/staff/
  invitation summaries, link/preview/accept results, own-membership,
  audit summaries).
- **Database**: one forward-only migration
  (`20270104000000_phase22_department_staff_management`; Phase 1 and
  2.1 migrations untouched): DepartmentStatus `INACTIVE → ARCHIVED`
  rename, `normalizedName`/`code`/`normalizedCode`/`location`/
  `version`/actor columns with normalized backfill, membership
  lifecycle columns (`lifecycleVersion`, suspended/revoked trails),
  `HospitalStaffInvitation` (SHA-256 digest unique, persisted
  `pendingKey` unique with CHECK sync to PENDING status),
  `MembershipDepartment` and `InvitationDepartment` join tables with
  composite `(…, hospitalId)` foreign keys. Legacy collisions under
  the new normalized uniqueness fail the migration loudly — no silent
  merge (see `docs/DATABASE_SCHEMA.md`).
- **API**: department CRUD + archive/restore + audited history
  (version-checked, dependency-guarded); staff directory/detail/
  summary/own-membership, transactional department assignment
  (doctors ≥ 1), suspend/reactivate/revoke with reasons;
  invitation admin surface (create/list/get/rotate/revoke/history)
  issuing fragment-only one-time links; invitee preview/accept/decline
  as POST-body-token endpoints bound to the caller's verified email;
  stricter per-IP rate limiting on all invitation surfaces; OpenAPI
  extended for every route.
- **Web**: rebuilt `/hospital/departments` (search/filter/pagination,
  archive/restore, history); new `/hospital/staff` directory +
  `/hospital/staff/:membershipId` detail (assignment management,
  lifecycle dialogs, histories) backing the doctor/receptionist role
  presets; `/hospital/invitations` admin (one-time link dialog);
  `/staff/invitation` acceptance page (fragment captured to memory and
  stripped from the URL immediately, distinct invalid/expired/
  unverified/mismatch states); Phase 2.2 overview count cards;
  doctor/receptionist workspaces show own departments and explicit
  suspended/revoked states.
- **Docs**: this report, `DEPARTMENT_MANAGEMENT.md`,
  `STAFF_MANAGEMENT.md`, `STAFF_INVITATIONS.md`,
  `MEMBERSHIP_LIFECYCLE.md`, and Phase 2.2 sections in
  `DATABASE_SCHEMA.md`, `RBAC.md`, `TENANT_ISOLATION.md`, `API.md`,
  `SECURITY.md`, `TESTING.md`, `ROADMAP.md`.

Out of scope (unchanged): doctor credential verification (2.3),
distributed/external rate limiting and email delivery (2.4+),
appointments/scheduling/queue/QR/payments/notifications/uploads/
prescriptions/AI, membership restore after revocation, and hospital
deletion.

## 2. Verification evidence (executed)

Local (authoring sandbox: no PostgreSQL server, Prisma engine binaries
unreachable — those suites execute in CI, §3):

| Gate | Result |
|---|---|
| Shared tests | 41/41 pass (state machines, normalizers, schemas, permission invariants) |
| API unit + integration (Supertest, in-memory repo) | 120/120 pass (100 prior + 20 Phase 2.2/2.2.1 in `staffManagement.test.ts`: department guards/conflicts, assignment rules, lifecycle gating, invitation token discipline incl. fragment-only link shape, digest≠raw persistence, email binding, transactional inviter re-checks, role-escalation rejection, restricted-workspace denial matrix for suspended/revoked memberships, raw-token log-capture + redactor assertions) |
| Migration proof (PGlite, embedded PostgreSQL) | 11/11 pass: all migrations apply cleanly **chunk-by-chunk** (the CI harness splitter), enum rename + normalized backfill on legacy rows, loud failure on legacy normalized collisions, `pendingKey` uniqueness/CHECK sync, composite tenant FKs |
| Web component tests (RTL) | 64/64 pass (48 prior + 11 Phase 2.2 pages + 2 guard tests + 3 `DoctorOverviewPage` restricted-workspace tests: fragment stripping, archive blocking explanation, suspend reason/confirmation gating, admin-membership exclusion, inactive-membership guard admission, suspended/revoked minimal display with no profile fetch) |
| Playwright | **112 listed, 111 passed, 1 skipped, 0 failed** in CI (see §3, §3.4) |
| Typecheck (all workspaces, strict) | clean |
| Production builds (API + web) | pass |
| Prisma `validate`/`generate` | pass locally via dummy engines; real-engine proof is the CI `database` job (drift gate + suite execution) |

Real-PostgreSQL suites (fail-closed without `TEST_DATABASE_URL`;
executed by the CI `database` job — 68 tests total across
`prisma.integration` (4), Phase 2.1 rollback (15) / upgrade (6), and
Phase 2.2 rollback (16) / concurrency (17) / upgrade (10)):

- `postgresPhase22Rollback.test.ts` (16): deterministic trigger
  failures at audit/membership/profile/claim write steps prove every
  multi-write Phase 2.2 operation rolls back with zero partial
  writes; each test also has a positive control.
- `postgresPhase22Concurrency.test.ts` (17): paired races from the
  production services assert exactly one winner and a consistent
  persisted end state (no duplicated memberships/profiles, no
  archived-but-referenced departments, terminal invitation states
  never double-consumed).
- `postgresPhase22Upgrade.test.ts` (10): real-PostgreSQL
  2.1.2 → 2.2 upgrade over synthetic legacy users, hospitals,
  memberships, departments (incl. messy-whitespace + `INACTIVE`
  rows), a doctor profile, an application + event, a lifecycle event
  and an audit record — preservation of identifiers/values/
  relationships, normalization backfill, `INACTIVE → ARCHIVED`
  rename, lifecycle defaults, composite tenant-FK rejection,
  `pendingKey` uniqueness/CHECK sync, loud failure on legacy
  normalized collisions (separate database), Prisma compatibility,
  and a zero-drift assertion against `schema.prisma`.

Honest layering: Supertest proves API semantics against the in-memory
repository's transaction emulation; PGlite proves migration SQL and
schema invariants on a real PostgreSQL engine; the PostgreSQL suites
prove transactional/concurrency/upgrade behavior of the production
Prisma repository on networked PostgreSQL; Playwright proves the
browser journeys end-to-end. No layer substitutes for another.

Notable defects caught during development (Phase 2.2):

- A suspended doctor lost the `DOCTOR` effective role, so the frontend
  guard redirected to `/403` and the new suspended EmptyState was
  unreachable. Doctor/receptionist shells now admit any-status
  memberships of that role for display only; the API still denies
  every data call. Covered by unit tests and journey J12/J13.
- Duplicate department/invitation creation under concurrency degraded
  to the generic P2002 `CONFLICT` on the Prisma path (the in-memory
  repository already returned specific codes). The repository now maps
  unique violations deterministically to
  `DEPARTMENT_NAME_CONFLICT`/`DEPARTMENT_CODE_CONFLICT`/
  `INVITATION_ALREADY_PENDING`, restoring parity.
- The migration originally contained a `DO $$…$$` collision-guard
  block that the Phase 2.1 statement splitter could not execute
  safely; collision detection now happens by failing the
  unique-index creation itself (same loud failure, splitter-safe).

## 3. CI verification — executed (Phase 2.2.1)

All seven jobs **green on exact head
`17a67e18706d03817f2460938e8ebf24696f2a09`** (PR #4, run
`53282750694`): Production builds ✓, Typecheck ✓, Lint & formatting ✓,
Dependency audit ✓, Unit & integration tests ✓, Database (migrate,
drift, seed, Prisma suite) ✓, E2E (Playwright + emulator + API +
PostgreSQL) ✓ — **103 passed / 1 skipped / 0 failed** (1.4m suite;
104 listed = 70 prior + J1–J17 × 2 projects). The `database` job
proves: fresh `migrate deploy` of all migrations, zero schema drift
(`prisma migrate diff --from-migrations … --exit-code`), seed smoke
test, and the full 68-test Prisma-over-TCP suite on real PostgreSQL.

Reaching green took several CI iterations; each failure was
root-caused from check-run annotations (job logs are not reachable
from every environment) and fixed without weakening any assertion:

| Run (head) | Failure | Root cause → correction |
|---|---|---|
| 53270601404 (2c5bdef) | Database drift gate; E2E J5 + workspaces departments | Migration created FKs for `HospitalMembership.suspendedById/revokedById` but `schema.prisma` declared them relation-less → added the matching relations. E2E: role label accessible name includes the required asterisk → unanchored locator; departments journey never opened the create dialog → open it first. |
| 53271997538 (0963038) | Seed step | Seed still upserted departments via the removed `hospitalId+name` unique and omitted required `normalizedName` (never reached before — drift masked it; `seed.ts` is outside tsconfig include, noted) → seed now uses `hospitalId_normalizedName` + shared normalizer. |
| 53272498875 (9dd8ff4) | Prisma suite: Phase 2.1 rollback (8), Phase 2.2 upgrade (1) | 2.1 suite DB stops at 2.1.2 while the generated client expects 2.2 columns (P2022) → apply `MIGRATION_PHASE22` in those suites' setup. Upgrade fixture cast a bound parameter `::text` into an enum column (PG 42804) → cast to `"MembershipRole"`. (Phase 2.2 rollback/concurrency suites passed in this run.) |
| 53273398886 (9f7efe4) | Upgrade suite (2), ProfilePage unit flake | PostgreSQL 23505 wording is `… is duplicated` / `… already exists` → broadened matchers (behavior was correct). ProfilePage `user.clear()` raced the disabled-while-loading input → wait for enabled/value before interacting. |
| 53274237271 (1d87d48) | E2E J8 + workspaces stat label | J8 signed out from `/staff/invitation`, which renders outside `WorkspaceLayout` (no Account menu) → sign out from the patient workspace. Overview stat renamed to `Active doctors` → assert that text. |
| 53275241373 (7fcebd0) | E2E J9 | Dialog disables submit for department-less doctor invitations; J9 clicked the disabled button and expected the unreachable submit-handler message → assert the implemented rejection (message + disabled submit). |
| 53276856444 (58d9e0f) | E2E J10 | Pending invitations are cards (Card renders `<section>`), not table rows → ancestor-scoped card locator; result dialog is modal → reload before UI sign-out; same-route hash navigation does not remount the accept page → reload after `goto(newLink)`. |
| 53277935209 / 53278497313 (5d53b86, f4c91df) | J10 card locator; API 429s | Div-filter matched the grid wrapper → nearest-button-ancestor locator. Serial suite exceeded the API's 300/min limiter → raised limits for the CI E2E job's throwaway API only (production defaults unchanged). |
| 53280078845 (e90f971) | E2E J17; ProfilePage flake | Declined-link reopen is hash-only navigation → reload. ProfilePage mounted inputs before values landed → wait for populated values. |
| 53280617679 / 53282158189 (8d7bd6a, 858a38a) | E2E J14; workspaces-mobile listing | J14 clicked disabled Save → assert alert + disabled Save; second dialog could start from stale cache → reload first. Mobile list assertion assumed a table cell / first page → find the department via the page's own server-side search. E2E job timeout 25m → 40m (setup + serial suite). |
| **53282750694 (17a67e1)** | **all green** | J14 fresh-state reload + precise `role=alert` assertion; workspaces search-based listing. |

### 3.1 Rollback traceability (real PostgreSQL, `postgresPhase22Rollback.test.ts`)

All 17 failure scenarios are covered, each asserting persisted
state after the injected failure (positive control included):
department create audit (audit INSERT), department update audit,
department archive event (audit INSERT), department restore (audit
INSERT, **added by the Phase 2.2.2 audit**), invitation create audit,
invitation rotation update+audit, invitation revoke audit,
invitation decline (audit INSERT, **added by the Phase 2.2.2 audit**),
membership insertion during acceptance, department-assignment join
insertion, doctor-profile initialization during acceptance,
invitation state-update claim during acceptance, acceptance audit,
suspend audit, reactivate audit, revoke audit, and reassignment
audit (assignment audit failure). Pre-existing Phase 2.1 rollback
suite (15 tests) still passes against the 2.2 schema in the same job.
Full boundary map: `docs/PHASE_2_2_2_AUDIT.md` §9.

### 3.2 Concurrency traceability (real PostgreSQL, `postgresPhase22Concurrency.test.ts`)

Paired races from the production services with persisted-state
assertions: duplicate invitation creation (pendingKey arbitration),
concurrent acceptance (single-use claim), acceptance vs decline,
acceptance vs rotation, acceptance vs invitation revocation,
acceptance vs hospital suspension (never provisions into a suspended
hospital), acceptance vs inviter authority loss (no provisioning
without an eligible inviter; token remains usable if eligibility is
restored), acceptance vs department archiving (archive blocked,
acceptance lands), concurrent doctor-profile initialization
(dual-role concurrent accepts create at most one membership and at
most one profile), concurrent department creation, concurrent
archiving + assignment, concurrent lifecycle transitions
(suspend/revoke, double-suspend), stale-version updates (rejected
without side effects; current version still works afterwards), and
invitation expiration races (concurrent accepts of an expired token
both fail `INVITATION_EXPIRED`, pending slot freed). No scenario
produces privilege escalation: granted roles always come from the
invitation row (API suite also proves a smuggled `role` body field is
rejected by the strict schema).

### 3.3 Restricted workspace & invitation security (executed)

- API: with a pre-suspension bearer token, suspension immediately
  yields `403 MEMBERSHIP_INACTIVE` on tenant-guarded routes and
  `403 FORBIDDEN` on permission-gated routes (permission checks run
  first — denial either way, no data); revoked memberships behave
  identically; reactivation restores access on the same token;
  `/api/v1/profile` (personal patient workspace) and other active
  hospitals are unaffected. Browser: suspended/revoked doctors see
  only the minimal restricted display (hospital name + explanation),
  no profile/department data is fetched; active control renders the
  workspace (RTL `DoctorOverviewPage` suite + journeys J12/J13).
- Invitations: raw tokens never persisted (SHA-256 digests only,
  asserted unequal to the raw token in both encodings), never
  logged (logger spy captures + shared redactor assertions), digests
  and `pendingKey` absent from every admin/invitee response,
  single-use and TTL-bound, rotation invalidates the old token,
  verified-email binding (wrong-email accept/decline rejected
  without consuming), transactional hospital-status and
  inviter-eligibility re-checks at acceptance (rejected attempts
  leave the token usable by the rightful invitee once eligibility is
  restored), and no role restoration/escalation through acceptance.

Live Firebase projects are never touched; the emulator + CI path
remains the verification substitute, exactly as in prior phases.

### 3.4 Phase 2.2.2 independent audit (executed)

Full audit: `docs/PHASE_2_2_2_AUDIT.md`. On audited head `cf16790`
the audit found four mandatory gaps, fixed on this branch with no
production-logic changes except F-3:

- **F-1 (seed typecheck):** `prisma/seed.ts` now included in
  `apps/api/tsconfig.test.json`, so the CI typecheck job rejects a
  schema-incompatible seed edit at compile time (the Phase 2.2.1
  runtime-only failure class). No `any`/casts in the seed.
- **F-2 (rollback):** deterministic audit-failure tests added for
  department restore and invitation decline (suite 16 → 18 tests).
- **F-4 (E2E):** journeys J18 (archive+restore success in-browser),
  J19 (unverified invitee state, link unconsumed), J20 (mid-session
  suspension seen on reload with no department data), J21 (no
  horizontal overflow on admin pages at 375px, measured post-load).
- **F-3 (defect found by J21):** `/hospital/staff` overflowed to
  794px at 375px — a Tailwind `sr-only` span in the last table header
  was absolutely positioned at the wide table's right edge and, its
  containing block being the initial containing block, escaped the
  scroll wrapper's clipping into document scrollable overflow. Fixed
  with `aria-label="Open"` on the `<th>` (same accessible name).

Evidence runs: `53297117110` @ `1bdf82c` 6/7 green (J21 caught F-3);
`53300397886` @ `0b47c66` **7/7 green, Playwright 111 passed /
1 skipped** (112 listed = 70 prior + J1–J21 × 2 projects), database
job 70 real-PostgreSQL tests (rollback now 18).

## 4. Security posture highlights

Raw invitation tokens are never persisted (SHA-256 digests only),
never logged, never placed in URLs beyond the fragment (never sent to
servers), stripped from the browser URL on capture, and accepted only
via POST bodies for verified-email-bound accounts; acceptance
re-validates inviter eligibility, account/hospital status and
department archivability inside the claiming transaction.
Department/staff serializers expose no Firebase UIDs or digests.
Every sensitive mutation (department lifecycle, assignment, membership
lifecycle, invitation create/rotate/revoke/accept/decline) writes its
audit row in the same transaction as the change — the Phase 2.1
best-effort `writeAudit` path is never used for Phase 2.2 mutations.
Cross-tenant assignment is impossible at the schema level (composite
FKs), not merely by application checks. No real patient/clinical
data, no production database, no live Firebase project was touched.

## 5. Risks & follow-ups

1. **CI is the real-engine proof** for the hand-authored migration
   and the PostgreSQL suites; §3 records the executed green run and
   the defects it exposed. Any future `database`-job failure is a
   release blocker.
2. **E2E journeys are long** (21 journeys after the Phase 2.2.2
   audit additions, several multi-login flows) and initially
   contained several test-side defects (locators written against
   assumed markup, hash-only navigations, modal-dialog interactions)
   that CI exposed one by one because the suite aborts its tail on
   failure-budget/job-timeout. All are fixed (§3, §3.4); if new flakes
   appear, fix fixture isolation/locators — never by skipping or
   weakening assertions. J7 ages an invitation via direct test-DB
   update (the only way to time-travel TTL), mirroring the
   global-setup direct-seeding convention. Layout assertions must
   measure after data load (J21's network-idle wait), not against
   loading skeletons.
3. **Revocation is one-way in Phase 2.2** by design; a governed
   restore path needs its own acceptance review (identity proofing,
   audit, re-invitation semantics) in a later phase.
4. **No link delivery exists.** Admins copy links manually; a leaked
   link is usable by anyone who can verify the invited email — which
   is precisely the binding, but operators must still share links
   through secure channels. Email delivery with its own abuse surface
   belongs to the notifications phase.
5. **Rate limiting remains in-memory per process** (Phase 2.4);
   multi-instance deployments would multiply the effective cap.
6. Route permission checks precede the tenant guard (Phase 1
   ordering, preserved): suspended members may receive generic
   `FORBIDDEN` rather than `MEMBERSHIP_INACTIVE`. Denial unaffected.
7. Outstanding from earlier phases, unchanged: independent
   penetration test, legal/privacy review (DPDP), Firebase project
   hardening, MFA/App Check. **No real clinical data until those
   gates pass.**

## 6. Recommendation

**READY FOR INDEPENDENT REVIEW.** Phase 2.2.1 executed the full
verification matrix on exact head `17a67e1…`: all seven CI jobs
green (§3, run 53282750694), including the real-PostgreSQL
rollback/concurrency/upgrade suites and the complete Playwright
set (103 passed / 1 skipped / 0 failed). **HOLD** applies only to
merge itself: PR #4 is left OPEN and UNMERGED for independent
acceptance review per instructions; do not merge a red head, and
keep all seven checks required in branch protection. Phase 2.3 was
not started. — VozAvira engineering.
