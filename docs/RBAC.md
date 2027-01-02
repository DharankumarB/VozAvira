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
- Hospital `ACTIVE` — normal. `SUSPENDED` — reads allowed, writes blocked.
  `DISABLED` — all hospital surfaces blocked (`HOSPITAL_INACTIVE`).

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
