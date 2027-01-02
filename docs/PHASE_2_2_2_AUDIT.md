# VozAvira Phase 2.2.2 — Independent Acceptance Audit

**Scope.** Independent audit of PR #4 (Phase 2.2 — Department & Staff
Management) against the original Phase 2.2 requirements, on audited head
`cf167908cba9628632d19709351e5191acbcf4df` (base `main`
`58e7461c8b3071c01f971a86ebabbceeef2645b0`). Green CI alone was **not**
treated as acceptance: implementation, tests, migration SQL, and every
§1–§13 probe below were read and mapped independently. Four mandatory
gaps were found and fixed on the PR branch (no production-logic changes
except one CSS/accessibility fix in F-3):

| Commit | Contents |
|---|---|
| `1bdf82c` | F-1 seed typecheck inclusion, F-2 restore/decline rollback tests, F-4 E2E J18–J21, `.env.example` invitation vars |
| `5238bd5` | F-3 first overflow fix attempt (`min-w-0` flex chain) — necessary hygiene, not the root cause |
| `8de9de8`…`e2cad93` | J21 diagnostic instrumentation (removed again in `0b47c66`) |
| `0b47c66` | F-3 root-cause fix (staff table header `aria-label`) |

**Verdict: PASS (mergeable)** — all mandatory conditions verified on
final code head `0b47c66` (run `53300397886`, 7/7 jobs green, Playwright
111 passed / 1 skipped). This document was committed on top as a
docs-only change; its own CI run re-executes all seven gates on the
exact final head. Outstanding items are observations (O-*) and the
standing phase limitations in `docs/PHASE_2_2_REPORT.md` §5 — none
blocks merge. Phase 2.3 was not started.

---

## 1. Baseline, diff, migration, secrets — PASS

- PR #4: OPEN, MERGEABLE, base `main` @ `58e7461`, head audited
  `cf16790`, merge-base verified `58e7461`.
- Diff vs base: **77 files, +13,979 / −709**. Exactly one migration is
  added (`20270104000000_phase22_department_staff_management`); Phase 1
  and 2.1/2.1.1/2.1.2 migrations are byte-unchanged.
- Migration review: enum rename `INACTIVE → ARCHIVED`; normalized
  columns backfilled (`trim/collapse/lower`, codes upper) with
  `NOT NULL` after backfill; normalized unique indexes replace the
  case-sensitive name unique — legacy collisions fail index creation
  loudly (no silent merge/delete); `pendingKey` unique + CHECK
  `(status='PENDING') = (pendingKey IS NOT NULL)`; composite
  `(id, hospitalId)` FKs make cross-tenant assignment rows impossible;
  `REVOKED ⇒ revokedAt NOT NULL` CHECK. Schema ↔ migration correspondence
  spot-checked model-by-model; CI zero-drift gate passes.
- Secrets: added-line scan finds no production credential. The only
  literal password is the Phase 1 test-only constant
  `Password1` (`apps/web/tests/e2e/helpers.ts:10`) used against the
  local Firebase emulator with synthetic accounts. No `.env` file was
  accessed during this audit.

## 2. E2E journey traceability (original 17) — PASS after F-4 additions

The implementation-authored J-numbers do not line up 1:1 with the
original mandatory journeys (e.g. decline was filed as J17 inside the
invitations block), so traceability was rebuilt **by behaviour**, not
by number. Real Chromium (desktop + Pixel 5 projects) against the real
API + PostgreSQL + Firebase Auth emulator is the evidence tier.

