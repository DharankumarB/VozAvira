# VozAvira Phase 2.1.1 — Independent Acceptance Audit

Independent audit of PR #3 (candidate head `6edbbfc1cf5e51b895e30061882b6568d22fa924`)
against the Phase 2.1 specification, before merge. The implementation
report and green CI were treated as claims to verify, not as evidence.
Method: baseline re-verification against GitHub, full-diff review against
`main` (`b5b38dfe7b34d6d24426e2a2695a400289aa7e4a`), code inspection of the
services/repositories/serializers, reproduction tests for suspected gaps,
and re-execution of all local gates. Two real defects were found and fixed
(F-1 self-review, F-3 stale form version); one E2E coverage gap was closed
(F-2). Everything else audited
passed as claimed.

## 1. Repository & baseline verification — PASS

| Check | Result |
|---|---|
| PR head SHA | `6edbbfc…` — matches expected candidate exactly |
| PR #3 state | OPEN, `MERGEABLE`, base `main`, correct title |
| `main` SHA | `b5b38dfe…` — matches expected Phase 1 reference |
| CI run `53259965154` | `headSha = 6edbbfc…`, conclusion `success` — belongs to the reported head |
| Diff vs `main` | 67 files, +10,128/−88; only `apps/`, `packages/`, `docs/`; one new migration file, Phase 1 migration untouched |
| Phase 1 preservation | No pre-existing test lost a single line (additions only); scaffold/auth/RBAC/tenancy/CI extended, not replaced |
| Secrets | No private `.env` tracked (only placeholder `.env.example`, unchanged); diff scanned — no keys/tokens/passwords |
| Unrelated projects | None modified |

## 2. Findings

### F-1 (FAIL → FIXED): platform admins could review/approve their own applications

A platform administrator is also a verified user with the PATIENT baseline,
so they can submit an onboarding application — and route permissions alone
then let them begin-review, request-changes, reject, and **approve their
own** application. The Phase 2.1 implementation had no separation-of-duties
check; my pre-fix reproduction test showed self `begin-review` returning
200. **Fix** (`4972c73`): `HospitalLifecycleService` now rejects
actor == applicant on all four review actions with
`403 APPLICATION_ACCESS_DENIED` before any repository call (covers both
repositories; blocked attempts leave state untouched). Regression test
drives the full flow with a second platform admin as positive control.

### F-2 (coverage gap → CLOSED): withdrawal had no E2E journey

Withdrawal was API- and unit-verified but absent from Playwright. Added
the journey (submit → withdraw with reason → terminal badge → API
resubmit rejected 409). The onboarding spec now has 8 tests × 2 projects
= 16 executions, covering all ten originally requested journeys (mapping
in §4).

### F-3 (FAIL → FIXED): stale form version broke withdraw-after-submit in one session

Found by the new F-2 withdrawal E2E journey on first CI execution (both
projects): after a successful submit, the applicant form kept sending the
pre-submit `expectedVersion`, so an immediate withdraw in the same session
failed with a version conflict (the resubmit-after-changes flow had masked
this by reloading the page). Root cause: the submit mutation's `onSuccess`
invalidated queries but never updated the component's `localVersion`,
which takes precedence over the refetched record. **Fix:** submit and
withdraw `onSuccess` now store the server-returned version; regression
covered by an RTL test asserting withdraw is called with the post-submit
version, plus the E2E journey.

### Accepted observations (no code change)

- **O-1 Slug race:** two concurrent approvals of *different* applications
  with the same organization name can both select the base slug; the loser
  fails on the DB unique index, rolls back cleanly, and receives a
  conflict (retry then succeeds with `-2`). No corruption; graceful enough,
  noted for a future retry loop.
- **O-2 Duplicate registration references** were checked inside the
  approval transaction with no DB unique index, so a perfect race could
  commit both. **Resolved in Phase 2.1.2:** `Hospital.registrationReference`
  is now `@unique` (forward migration `20270103000000`; PostgreSQL still
  allows multiple NULLs), and the real-PG concurrency suite proves at most
  one concurrent approval commits while the loser stays cleanly
  UNDER_REVIEW and deterministically conflicts on retry.
