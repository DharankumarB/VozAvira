# Staff management (Phase 2.2)

The hospital-admin staff directory: every membership of the hospital
with role, status, department assignments and doctor verification
status, plus department assignment management and the membership
lifecycle (see `docs/MEMBERSHIP_LIFECYCLE.md`).

## Directory & detail

- `GET /hospitals/:hospitalId/staff` (`hospital.staff.read`) —
  paginated; filters: `search` (name/email), `role`, `status`,
  `departmentId`. Hospital-admin memberships are included read-only.
- `GET /hospitals/:hospitalId/staff/:membershipId` — full record with
  departments, lifecycle timestamps and actor trails.
- `GET /hospitals/:hospitalId/staff/summary` — counts for the overview
  cards (active/archived departments, active doctors/receptionists,
  suspended memberships, unexpired pending invitations). Pending
  invitations are **not** staff and are never counted as such.
- `GET /hospitals/:hospitalId/staff/:membershipId/history`
  (`hospital.staff.history.read`) — audit rows for the membership.

Serializers expose business fields only — never Firebase UIDs, token
digests, or other identity internals.

## Verification is not membership

Doctors carry a separate `verificationStatus` (`UNVERIFIED` until the
Phase 2.3 credential workflow exists). Accepting an invitation creates
an **ACTIVE membership** and an **UNVERIFIED** doctor profile. The UI
always renders the two distinctly ("Membership: Active" vs
"Verification: UNVERIFIED"); activation must never be read as
professional verification.

## Department assignment

`PUT /hospitals/:hospitalId/staff/:membershipId/departments`
(`hospital.staff.departments.manage`, body `{ departmentIds,
expectedVersion }`):

- Replaces the assignment set transactionally (delete + insert +
  version claim + audit, all or nothing) and bumps `lifecycleVersion`
  so it composes with lifecycle transitions under one version space.
- **Doctors must keep ≥ 1 department** (`VALIDATION_FAILED` otherwise);
  receptionists may have zero.
- Archived departments and departments of other hospitals are rejected
  (`DEPARTMENT_ARCHIVED` / `CROSS_TENANT_ASSIGNMENT`); the composite
  foreign keys make cross-tenant join rows impossible at the database
  level (see `docs/DATABASE_SCHEMA.md`).
- Hospital-admin memberships cannot be reassigned here
  (`STAFF_ROLE_NOT_MANAGEABLE`) — use operator provisioning paths.
- Suspended members keep their assignments (they are retained, not
  deleted, and reappear on reactivation); assigning to a suspended
  member is allowed, assigning to a revoked member is not
  (`MEMBERSHIP_REVOKED`).

## Own membership (staff self-view)

`GET /hospitals/:hospitalId/my-membership` — any member (no admin
permission) reads their own membership: role, status, departments,
verification status. Backs the doctor/receptionist workspace
affiliation cards and the suspended/revoked restricted states.
Tenant-scoped; other users' records are never exposed here.

## Web

- `/hospital/staff` — searchable/filterable directory (also powers the
  legacy `/hospital/doctors` and `/hospital/receptionists` role
  presets, which are the same directory pre-filtered by role).
- `/hospital/staff/:membershipId` — detail, Manage departments dialog,
  suspend/reactivate/revoke dialogs (≥10-character reason + explicit
  confirmation checkbox), invitation history by email, membership
  audit history.
- Hospital overview StatCards deep-link into filtered views
  (e.g. suspended memberships, pending invitations).

## Audit actions

`hospital.staff.departments.assign`, `hospital.staff.suspend`,
`hospital.staff.reactivate`, `hospital.staff.revoke` — each written in
the same transaction as the change it describes, with previous/new
state and the operator's reason.