| # | Original mandatory journey | Evidence | Verdict |
|---|---|---|---|
| 1 | Create department, see it listed ACTIVE w/ code | J1 | PASS |
| 2 | Edit department | J2 (incl. search) | PASS |
| 3 | Duplicate normalized name rejected | J3 (UI) + API name/code conflicts (integration) | PASS |
| 4 | Archive blocked while staff/pending invitations reference it | J4 + integration | PASS |
| 5 | Archive unused department + restore (non-destructive) | **was API/RTL-only → added J18** | PASS after F-4 |
| 6 | One-time fragment link; never re-rendered | J5 (post-reload DOM scan for raw token) | PASS |
| 7 | Invitee accepts (doctor): membership+profile+assignments; fragment stripped; link single-use | J6 + rollback positive control | PASS |
| 8 | Expired link → distinct expired state | J7 (test-DB aged fixture) | PASS |
| 9 | Wrong verified email cannot accept; rightful account still can | J8 | PASS |
| 10 | Doctor invitation without department rejected | J9 (UI pre-submit) + API 400 (`validateInvitationDepartments`) | PASS |
| 11 | Rotate kills old link; new link works | J10 | PASS |
| 12 | Revoke invitation kills link | J11 | PASS |
| 13 | Decline invitation; link then invalid | J17 | PASS |
| 14 | Suspend blocks workspace w/ explanation; reactivate restores | J12 | PASS |
| 15 | Revoke membership permanent; explains itself; no undo affordances | J13 | PASS |
| 16 | Reassign departments; removing doctor's last department blocked | J14 (UI pre-submit + API rule) | PASS |
| 17 | Cross-hospital isolation (UI + API) | J15 | PASS |
| 18 | Overview exposes the six counts and they move with activity | J16 | PASS |
| 19 | Unverified invitee → distinct verify-email state; attempt does not consume link | **was API/RTL-only → added J19** | PASS after F-4 |
| 20 | Already-signed-in (suspended mid-session) user reloading/direct-navigating sees restricted state, no department data | **was fresh-login only (J12) → added J20** | PASS after F-4 |
| 21 | Hospital admin pages usable at mobile width (no horizontal page overflow) | **missing → added J21; found F-3 defect** | PASS after fix |

No renaming-to-claim-coverage: J18–J21 are new tests with new
assertions (persisted API end-state in J18; unconsumed-link proof in
J19; same-session reload in J20; layout measurement in J21). No
existing assertion was changed or weakened by this audit.

## 3. Departments — PASS (1 observation)

Create/edit are version-claimed (`updateMany … version = expected`,
audit in same tx); archived departments reject edits. Archive locks the
row, then blocks on ACTIVE/SUSPENDED assignments or unexpired PENDING
invitations with a specific `DEPARTMENT_IN_USE` message; restore is the
validated inverse. Normalized name/code uniqueness maps P2002 to the
specific 409 codes by re-checking committed state (no generic
`CONFLICT` leak). List supports search/status/pagination with meta;
no DELETE route exists anywhere (archive is the only retirement path).

- **O-1 (observation, non-blocking):** list search matches name /
  normalizedName only — not `code`. This matches the shipped UI
  placeholder ("Search by name…") and docs, so it is internally
  consistent; code-search would be a small additive enhancement.

## 4. Invitation security — PASS (1 observation)

256-bit CSPRNG token (base64url, 43 chars); only its SHA-256 digest is
persisted (unique index); `pendingKey` uniqueness is the duplicate-
pending arbiter (DB-enforced, not check-then-insert). Transport is
fragment-only (`/staff/invitation#token=…`); the accept page captures
it to memory and `history.replaceState`-strips it immediately; token
exists only in POST bodies server-side (strict token-only Zod schemas
reject smuggled identity/role fields). Accept/decline bind to the
caller's Firebase-verified email (re-checked in tx); preview is
intentionally minimal (hospital/role/departments/expiry) for a link
holder, acceptance enforces the match. Single-use claim
(`updateMany status=PENDING AND tokenDigest=…` count must be 1, under
`FOR UPDATE` invitation lock); rotation replaces digest + bumps
`tokenVersion`/`version`; expiry is time-checked on every path and
swept persistently on list/create. The inviting admin's authority and
hospital status are re-validated transactionally at acceptance;
attempts rejected for eligibility leave the token usable. Serializers
never expose `tokenDigest`/`pendingKey`; services log IDs only and the
pino redactor covers `*.token` (asserted by log-capture tests).

