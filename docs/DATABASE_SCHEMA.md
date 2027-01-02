# Database schema

Phase 1 baseline: `apps/api/prisma/migrations/20270101000000_init` (never
edited after release). Phase 2.1 adds exactly one forward, additive
migration: `20270102000000_phase21_hospital_onboarding`. All new columns on
existing tables are nullable or defaulted, so Phase 1 rows, IDs, roles and
audit history are preserved verbatim (verified by applying both migrations
in sequence with a legacy row inserted between them).

## New enums

- `OrganizationType`: `GENERAL_HOSPITAL`, `SPECIALTY_HOSPITAL`,
  `MULTISPECIALTY_HOSPITAL`, `INDEPENDENT_CLINIC`, `DENTAL_CLINIC`,
  `EYE_CARE_CENTER`, `DIAGNOSTIC_CENTER`, `OTHER`.
- `HospitalApplicationStatus`: `DRAFT`, `SUBMITTED`, `UNDER_REVIEW`,
  `CHANGES_REQUESTED`, `APPROVED`, `REJECTED`, `WITHDRAWN`.

`HospitalStatus` is unchanged (`ONBOARDING`, `ACTIVE`, `SUSPENDED`,
`DISABLED`); lifecycle transitions reuse it (see docs/HOSPITAL_LIFECYCLE.md).

## New models

### HospitalApplication

One row per onboarding application (applicants may hold several).
Organization/contact/address fields mirror the application form
(name, type + `otherTypeDescription`, contact person/email/phone,
structured address lines, city, stateRegion, postalCode, country,
timeZone, website, registrationReference, description). Workflow fields:
`status` (default `DRAFT`), `version` (default 1, optimistic concurrency),
`applicantId`, `reviewerId`, `submittedAt`, `reviewedAt`,
`createdHospitalId` (**unique, nullable** — an application provisions at
most one hospital; a hospital may be linked from at most one application),
timestamps. Indexed by (applicantId, createdAt), (status, submittedAt),
(status, createdAt) and reviewerId.

### HospitalApplicationEvent

Immutable transition log: `previousStatus` (nullable for creation),
`newStatus`, `actorId`, applicant-visible `message`, platform-only
`internalNote`, resulting `version`, `correlationId`. No update/delete
endpoints exist. The applicant serializer never selects `internalNote` or
actor internals beyond what the API contract specifies.

### HospitalApplicationRevision

Submission snapshots (`revisionNumber` unique per application): the full
submitted payload plus `submittedAt`. A new revision is stored on every
submission, preserving exactly what was reviewed even after later edits.

### HospitalLifecycleEvent

Organization lifecycle log: `hospitalId`, `previousStatus`, `newStatus`,
`actorId`, `reason`, `correlationId`. Written in the same transaction as
the status change and its audit record.

## Extended models

### Hospital (all nullable/defaulted — legacy rows unaffected)

- `organizationType`, `otherTypeDescription`
- `addressLine1`, `addressLine2`, `city`, `stateRegion`, `postalCode`,
  `country` (structured address alongside Phase 1’s free-text `address`)
- `website`, `registrationReference` (stored as supplied; **unverified** —
  nothing treats it as licensing/accreditation evidence; `@unique` since
  migration `20270103000000` so concurrent approvals cannot both commit
  the same reference — PostgreSQL still allows multiple NULLs),
  `description`
- `onboardingSource` (e.g. `APPLICATION` for Phase 2.1 provisioning,
  `LEGACY_SEED` for seeded Phase 1 hospitals; null otherwise)
- `approvedAt`, `approvedById`
- `statusChangedAt`, `statusChangedById`
- `lifecycleVersion` (default 1; incremented by every lifecycle transition
  and used as the optimistic-concurrency token)

Seeds: the two Phase 1 seed hospitals receive `organizationType` +
`onboardingSource: 'LEGACY_SEED'`; no other seed fields are fabricated.
Organization **names are not globally unique** (no unique constraint);
`slug` remains unique and is de-duplicated at provisioning time.

### AuditLog (nullable additions)

- `previousState`, `newState`, `reason` — populated by the Phase 2.1
  transactional audit writes (approval, application transitions, lifecycle
  transitions). Phase 1 audit rows keep nulls; the AuditLog remains
  append-only (no update/delete endpoints).

## Integrity guarantees

- Foreign keys: application → applicant/reviewer users; application →
  created hospital (unique); events/revisions → application; lifecycle
  events → hospital/user; hospital `approvedById`/`statusChangedById` →
  user.