- **O-3 Email verification at provisioning** is enforced at
  create/submit time (verified route guard); approval re-checks
  `accountStatus = ACTIVE` but not the stored `emailVerified` flag, which
  cannot regress through any API. Accepted.
- **O-4 Event list ordering** is `createdAt asc` (µs precision on
  PostgreSQL); no secondary key exists. Practically deterministic for
  sequential transactions.
- **O-5 Permission-before-guard ordering** (Phase 1): a caller whose only
  target membership is suspended may see generic `FORBIDDEN` instead of
  `MEMBERSHIP_INACTIVE`. Denial unaffected; documented in
  `docs/TENANT_ISOLATION.md`.

## 3. Traceability matrix

Classifications: PASS = implemented + independently verified (code read +
tests executed). PARTIAL = implemented; verification narrower than the
claim (stated). FAIL = was broken at audit start (F-1, now fixed).

### 3.1 Onboarding workflow (spec §3)

| Requirement | Implementation | Endpoint | Test evidence | Result |
|---|---|---|---|---|
| Authenticated registration entry | `RequireAuth` route + entry page | — (web) | e2e signed-out redirect; guards tests | PASS |
| Email verification enforcement | `requireVerifiedEmail` tenantMw | all applicant routes | API unverified-creator 403 test | PASS |
| Multi-step form | `HospitalApplicationFormPage` (4 steps) | — | RTL full walk; e2e fill | PASS |
| Server-persisted drafts | `HospitalApplicationService.createMine/updateMine` | POST/PATCH `/hospital-applications` | API persistence; e2e reload | PASS |
| Draft restoration after reload | seed-once from server detail | GET `/:id` | e2e reload assertion | PASS |
| Submission (+ completeness, acks) | `submit()` + `assertComplete` | POST `/:id/submit` | API field-level 400s; e2e | PASS |
| Review initiation | `beginReview` via `transitionApplication` | POST admin `begin-review` | API + e2e | PASS |
| Request changes (reason ≥10) | schema + service | POST admin `request-changes` | API short-message 400; e2e loop | PASS |
| Applicant-visible messages | event `message` column + banner | GET applicant `/:id` | API + e2e assertions | PASS |
| Revision history immutability | append-only revisions on submit; no update path | admin detail `revisions` | API: rev1 values unchanged after edits | PASS |
| Resubmission | CHANGES_REQUESTED → SUBMITTED transition | POST `/:id/submit` | API loop test; e2e | PASS |
| Approval | transactional `approveApplication` | POST admin `approve` | API suite; e2e PG | PASS |
| Rejection (reason ≥10) | `transitionApplication` | POST admin `reject` | API + e2e | PASS |
| Withdrawal | applicant transition | POST `/:id/withdraw` | API; e2e added F-2 | PASS |
| Terminal-state enforcement | shared state machine both repos | all transitions | API terminal tests; e2e resubmit 409 | PASS |
| Duplicate submission prevention | SUBMITTED→SUBMITTED not in machine | POST `/:id/submit` | API test added by audit | PASS |
| Stale version rejection | `expectedVersion` claims | PATCH + all POSTs | API 409 tests (patch/submit) | PASS |
| Forbidden transitions (full matrix) | `canTransitionApplication` in both repositories | — | shared matrix tests (all pairs) + API spot checks (approve-from-SUBMITTED, edit-under-review) | PASS |
| No edits while submitted/under review | repo editable-state guard | PATCH `/:id` | API 409 `APPLICATION_NOT_EDITABLE` ×2 | PASS |
| Submission grants no admin rights | approval-only membership creation | — | API: membership count assertions pre/post approval | PASS |

### 3.2 Applicant ownership & authorization (spec §4)

Verified at HTTP level (Supertest) with two independent applicants
(`applicant` vs `other` in the fixture world), plus code inspection:

| Requirement | Result | Evidence |
|---|---|---|
| A cannot read B's application | PASS | 404 `APPLICATION_NOT_FOUND` (no existence leak) |
| A cannot modify/submit/withdraw B's | PASS | all 404; persisted state asserted unchanged |
| A cannot access B's revision history | PASS | applicant serializer has no revisions field; single-read 404 covers the resource |
| A cannot read internal notes | PASS | serializer whitelist (no `internalNote` key); payload string-absence asserted API + e2e `toHaveCount(0)`; admin serializer is the only carrier |
| A cannot manipulate reviewer info | PASS | strict schema rejects `reviewerId` (400); reviewer set server-side from actor |
| A cannot change status directly | PASS | strict schema rejects `status` on create/PATCH (400) |
| A cannot self-grant HOSPITAL_ADMIN | PASS | no such endpoint; approval requires platform permission; non-platform self-approve 403 (route guard) |
| Unauthorized responses leak nothing | PASS | uniform 404 for foreign/missing ids; generic error bodies |

### 3.3 Platform review (spec §5)

| Requirement | Result | Evidence / notes |
|---|---|---|
| Permission enforcement (non-platform roles) | PASS | API loop: PATIENT/DOCTOR/HOSPITAL_ADMIN tokens 403 on list+approve; RECEPTIONIST shares the same middleware and is pinned out by shared matrix-invariant tests |
| Search / status / type filters | PASS | API tests (status+search, type); Prisma `contains … insensitive` on name/email/city |
| Pagination | PASS | `meta.total` asserted; multi-page traversal not e2e-exercised (PARTIAL for traversal only) |
| Deterministic sorting | PASS | Prisma `orderBy submittedAt desc, createdAt desc`; in-memory parity |
| Accurate counts | PASS | live `groupBy` counts asserted vs seeded fixtures (stats test) |
| Begin/changes/approve/reject + reasons + confirmations | PASS | API + RTL dialog tests (short-reason blocked client-side too) |
| Platform admin cannot approve own application | **FAIL → FIXED (F-1)** | reproduced 200 pre-fix; now 403 `APPLICATION_ACCESS_DENIED` on all four review actions, second-admin positive control |
| Internal notes excluded everywhere applicant-facing | PASS | whitelist serializers; list/detail/events share the safe serializer; errors are generic |

### 3.4 Transactional provisioning (spec §6)

| Requirement | Result | Evidence / notes |
|---|---|---|
| Atomic hospital + membership + APPROVED + createdHospitalId + lifecycle event + audit | PASS | code read (single `$transaction`: claim → hospital → membership → link → event → lifecycle → audit); in-memory full-state assertions |
| Rollback on audit/membership failure | PASS (real PostgreSQL, Phase 2.1.2) | `postgresPhase21Rollback.test.ts` (CI `database` job): test-only triggers fail hospital INSERT, membership INSERT, approval UPDATE, lifecycle-event INSERT and audit INSERT during real `HospitalLifecycleService` approvals; persisted state asserted after each (no hospital/membership, still UNDER_REVIEW at same version, createdHospitalId null, no orphan audit/lifecycle rows). In-memory injection remains supplementary |
| Patient role / unrelated memberships preserved | PASS | effectiveRoles asserted pre/post; provisioning only inserts one membership (code) |
| Inactive applicant blocked | PASS | `ACCOUNT_INACTIVE` 409, state unchanged (suspended-account test) |
| Email verification rules | PARTIAL | enforced at create/submit via verified guard; approval checks account ACTIVE (O-3) |
| Repeated approval: no duplicate org/membership | PASS | idempotent replay test (in-memory) + concurrent dual-approve e2e on real PG (one hospital, `alreadyApproved` exactly once, one membership) |
| Names not globally unique | PASS | duplicate-name approval succeeds with `-2` slug |
| Slug uniqueness | PASS / PARTIAL race | DB unique index + candidate selection; concurrent same-name race degrades to clean rollback + conflict (O-1) |
| Duplicate registration reference | PASS | in-tx check + 409 test + DB `@unique` backstop (Phase 2.1.2 migration); concurrent real-PG suite proves exactly one commits |

### 3.5 Lifecycle & tenant restriction (original Phase 2.1 scope)