- **O-2 (observation):** `GET …/staff-invitations/:id` does not sweep
  an overdue PENDING row to EXPIRED before responding (list/create do;
  all token paths time-check). Display-only inconsistency; the pending
  slot frees on the next sweep. Fix opportunistically later.

## 5. Membership & role authorization — PASS

Granular permissions (matrix 28 → 43) are granted only to
`HOSPITAL_ADMIN` for create/update/archive/restore/history, staff
manage/suspend/reactivate/revoke/history, invitations
read/create/rotate/revoke; the tenant guard re-resolves an **ACTIVE**
membership of the required role in the URL hospital on every request
(URL hospitalId is untrusted). In-tx `assertStaffManageable` rejects
administrator memberships and self-modification with
`STAFF_ROLE_NOT_MANAGEABLE`. State machine: ACTIVE ⇄ SUSPENDED,
ACTIVE/SUSPENDED → REVOKED, REVOKED terminal; reactivate additionally
requires an ACTIVE user account. Suspension is tenant-local (patient
workspace and other hospitals unaffected — tenant middleware re-checks
per request, so existing bearer tokens lose access immediately;
proven in the restricted-workspace integration suite). Doctor profile
created on acceptance is `UNVERIFIED`; UI states membership ≠
credential verification. Assignments enforce doctor ≥ 1 department and
reject cross-tenant/archived departments (also DB-impossible via
composite FKs).

## 6. Restricted-workspace behaviour — PASS (documented mechanism)

Server side is immediate and total for hospital-scoped routes
(`MEMBERSHIP_INACTIVE`; permission checks run first per Phase 1
ordering, so suspended callers may see generic `FORBIDDEN` on some
routes — denial either way, documented in the report §5.6). Client
side: doctor/receptionist shells admit any-status memberships **for
display only**; the overview derives the restricted state from the
profile's membership list and, crucially, disables its doctor-profile
and own-membership queries when no ACTIVE membership exists (no fetches
behind the explanation; RTL-verified). React Query is in-memory only
(no persisted cache); `staleTime 30s`, `refetchOnWindowFocus: false`.
Convergence after a mid-session suspension therefore happens on
reload / re-authentication / profile refresh — there is no push
channel in this phase. J20 now proves the reload path in-session;
J12/J13 prove the fresh-login paths.

## 7. Web flows — PASS

Departments: debounced search, status filter, pagination controls,
create/edit dialogs with server-error surfacing, archive/restore via
reason+confirmation dialogs, audited history dialog. Staff: directory
filters (search/role/status/department), detail with assignment
management (doctor ≥1 pre-submit guard + API rule) and lifecycle
dialogs (reason ≥ 10 chars + explicit confirmation, enforced in UI and
Zod). Invitations: create dialog → one-time link panel; rotate/revoke
cards with reason+confirmation; history. Acceptance page: distinct
incomplete / sign-in / unverified / expired / invalid / mismatch /
declined states; token in memory only. All sensitive actions surface
the server's specific error in-dialog (`role="alert"`).

## 8. Concurrency — PASS

Lock ordering is consistent (invitation row → membership row →
department rows in sorted order; archive locks only its department;
acceptance locks the invitation then relies on FK share-locks +
pending-count guards). Every multi-step mutation pairs a
`SELECT … FOR UPDATE` row lock (re-read after lock) with an atomic
version/status claim, so the loser observes committed state.
`postgresPhase22Concurrency.test.ts` (17 tests) races the production
services pairwise — double-accept, accept-vs-decline/rotate/revoke/
suspension/inviter-loss/archive, duplicate creates, archive-vs-assign,
archive-vs-invite-create, dual-role concurrent accepts, double
suspend, suspend-vs-revoke, double rotate, stale versions, expired
tokens — each asserting one winner and a consistent persisted state.
No privilege-escalation path found: granted role always comes from the
invitation row.

## 9. Rollback mapping (real PostgreSQL) — PASS after F-2

