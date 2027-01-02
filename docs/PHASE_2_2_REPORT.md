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

## 2. Verification evidence (local, executed during development)

| Gate | Result |
|---|---|
| Shared tests | 41/41 pass (state machines, normalizers, schemas, permission invariants) |
| API unit + integration (Supertest, in-memory repo) | 116/116 pass (100 prior + 16 Phase 2.2: department guards/conflicts, assignment rules, lifecycle gating, invitation token discipline incl. fragment-only link shape, digest≠raw persistence, email binding, rollback on injected audit failure) |
| Migration proof (PGlite, embedded PostgreSQL) | 11/11 pass: all migrations apply cleanly **chunk-by-chunk** (the CI harness splitter), enum rename + normalized backfill on legacy rows, loud failure on legacy normalized collisions, `pendingKey` uniqueness/CHECK sync, composite tenant FKs |
| Web component tests (RTL) | 61/61 pass (48 prior + 11 Phase 2.2 pages + 2 guard tests: fragment stripping, archive blocking explanation, suspend reason/confirmation gating, admin-membership exclusion, inactive-membership guard admission) |
| Playwright listing | 104 listed expectation (70 prior + 17 new journeys J1–J17 × 2 projects = 34 new executions); **execution is CI-only** (needs emulator + API + PostgreSQL) — see §3 |
| Typecheck (all workspaces, strict) | clean |
| Production builds (API + web) | pass |
| Prisma `generate`/`validate` | pass via dummy engines in the authoring sandbox (binary hosts unreachable); migration hand-authored; **real-engine proof is the CI `database` job** — no local claim beyond that |

New real-PostgreSQL suites (written, fail-closed locally without
`TEST_DATABASE_URL`): `postgresPhase22Rollback.test.ts` (8 tests —
trigger-injected failures at audit/membership write steps prove
accept/suspend/assign/archive/invite/revoke roll back with zero
partial writes) and `postgresPhase22Concurrency.test.ts` (10 tests —
paired races: double-accept, accept-vs-decline, accept-vs-rotate,
double-suspend, suspend-vs-revoke, duplicate department/invitation
creation, archive-vs-assign, archive-vs-invite, double-rotate).
Both run in the CI `database` job (`test:db:prisma`); they have **not**
executed yet at authoring time and must be green on the PR head before
merge.

Honest layering: Supertest proves API semantics against the in-memory
repository's transaction emulation; PGlite proves migration SQL and
schema invariants on a real PostgreSQL engine; the two new suites
prove transactional/concurrency behavior of the production Prisma
repository on networked PostgreSQL (CI); Playwright proves the browser
journeys end-to-end (CI). No layer substitutes for another.

Notable defects caught during development:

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

## 3. CI verification (required on the PR head)

The PR must show all seven jobs green; in particular:

- `database`: real Prisma generate + `migrate deploy` (fresh apply of
  the hand-authored 2.2 migration + drift check) and the
  Prisma-over-TCP suites **including the two new Phase 2.2 suites**
  above. This is the load-bearing proof for the row-lock/digest-bound
  claim mechanics, which cannot execute against the sandbox's dummy
  engines.
- `e2e`: seeded tier executes J1–J17 in both projects (104 listed
  total). Invitation-surface rate limiting (60/min/IP default) is not
  raised for the job; journeys are serial and lean, but watch for
  `429 RATE_LIMITED` flakes and fix by fixture economy, never by
  skipping assertions.

Live Firebase projects are never touched; the emulator + CI path
remains the verification substitute, exactly as in prior phases.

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
   and the two new PostgreSQL suites. Treat any `database`-job
   failure as a release blocker.
2. **E2E journeys are new and long** (17 journeys, several multi-login
   flows). If they flake, fix fixture isolation/locators — never by
   skipping or weakening assertions. J7 ages an invitation via direct
   test-database update (the only way to time-travel TTL), mirroring
   the global-setup direct-seeding convention.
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

**READY FOR INDEPENDENT REVIEW** once the PR head is green on all
seven CI jobs (especially `database` executing the new PostgreSQL
suites and `e2e` executing J1–J17). The PR is left open unmerged for
independent acceptance review; do not merge a red head, and keep all
seven checks required in branch protection. — VozAvira engineering.