| Requirement | Result |
|---|---|
| Transition matrix ACTIVE/SUSPENDED/DISABLED (+ ONBOARDING frozen, same-state rejected) | PASS (shared tests + API) |
| Reason ≥10 + `lifecycleVersion` required; stale → 409 | PASS (API) |
| SUSPENDED/DISABLED deny members immediately, incl. profile PATCH; other hospitals + patient workspace preserved | PASS (API + e2e cycle) |
| Platform inspection narrowed (reads any status; writes ACTIVE only; no profile-PATCH lifecycle) | PASS (guard code + API assertions incl. platform PATCH 403) |
| Reactivation eligibility (≥1 ACTIVE admin on ACTIVE account; suspended memberships never auto-restored) | PASS (API blocked→restored sequence) |
| Concurrent transitions: one winner, audit agrees | PASS (API) |
| Audit-failure rollback of lifecycle | PASS (real PG, Phase 2.1.2) | trigger-on-audit and trigger-on-hospital-update cases assert status/version/history unchanged |
| No hospital deletion; hospital admins cannot lifecycle-manage | PASS (no endpoint; API 403 assertion) |

## 4. E2E journey coverage (spec §2 question)

Ten originally requested journeys vs the 8 Playwright tests (×2 projects
= 16 executions) in `onboarding-lifecycle.spec.ts`:

| # | Journey | Test |
|---|---|---|
| 1 | Public entry requires signed-in verified account | `public registration entry requires…` |
| 2 | Create draft (multi-step) + server persistence | `applicant creates a server-persisted draft…` |
| 3 | Reload restoration | same test (reload assertion) |
| 4 | Submit for review | same test |
| 5 | Begin review | `platform requests changes…` / approval test |
| 6 | Request changes + note secrecy | `platform requests changes…` |
| 7 | Applicant corrects + resubmits | same test |
| 8 | Approve → hospital + workspace access | `platform approval provisions…` |
| 9 | Suspend → restrict → reactivate → restore | `suspension restricts…` |
| 10 | Rejection path | `rejected application shows…` |
| + | Withdrawal (terminal) | added by this audit (F-2) |
| + | Concurrent approval on real PostgreSQL | `api: concurrent approvals…` |

All ten are covered; test *count* (14, now 16) was not used as evidence —
each journey asserts persisted, visible end-state (not just navigation).

## 5. Remaining limitations (carried, unchanged)

Live Firebase verification not performed (emulator-only); no independent
penetration test; legal/privacy review outstanding; no real clinical data;
PG-level rollback proof limited to in-memory injection + construction
(O-1…O-5 above). Phase 2.2/2.3 not started.

## 5.1 Phase 2.1.2 real-PostgreSQL evidence (supersedes PARTIALs)

Executed in the CI `database` job (`test:db:prisma`, fail-closed without
`TEST_DATABASE_URL`; each suite creates and drops its own database):

- `postgresPhase21Rollback.test.ts` — **15 tests**: positive-control
  approval commit; 6 approval failure-injections (hospital INSERT,
  membership INSERT, approval UPDATE claim, lifecycle-event INSERT,
  audit INSERT) + 2 lifecycle failure-injections, each asserting the
  persisted post-rollback state; concurrency: approve/approve,
  approve/reject, approve/request-changes, concurrent lifecycle
  transitions, stale lifecycle version, identical-name approvals settling
  to distinct slugs, concurrent duplicate registration references.
- `postgresPhase21Upgrade.test.ts` — **6 tests**: Phase 1 migration →
  synthetic legacy fixtures → Phase 2.1 (+2.1.2) migrations → preservation
  of every record/relationship, legacy nulls + `lifecycleVersion` 1, zero
  fabricated applications/events, Prisma read/write compatibility, empty
  `migrate diff` drift.
- First CI execution failed on two test-harness defects (un-cast uuid raw
  params; an invalid Prisma count filter) and a transient Phase 1 web
  flake — all in test code, fixed without touching assertions; the
  failure output itself proves these suites execute in the job. Green
  run: `7e08a76` onward, 7/7 jobs.

## 6. Audit verdict

**PASS.** Both defects found by the audit (F-1 self-review, F-3 stale
form version) are fixed with regression coverage at unit/API/E2E level;
F-2 closed the withdrawal E2E gap. CI on the audit fix head (`ba7a40d`,
run `53262401057`): all seven jobs green, Playwright **69 passed /
1 intentional skip / 0 failed** (70 listed, both projects). All other
audited guarantees held under independent reproduction. Merge only with
all seven checks green on the final head; keep the PR open until
independent review accepts. Full traceability: `docs/PHASE_2_1_1_AUDIT.md` §§1–5.