`postgresPhase22Rollback.test.ts` injects deterministic trigger
failures at individual write steps (test-only DB triggers, no
production failure-injection surface) and asserts persisted state.
Boundary map after this audit's additions (18 tests = 1 positive
control + 17 failures):

| Operation (writes) | Failure injected | Test |
|---|---|---|
| Department create (row+audit) | AuditLog INSERT | ✓ |
| Department update (claim+audit) | AuditLog INSERT | ✓ |
| Department archive (claim+audit) | AuditLog INSERT | ✓ |
| Department restore (claim+audit) | AuditLog INSERT | **F-2 added** |
| Invitation create (invitation+joins+audit) | AuditLog INSERT | ✓ |
| Invitation rotate (update+audit) | AuditLog INSERT | ✓ |
| Invitation revoke (update+audit) | AuditLog INSERT | ✓ |
| Invitation decline (claim+audit) | AuditLog INSERT | **F-2 added** |
| Accept (membership insert) | HospitalMembership INSERT | ✓ |
| Accept (assignment joins) | (positive control + audit-fail covers join rollback) | ✓ |
| Accept (doctor profile init) | DoctorProfile INSERT | ✓ |
| Accept (invitation claim) | invitation UPDATE | ✓ |
| Accept (audit) | AuditLog INSERT | ✓ |
| Assign departments (delete+insert+audit) | AuditLog INSERT; join INSERT | ✓ |
| Suspend / reactivate / revoke (claim+audit) | AuditLog INSERT ×3 | ✓ |

The pre-audit suite missed restore and decline (the report's §3.1
prose also mislabelled one scenario as "membership-event creation");
both now mirror the archive/revoke patterns exactly, including a
"still usable afterwards" proof for decline.

## 10. Upgrade migration & seed — PASS after F-1

`postgresPhase22Upgrade.test.ts` (10 tests) migrates a populated
2.1.2 database (legacy INACTIVE departments, messy-whitespace names,
doctor profile, application/event, lifecycle event, audit rows) and
asserts identifier/value/relationship preservation, normalization
backfill, lifecycle defaults, composite-FK rejection, `pendingKey`
CHECK sync, loud collision failure in a separate database, and exact
zero-drift vs `schema.prisma`. Fresh-install `migrate deploy` + drift
gate also run in the `database` job.

**F-1:** `apps/api/prisma/seed.ts` sat outside every tsconfig
`include` (`src`-only build config; test config also excluded it), so
the exact class of breakage that failed CI in Phase 2.2.1 (seed using
the removed `hospitalId_name` unique) was invisible to the typechecker.
Fix: `prisma/seed.ts` is now included in `apps/api/tsconfig.test.json`,
which the CI `typecheck` job runs on every push — a schema-incompatible
seed edit now fails compilation. The seed itself contains no
`any`/unchecked casts (only `as const` role literals) and the build
config remains `src`-only. Regression protection verified: the CI
typecheck job is green with the inclusion, and seed runtime smoke
passes in the `database` job.

## 11. UI / mobile / accessibility — PASS after F-3

Dialogs are `role="dialog"` + `aria-modal` with labelled fields
(every E2E/RTL interaction is by accessible name); visible focus
styles and reduced-motion handling are global. Tables sit in
`overflow-x-auto` wrappers inside `overflow-hidden` cards.

**F-3 (genuine defect, found by new J21):** at 375px,
`/hospital/staff` measured `scrollWidth 794`. Root cause was **not**
the table's `min-width` (an early `min-w-0` flex-chain fix changed
nothing): the "Open" column header used Tailwind's `sr-only` span
inside the last `<th>` of the wide table. `sr-only` is
`position:absolute` with no offsets, so the span's static position was
at the table's right edge (~794px); with no positioned ancestor its
containing block is the initial containing block, so the intermediate
`overflow-x-auto`/`overflow-hidden` ancestors do **not** clip its
scrollable overflow — it propagated directly to the document.
Fix: the header cell now carries `aria-label="Open"` (identical
accessible name, no absolutely-positioned descendant). The `min-w-0`
chain on `<main>`/table Cards is retained as correct flex hygiene.
The responsive spec covers landing/auth at 8 widths; J21 now covers
the three Phase 2.2 admin pages at 375px **after data load**
(network-idle wait added after diagnostics showed the first version
could measure the loading skeleton).

