# Roles, permissions and provisioning

## Role model

A user's **effective roles** are always computed server-side:

- `PATIENT` — baseline for every synced user (public registration creates
  exactly this, nothing more).
- Platform assignments (`PlatformRoleAssignment` rows): currently
  `PLATFORM_ADMIN`.
- Hospital memberships (`HospitalMembership` rows, one per hospital):
  `DOCTOR`, `RECEPTIONIST`, or `HOSPITAL_ADMIN`.

No endpoint accepts a role from the client as authority. Registration, sync,
and every profile/preferences PATCH use strict schemas that reject
`role`/`status`/`hospitalId`-style fields with `400 VALIDATION_FAILED`.
`PRIVILEGED_ROLES` (`DOCTOR`, `RECEPTIONIST`, `HOSPITAL_ADMIN`,
`PLATFORM_ADMIN`) can never be self-assigned.

## Permission matrix (single source of truth: `packages/shared/src/permissions.ts`)

| Permission                        | PATIENT | DOCTOR | RECEPTIONIST | HOSPITAL_ADMIN | PLATFORM_ADMIN |
| --------------------------------- | :-----: | :----: | :----------: | :------------: | :------------: |
| `profile.read` / `profile.update` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `preferences.read` / `.update`    | ✓ | ✓ | ✓ | ✓ | ✓ |
| `hospital.read.own`               |   | ✓ | ✓ | ✓ |   |
| `hospital.update.own`             |   |   |   | ✓ |   |
| `hospital.staff.read.own`         |   |   |   | ✓ |   |
| `hospital.departments.read.own`   |   | ✓ | ✓ | ✓ |   |
| `hospital.departments.write.own`  |   |   |   | ✓ |   |
| `hospital.memberships.provision`  |   |   |   | ✓ | ✓ |
| `doctor.profile.read.own`         |   | ✓ |   |   |   |
| `doctor.profile.update.own`       |   | ✓ |   |   |   |
| `platform.hospitals.read`         |   |   |   |   | ✓ |
| `platform.hospitals.write`        |   |   |   |   | ✓ |
| `platform.users.read`             |   |   |   |   | ✓ |
| `platform.audit.read`             |   |   |   |   | ✓ |
| `platform.overview.read`          |   |   |   |   | ✓ |

Notes:

- Permissions suffixed `.own` additionally require an `ACTIVE` membership in
  the target hospital (tenant middleware), checked per request.
- `PLATFORM_ADMIN` intentionally lacks clinical and hospital-operating
  permissions: the role is operational (directories, provisioning, audit,
  health), not a licence to read or change hospital/clinical data. Its
  `hospital.memberships.provision` grant is likewise membership-scoped and
  audited, and it can never grant `PLATFORM_ADMIN` itself.
- The web app uses this same matrix for navigation/guards as a UX aid only;
  the API re-checks every request (`requirePermission`).

## Account and hospital statuses

- Account `ACTIVE` — normal. `SUSPENDED` — personal surfaces (profile,
  preferences) keep working; hospital surfaces return `ACCOUNT_SUSPENDED`.
  `DISABLED` — only `GET /auth/me` works (so the client can show the
  account-disabled page); everything else returns `ACCOUNT_DISABLED`.
  Unverified emails are gated by `EMAIL_NOT_VERIFIED` on workspace routes.
- Hospital `ACTIVE` — normal. `SUSPENDED` / `DISABLED` (Phase 2.1) —
  ordinary members are denied *all* hospital-scoped surfaces
  (`HOSPITAL_SUSPENDED` / `HOSPITAL_DISABLED`); management happens only via
  the dedicated platform lifecycle endpoints. See
  docs/HOSPITAL_LIFECYCLE.md and docs/TENANT_ISOLATION.md.

## Granting roles (operator runbooks)

1. **First platform admin** — `npm run bootstrap:admin`
   (`apps/api/src/scripts/bootstrapPlatformAdmin.ts`). Run it once per
   environment with the target user already synced (they sign in once first)
   and `BOOTSTRAP_ADMIN_FIREBASE_UID` set to their Firebase UID; the script
   resolves users by UID, not email. The grant is audited. There is
   intentionally no API for this.
2. **Hospital memberships** — a hospital admin (or platform admin) calls
   `POST /api/v1/hospitals/:hospitalId/memberships` with
   `{ email, role }` where role ∈ `DOCTOR | RECEPTIONIST | HOSPITAL_ADMIN`.
   The target must already exist as a synced user (they register first as a
   patient). Membership creation is transactional — for `DOCTOR` it atomically
   creates an `UNVERIFIED` `DoctorProfile` — and the operation is audited
   (best-effort: audit-write failures are logged, not rolled back).
   CLI equivalent: `npm run provision:staff --workspace=@vozavira/api`.