- Version columns (`HospitalApplication.version`,
  `Hospital.lifecycleVersion`) guard every mutating transition; services
  claim rows with conditional updates (`status + version` predicates) so
  concurrent writers cannot both succeed.
- Approval/lifecycle writes happen inside single Prisma transactions
  including their audit rows; draft creation/updates and Phase 1
  operations keep the existing best-effort audit pattern (see
  docs/SECURITY.md for the precise scope).

## Migration verification

CI (`database` job) applies all migrations to a fresh PostgreSQL database
and runs a drift check (`prisma migrate diff` against the schema). The
Phase 1 → 2.1 upgrade path preserves legacy hospitals with the new columns
null and `lifecycleVersion = 1` — proven against real PostgreSQL by
`postgresPhase21Upgrade.test.ts` in the CI `database` job (Phase 1
migration → synthetic legacy fixtures → 2.1/2.1.2 migrations → preservation
+ Prisma-compat + drift assertions).

## Phase 2.2 additions (department & staff management)

Migration `20270104000000_phase22_department_staff_management` is
forward-only and additive apart from the `DepartmentStatus` value
rename below; the Phase 1 and 2.1 migrations are untouched.

### Enums

- `DepartmentStatus`: `ACTIVE | ARCHIVED` (`INACTIVE` renamed to
  `ARCHIVED`; legacy rows keep their meaning as archived departments).
- `StaffInvitationStatus`: `PENDING | ACCEPTED | DECLINED | REVOKED | EXPIRED`.

### Extended models

#### Department

- `normalizedName` (NOT NULL after backfill): trimmed,
  whitespace-collapsed, lowercased name; unique per hospital.
- `code` / `normalizedCode` (nullable): display code and its
  trimmed/uppercased form; normalized value unique per hospital when
  present (PostgreSQL unique indexes still allow multiple NULLs).
- `location`, `version` (default 1, optimistic concurrency),
  `createdById`, `archivedAt`, `archivedById`.
- Indexes: `(id, hospitalId)` unique (composite-FK parent),
  `(hospitalId, normalizedName)` unique,
  `(hospitalId, normalizedCode)` unique,
  `(hospitalId, createdAt)`.

#### HospitalMembership

- `lifecycleVersion` (default 1), `suspendedAt`, `suspendedById`,
  `revokedAt`, `revokedById`. CHECK constraints keep lifecycle
  timestamps consistent with `status`. Memberships are revoked, never
  deleted, in Phase 2.2.

### New models

#### HospitalStaffInvitation

- `hospitalId`, `invitedEmail`, `normalizedEmail` (trim/lowercase),
  `role` (`DOCTOR | RECEPTIONIST`), `status`, `tokenDigest`
  (SHA-256, unique — raw tokens are never stored), `tokenVersion`.
- `pendingKey`: persisted uniqueness value
  `hospitalId|normalizedEmail|role`, unique, non-NULL exactly while
  `PENDING` (CHECK-enforced; terminal transitions release it in the
  same statement). The persisted-column design is required because
  time-dependent predicates cannot be expressed in partial unique
  indexes.
- `expiresAt`, `invitedById`, `acceptedById`, `acceptedAt`,
  `acceptedMembershipId` (unique), `declinedAt`, `revokedAt`,
  `revokedById`, `version`.

#### MembershipDepartment / InvitationDepartment

Join tables (`membershipId|invitationId`, `departmentId`,
`hospitalId`) with pair-uniqueness and **composite foreign keys**
`(departmentId, hospitalId)` and `(membershipId|invitationId,
hospitalId)` referencing the parents' `(id, hospitalId)` unique keys.
Cross-tenant join rows are therefore impossible at the database
level, not merely prevented by application checks.

### Migration behavior on legacy data

`normalizedName`/`normalizedCode` are backfilled from display values.
No deduplication is attempted: if legacy rows collide under the
normalized uniqueness rules, unique-index creation fails the
migration loudly with the offending keys; resolve manually and
re-run.

### Phase 2.2 migration verification

The PGlite suite (`tests/db/migration.test.ts`, 11 tests) applies all
migrations chunk-by-chunk (the same statement splitting the
PostgreSQL acceptance harness uses), proves the enum rename and
normalized backfill on legacy rows, the loud collision failure,
`pendingKey` uniqueness/CHECK sync, and composite-FK tenant
isolation. The CI `database` job remains the authoritative
real-engine proof (`migrate deploy` + drift diff on the PR head).