- **O-3:** no automated axe scan in CI; accessibility evidence is
  label/role-based RTL + Playwright practice plus the fix above.

## 12. Same-transaction audit & privacy — PASS

Every Phase 2.2 mutation writes its `AuditLog` row via `auditInTx`
inside the business transaction (the Phase 2.1 best-effort `writeAudit`
path is not used); reasons are persisted for lifecycle/invitation
actions; history endpoints are permission- + tenant-guarded and
hospital-scoped. Serializers expose internal UUIDs only — no Firebase
UIDs, digests, pendingKeys, or internal notes (staff list test asserts
`firebaseUid` absence; invitation tests assert digest/pendingKey/token
absence in every admin/invitee response). Query surfaces are
hospital-scoped by explicit predicates plus composite FKs.

## 13. Rate limits & test integrity — PASS (2 observations)

Production defaults unchanged: global `300/min`, invitation surfaces
`60/min` per IP (`apps/api/src/config/env.ts`); CI raises both to
100000 **only** in the throwaway E2E job's environment (workflow env,
with an explanatory comment) — production code/defaults untouched.
Limiter covers create/rotate/preview/accept/decline; revoke is
admin-only + tenant-guarded and carries no limiter (**O-4**,
accepted: no token-guessing surface; revisit in 2.4 hardening).
`E2E_REQUIRE_SEED=1` preserved — a seed failure fails the CI run;
wholesale skips occur only on unseeded local runs. The J7 fixture-age
helper skips only when `DATABASE_URL` is absent (always present in
CI). No `.fixme`, no unjustified skips, no assertion was weakened by
this audit; failure retries are Playwright's default single retry with
trace capture.

- **O-5:** J15 accepts `403|404` for cross-tenant API reads although
  the implementation deterministically returns 403
  (`MEMBERSHIP_REQUIRED`). The tolerance is harmless (tenant
  indistinguishability) but looser than the implementation; tightening
  to exact 403 is a safe future cleanup, left untouched here to keep
  the audited evidence chain clean.

---

## Verification evidence (executed)

| Gate | Result |
|---|---|
| CI run `53300397886` @ `0b47c66` | **7/7 jobs success** (builds, typecheck incl. seed, lint/format, dependency audit, unit+integration 120, database incl. 70 real-PG tests, E2E) |
| Playwright | **112 listed = 111 passed + 1 skipped** (intentional landing skip), 0 failed — J1–J21 × 2 projects |
| Real PostgreSQL | 70 tests: prisma.integration 4, Phase 2.1 rollback 15 / upgrade 6, Phase 2.2 rollback **18** / concurrency 17 / upgrade 10 |
| Local (authoring sandbox) | shared 41, API 120, web RTL 64 pass; web typecheck (src+tests) clean; api typecheck clean except sandbox stub-Prisma artifacts in `prismaRepository.ts` (real client verified in CI) |

Defect iterations during this audit (all fixed without weakening
assertions): `53297117110` @ `1bdf82c` — 6/7 green, E2E 110 passed /
1 failed (J21 mobile overflow, F-3 found); `53297785607` @ `5238bd5` —
J21 failed in both projects post-load (diagnostics added);
`53298339585`/`53298892313`/`53299372102`/`53299819600` — diagnostic
runs isolating the `sr-only` span at the scrollWidth edge;
`53300397886` @ `0b47c66` — all green.

**Recommendation: APPROVE Phase 2.2 for merge** via normal merge
commit. Standing limitations from `docs/PHASE_2_2_REPORT.md` §5 are
unchanged and reiterated: live Firebase/Google OAuth unverified,
penetration test and legal/privacy review pending, no production
healthcare readiness claim, no delivery channel for invitation links,
revocation is one-way in this phase.
