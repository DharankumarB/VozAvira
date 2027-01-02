# VozAvira roadmap

Shipped phases implement production-shaped foundations incrementally.
Anything not listed as shipped is **not** implemented, however polished
surrounding UI may look — future-phase screens render honest empty states.

## Phase 1 — Foundation (shipped)

Monorepo, shared contracts, Firebase Auth + backend sync, five role
workspaces, hospital/member provisioning primitives, departments read/write
scaffolding kept minimal, platform admin overview/users/audit/health,
strict validation/security hardening, seeded demo environment, and the
seven-job CI pipeline with Playwright staging journeys. See
docs/PHASE1_REPORT.md.

## Phase 1.2 — Correction pass (shipped)

Fixed the silently-skipping e2e tier (project-ID alignment,
`E2E_REQUIRE_SEED=1`, genuine emulator verification), production emulator
rejection, and audit/e2e documentation accuracy.

## Phase 2.1 — Hospital onboarding & lifecycle (this phase)

- Application-based hospital onboarding (`HospitalApplication` workflow):
  server-persisted drafts, applicant dashboard, platform review workspace
  (search/filter/pagination/live counts), begin-review / request-changes /
  approve / reject with reasoned, versioned, audited transitions.
- Transactional provisioning on approval: hospital + initial hospital
  admin + lifecycle/audit records in one PostgreSQL transaction,
  idempotent under retries and concurrency.
- Organization lifecycle: ACTIVE/SUSPENDED/DISABLED transitions with
  reason + confirmation + version checks, immediate server-side
  restriction, reactivation eligibility, full lifecycle history.
- Frontend: public entry + landing CTA, multi-step applicant form,
  platform review/directory/detail screens, restricted-organization UX.

Explicitly **not** approval-as-accreditation: approval onboards an
organization into VozAvira; it does not verify government licensing or
professional credentials.

## Phase 2.2 — Organization administration depth (this phase)

Department CRUD hardening (archive/restore lifecycle), staff directory
and department assignment management, email-bound one-time doctor/
receptionist invitations with acceptance flows, and membership
lifecycle (suspend/reactivate/revoke). Phase 2.1 provisions only the
initial hospital admin; Phase 2.2 covers everyone else. See
`docs/PHASE_2_2_REPORT.md`. Merge is gated on the PR's CI (real-
PostgreSQL suites + seeded e2e journeys J1–J21).

## D0 — Vercel deployment compatibility (this phase)

Repository preparation for two Vercel projects (frontend/backend) on Neon
PostgreSQL + Firebase Auth: serverless Express entry + shared bootstrap,
committed `vercel.json` for both projects, pooled/direct Neon connection
model (`directUrl`, no new migration), deployment security/runbook docs, and
D0 regression tests. Nothing deployed; live provisioning is gated:
**D1** Neon + Firebase staging setup, **D2** first deploys + smoke
verification. See `docs/D0_DEPLOYMENT_COMPATIBILITY_REPORT.md`.

## Phase 2.3 — Professional verification (planned)

Doctor credential submission and platform verification workflow — kept
separate from hospital onboarding approval.

## Later phases (planned, unscheduled)

Appointments, availability schedules, queue management, QR-based
check-in, payments/billing, external notifications (email/SMS/WhatsApp),
document/record uploads, prescriptions, and AI-assisted features — each
with its own isolation, audit and privacy review before clinical data is
ever admitted. Independent penetration testing, legal/privacy review, and
any compliance certification remain outstanding gates before real patient
data; nothing in Phases 1–2.2 claims production readiness with real
clinical data.
