# VozAvira Phase 2.1 — Hospital Onboarding & Lifecycle Management

Application-based hospital onboarding with transactional provisioning and
organization lifecycle management, built on the unchanged Phase 1
foundation (auth, RBAC, tenancy, CI). Approval provisions a hospital and
its first administrator inside one PostgreSQL transaction; lifecycle
suspension/disabling restricts that hospital immediately, server-side,
without touching other hospitals or the patient workspace. Approval is
onboarding into VozAvira — it is **not** government licensing,
accreditation, or professional verification, and registration references
are stored as unverified applicant-supplied strings.

---

## 1. Scope delivered

- **Shared contracts** (`packages/shared`): `OrganizationType` and
  `HospitalApplicationStatus` enums/labels, explicit application and
  lifecycle state machines, 11 new permissions (matrix 17 → 28) and 13 new
  error codes, strict Zod schemas for application create/update/submit/
  withdraw, admin review actions and lifecycle transitions, and the
  Phase 2.1 API types (incl. `ApproveApplicationResult`). No parallel
  authorization system; roles are unchanged.
- **Database**: one additive migration
  (`20270102000000_phase21_hospital_onboarding`; the Phase 1 migration is
  untouched) adding `HospitalApplication` (unique nullable
  `createdHospitalId`), immutable `HospitalApplicationEvent`
  (applicant message vs platform-only internal note),
  `HospitalApplicationRevision` snapshots, `HospitalLifecycleEvent`, and
  nullable/defaulted onboarding + lifecycle columns on `Hospital`
  (organization type, structured address, website, registration reference,
  `onboardingSource`, `approvedAt/By`, `statusChangedAt/By`,
  `lifecycleVersion`) plus `previousState/newState/reason` on `AuditLog`.
  Legacy hospitals/IDs/roles/audit rows are preserved (new fields null,
  `lifecycleVersion = 1`); organization names are not globally unique.
- **API**: applicant application CRUD with server-persisted drafts and
  ownership-scoped 404s; platform review workspace with live counts,
  server-side search/filter/sort/pagination; begin-review /
  request-changes / approve / reject with reasons and optimistic
  concurrency; transactional approval provisioning (claim →
  eligibility/duplicate checks → hospital + initial `HOSPITAL_ADMIN`
  membership → application APPROVED + lifecycle event + audit, all or
  nothing; idempotent replay); hospital directory filters
  (status/organization type); dedicated lifecycle transition endpoint
  (reason + confirmation version, reactivation eligibility, transactional
  audit); tenant-guard lifecycle semantics (SUSPENDED/DISABLED deny
  members per-request; platform admins get narrowed inspection/lifecycle
  permissions only). OpenAPI document extended.
- **Web**: public `/register-your-organization` entry (+ landing CTA);
  applicant dashboard and four-step form (server-persisted drafts,
  reviewer-message banner, withdraw, approved-workspace shortcut);
  platform applications queue + review page (revision snapshots, labelled
  internal notes) + hospital directory/detail with lifecycle dialogs +
  global lifecycle history; hospital profile organization identity rows
  and website field; restricted-organization UX (switch hospital /
  patient workspace).
- **Docs**: this report, `HOSPITAL_ONBOARDING.md`, `HOSPITAL_LIFECYCLE.md`,
  `DATABASE_SCHEMA.md`, `TENANT_ISOLATION.md`, `ROADMAP.md`, and Phase 2.1
  sections in `RBAC.md`, `API.md`, `SECURITY.md`, `TESTING.md`.

Out of scope (unchanged): department CRUD depth and general staff
invitations (Phase 2.2), doctor professional verification (2.3),
appointments/scheduling/queue/QR/payments/notifications/uploads/
prescriptions/AI, and hospital deletion. No external notifications are
sent in this phase; no review timelines are promised.

## 2. Verification evidence (local, executed during development)

| Gate | Result |
|---|---|
| Shared tests | 30/30 pass (state machines, schemas, permission invariants) |
| API unit + integration (Supertest, in-memory repo) | 98/98 pass (71 Phase 1 + 27 Phase 2.1: ownership, mass-assignment, version conflicts, internal-note secrecy, revision snapshots, provisioning races, audit/membership rollback, lifecycle restriction/reactivation/concurrency) |
| Migration proof (PGlite, embedded PostgreSQL) | Phase 1 suite still passes; additionally exercised locally: both migrations applied fresh, a Phase 1 legacy hospital inserted between them survives the upgrade with exact values (new columns null), application defaults and the unique `createdHospitalId` constraint enforced |
| Web component tests (RTL) | 47/47 pass (30 Phase 1 + 17 Phase 2.1) |
| Playwright listing | 68 listed (54 Phase 1 + 14 new Phase 2.1 journeys × 2 projects); execution on the PR's seeded staging tier |
| Typecheck (all workspaces, strict) | clean |
| Lint (ESLint, max-warnings=0) | clean (one unused import from the API commit removed) |
| Format check (Prettier) | clean |
| Production builds (API + web) | pass |
| Prisma `generate` | pass via dummy engines in the authoring sandbox (binary hosts unreachable); schema hand-authored to match the migration; real-engine proof is the CI `database` job (generate + migrate deploy + drift diff) — no local claim beyond that |

Notable test-caught fix: the shared `Dialog` effect depended on the
inline `onClose` identity, so parent re-renders on each keystroke stole
focus from controlled dialog fields and broke typing (all Phase 2.1
reason/message dialogs). The effect now depends only on `open` and reads
the callback via a ref; the regression is covered by the new component
tests typing full multi-character reasons.