3. **Doctor verification** — Phase 1 has no verification endpoint at all;
   `verificationStatus` stays `UNVERIFIED` and can only be changed by direct,
   audited operator action in a future phase. Doctors can edit their display
   fields but never their status (strict PATCH schema + test coverage).

Revoking access = set membership/account status (operator DB action in
Phase 1; admin UIs for status changes are a later phase). Every grant/change
path above attempts to write an `AuditLog` row.


## Phase 2.1 additions (onboarding & lifecycle)

New permissions (single source of truth remains
`packages/shared/src/permissions.ts`; matrix grew 17 → 28 permissions):

| Permission | Granted to | Purpose |
|---|---|---|
| `hospital.application.create` | PATIENT baseline (every verified user) | start an onboarding application |
| `hospital.application.readOwn` | PATIENT baseline | list/read own applications |
| `hospital.application.updateOwn` | PATIENT baseline | edit own draft / changes-requested application |
| `hospital.application.submitOwn` | PATIENT baseline | submit own application |
| `hospital.application.withdrawOwn` | PATIENT baseline | withdraw own application |
| `platform.hospitalApplications.read` | PLATFORM_ADMIN | review queue, filters, stats |
| `platform.hospitalApplications.review` | PLATFORM_ADMIN | begin review / request changes |
| `platform.hospitalApplications.approve` | PLATFORM_ADMIN | transactional provisioning |
| `platform.hospitalApplications.reject` | PLATFORM_ADMIN | reasoned rejection |
| `platform.hospitals.lifecycle.read` | PLATFORM_ADMIN | hospital detail + lifecycle history |
| `platform.hospitals.lifecycle.manage` | PLATFORM_ADMIN | suspension / disable / reactivation |

Because every account carries the PATIENT baseline, doctor / receptionist /
hospital-admin / platform accounts may also *hold* applications; ownership
scoping (not role exclusion) is the control, and submitting an application
never confers hospital rights. No new roles were introduced.
`PLATFORM_ADMIN` still receives **no** clinical-record permissions, and
hospital admins gain no lifecycle rights: suspension/disabling/reactivation
are platform-only operations (docs/HOSPITAL_LIFECYCLE.md). The only new
privilege-granting path is approval, which atomically creates the
applicant’s initial `HOSPITAL_ADMIN` membership — there is still no API to
register privileged roles directly.

## Phase 2.2 additions (departments, staff, invitations)

Fifteen new permissions, granted **only** to `HOSPITAL_ADMIN` (never
to `PLATFORM_ADMIN`; the Phase 2.2 hospital routes have no platform
bypass). Every permission additionally requires an ACTIVE membership
in the path hospital via the tenant guard — permission alone never
grants cross-tenant access (see `docs/TENANT_ISOLATION.md`).

| Permission | Surface |
|---|---|
| `hospital.departments.create` | create department |
| `hospital.departments.update` | edit department |
| `hospital.departments.archive` | archive department |
| `hospital.departments.restore` | restore department |
| `hospital.departments.history.read` | department audit history |
| `hospital.staff.read` | staff directory, detail, counts |
| `hospital.staff.departments.manage` | replace department assignments |
| `hospital.staff.suspend` | suspend membership |
| `hospital.staff.reactivate` | reactivate membership |
| `hospital.staff.revoke` | revoke membership (permanent in 2.2) |
| `hospital.staff.history.read` | membership audit history |
| `hospital.staffInvitations.read` | list/get invitations + history |
| `hospital.staffInvitations.create` | create invitation (one-time link issued) |
| `hospital.staffInvitations.rotate` | rotate invitation link |
| `hospital.staffInvitations.revoke` | revoke invitation |

Notes:

- Permissions resolve from ACTIVE memberships only. Suspension
  therefore removes staff-data access immediately, server-side; the
  frontend's suspended/revoked workspace views are display-only
  restricted states (`docs/MEMBERSHIP_LIFECYCLE.md`).
- `GET /hospitals/:hospitalId/my-membership` requires no permission —
  any ACTIVE member may read their own membership record.
- Invitee endpoints (`POST /staff-invitations/*`) are capability
  surfaces bound to the caller's verified email, not permission
  surfaces (`docs/STAFF_INVITATIONS.md`).
- Still no API grants privileged roles directly: hospital admins
  arrive via Phase 2.1 approval provisioning or operator paths;
  doctors/receptionists arrive via invitations or operator
  provisioning.