Honest layering of concurrency evidence: API rollback/race proofs run
against the in-memory repository’s transaction emulation with failure
injection; exactly-one-hospital under concurrent approval against **real
PostgreSQL** is proven by the Playwright API journey on the seeded
staging tier. Neither layer is a substitute for the other.

## 3. CI verification (executed on the PR)

All seven jobs green on the PR head (run `53259673804` / e2e run
`53259669055`, PR #3):

- `database`: **pass** — real Prisma generate + `migrate deploy` on an
  empty PostgreSQL, `migrate diff` drift check, seed smoke, Prisma-over-TCP
  suite. This is the real-engine proof for the hand-authored migration.
- `e2e`: **pass** — 68 listed, 67 passed, 1 skipped, 0 failed (49.8s of
  test time). The single skip is the intentional Phase 1 mobile-project
  landing skip; every seeded workspace journey — including all 14 new
  Phase 2.1 onboarding/lifecycle executions across both projects, the
  suspension/reactivation cycle, the rejection path, and the API-level
  concurrent-approval check against real PostgreSQL — executed. Two
  earlier heads failed this job on e2e-only issues (a wrong post-approval
  navigation assumption, then a responsively-hidden mobile element
  assertion); both were fixed in the spec without touching product code
  or weakening assertions, and the fixes are in the commit history.
- `lint-format`, `typecheck`, `unit-tests`, `build`, `security`: **pass**.

Live Firebase projects were never touched (no credentials by design);
the emulator + CI path remains the verification substitute, exactly as
in Phase 1.

## 4. Security posture highlights

Server-side enforcement of every transition and permission (frontend
guards are supplementary); strict schemas reject mass assignment of
status/reviewer/version fields; applicants cannot read, edit, approve, or
even detect other users’ applications (404); internal notes never enter
applicant serializers and Firebase UIDs never enter Phase 2.1 serializers;
approval eligibility and duplicate-registration checks run inside the
provisioning transaction; suspension/disabling is re-evaluated per request
from the database (no claim freshness window); reactivation requires an
eligible ACTIVE hospital admin and never resurrects suspended/revoked
memberships; audit rows contain no secrets or clinical payloads. The
transactional-audit guarantee is scoped precisely (application
transitions, approval provisioning, lifecycle transitions) — draft
create/update and Phase 1 operations remain best-effort, as documented in
`docs/SECURITY.md`. No real patient data, no production database, and no
live Firebase project were touched.

## 5. Risks & follow-ups

1. **CI is the real-PostgreSQL proof.** Hand-authored migration SQL +
   sandbox dummy-engine generate means the `database` job’s fresh-apply
   and drift check are load-bearing; treat any drift failure as a release
   blocker, not a formality.
2. **E2E journeys are new and long.** The serial onboarding file depends
   on seeded emulator/API/DB exactly like Phase 1 workspaces; if it
   flakes, fix fixture isolation (unique-per-attempt data is already the
   convention) — never by skipping or weakening assertions.
3. **Two shared error codes are reserved, not yet thrown**
   (`APPLICATION_ACCESS_DENIED`, `APPLICATION_ALREADY_APPROVED`); behavior
   today is 404-for-non-owners and idempotent-200 approval. Documented in
   `docs/API.md`; revisit if product wants explicit codes.
4. **Route permission checks precede the tenant guard** on hospital
   routes (Phase 1 ordering, preserved): a caller whose only target
   membership is suspended may see generic `FORBIDDEN` rather than
   `MEMBERSHIP_INACTIVE`. Denial is unaffected; tests assert both.
5. Outstanding from Phase 1, unchanged: independent penetration test,
   legal/privacy review (DPDP), Firebase project hardening, MFA/App
   Check, shared rate-limit store before scale-out. **No real clinical
   data until those gates pass.**
6. Next phases per `docs/ROADMAP.md`: 2.2 departments + staff invitations,
   2.3 doctor professional verification, then scheduling/queue/payments/
   notifications/records.

## 5.1 Phase 2.1.1 independent acceptance audit (post-report addendum)

An independent audit (`docs/PHASE_2_1_1_AUDIT.md`) re-verified the
candidate head `6edbbfc` against `main` `b5b38df` (PR open/MERGEABLE,
CI run `53259965154` confirmed to belong to that head, diff scoped, no
secrets, Phase 1 tests untouched) and traced every Phase 2.1 requirement
to code, endpoints and executed tests. It found and fixed two real
defects, each reproduced before the fix:

- **F-1:** platform administrators could review/approve their *own*
  applications (no separation-of-duties check). Now all four review
  actions reject actor == applicant with `403 APPLICATION_ACCESS_DENIED`;
  a second platform admin positive-control test proves the flow still works.
- **F-3:** the applicant form kept a stale `expectedVersion` after submit,
  breaking same-session withdraw (found by the new withdrawal E2E
  journey). Submit/withdraw now track the server-returned version.

Plus F-2: withdrawal E2E journey added (the one requested journey
previously covered only at API level). Five accepted observations
(slug/registration races degrade to clean rollback + conflict; PG
rollback proof is in-memory injection + construction) are documented in
the audit. Updated totals: API **100/100**, web **48/48**, Playwright
**69 passed / 1 intentional skip / 0 failed** of 70 listed. CI run
`53262401057` on audit head `ba7a40d`: **7/7 jobs green** (this addendum's
docs-only head re-verified green on push).

## 6. Recommendation

**READY**: all seven CI jobs are green on the PR head with the seeded
e2e tier executing (67 passed / 1 intentional skip), including the
real-PostgreSQL migration/drift proof and concurrent-approval journey.
The PR is left open unmerged for independent acceptance review; do not
merge a red head, and keep all seven checks required in branch
protection. — VozAvira engineering.
