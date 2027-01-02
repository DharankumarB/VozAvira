# API reference (Phase 1)

Base URL: `/api/v1` (local dev: `http://localhost:4000/api/v1`).
Machine-readable spec: `GET /api/v1/openapi.json` (OpenAPI 3.1, generated from
the router definitions — always current).

## Conventions

- **Auth:** `Authorization: Bearer <Firebase ID token>` on every non-public
  route. Tokens are verified server-side with the Firebase Admin SDK.
- **Success envelope:** `{ "data": …, "meta"?: { pagination } }`.
- **Error envelope:** `{ "error": { "code", "message", "details"?, "correlationId" } }`.
  Clients must switch on `code`, never on `message` text.
- **Correlation:** every response sets `x-correlation-id` (a well-formed
  client value is echoed, otherwise a UUID is minted and also returned in
  error bodies). Quote it in bug reports.
- **Validation:** request bodies/query/params are validated with strict Zod
  schemas shared from `@vozavira/shared`. Unknown fields are rejected
  (`400 VALIDATION_FAILED` with per-field details).
- **Pagination:** `?page=1&pageSize=20` (defaults 1/20, max pageSize 100);
  `meta.pagination` returns `{ page, pageSize, totalItems, totalPages }`.

## Endpoints

### Public / health

| Method | Path          | Auth | Description                          |
| ------ | ------------- | ---- | ------------------------------------ |
| GET    | `/health`     | —    | Liveness (process up)                |
| GET    | `/ready`      | —    | Readiness (database reachable)       |
| GET    | `/openapi.json` | —  | OpenAPI 3.1 document                 |

### Authentication & identity

| Method | Path        | Auth | Description                                        |
| ------ | ----------- | ---- | -------------------------------------------------- |
| POST   | `/auth/sync`| ✓    | Idempotently create the patient-baseline user record from the verified token |
| GET    | `/auth/me`  | ✓    | Authoritative profile: status, preferences, platform roles, memberships |

### Profile & preferences (any authenticated user)

| Method | Path          | Permission              | Description            |
| ------ | ------------- | ----------------------- | ---------------------- |
| GET    | `/profile`    | `profile.read`          | Own patient profile    |
| PATCH  | `/profile`    | `profile.update`        | Own profile (strict)   |
| GET    | `/preferences`| `preferences.read`      | Own preferences        |
| PATCH  | `/preferences`| `preferences.update`    | Own preferences (strict) |

### Hospitals (membership-scoped)

| Method | Path                                        | Permission                          | Description                    |
| ------ | ------------------------------------------- | ----------------------------------- | ------------------------------ |
| GET    | `/hospitals/mine`                           | authenticated                       | Hospitals the caller belongs to |
| GET    | `/hospitals/:hospitalId`                    | `hospital.read.own` + ACTIVE membership | Hospital summary           |
| PATCH  | `/hospitals/:hospitalId`                    | `hospital.update.own`               | Update own hospital (strict)   |
| GET    | `/hospitals/:hospitalId/staff`              | `hospital.staff.read.own`           | Tenant-scoped staff list       |
| GET    | `/hospitals/:hospitalId/departments`        | `hospital.departments.read.own`     | Departments                    |
| POST   | `/hospitals/:hospitalId/departments`        | `hospital.departments.write.own`    | Create department              |
| PATCH  | `/hospitals/:hospitalId/departments/:departmentId` | `hospital.departments.write.own` | Update/activate/deactivate |
| POST   | `/hospitals/:hospitalId/memberships`        | `hospital.memberships.provision`    | Provision membership by email (audited) |

### Doctor

| Method | Path                                      | Permission                                    | Description                  |
| ------ | ----------------------------------------- | --------------------------------------------- | ---------------------------- |
| GET    | `/doctor/hospitals/:hospitalId/profile`   | `doctor.profile.read.own` + membership        | Own doctor profile at hospital |
| PATCH  | `/doctor/hospitals/:hospitalId/profile`   | `doctor.profile.update.own`                   | Display fields only (never verification status) |

### Platform administration (`PLATFORM_ADMIN`)

| Method | Path                  | Permission                | Description                          |
| ------ | --------------------- | ------------------------- | ------------------------------------ |
| GET    | `/admin/overview`     | `platform.overview.read`  | Live counts (users, hospitals, memberships) |
| GET    | `/admin/hospitals`    | `platform.hospitals.read` | Paginated hospital directory (searchable) |
| GET    | `/admin/users`        | `platform.users.read`     | Minimized user directory (status filter)  |
| GET    | `/admin/audit-logs`   | `platform.audit.read`     | Audit trail (action/hospital filters)     |
| GET    | `/admin/system-health`| `platform.overview.read`  | Non-sensitive health (db, auth provider kind) |

## Error codes

| Code                   | HTTP | Meaning                                                        |
| ---------------------- | ---- | -------------------------------------------------------------- |
| `VALIDATION_FAILED`    | 400  | Schema validation failed (see `details`)                       |
| `UNAUTHENTICATED`      | 401  | No/invalid credentials presented                               |
| `TOKEN_EXPIRED`        | 401  | ID token expired — sign in again                               |
| `TOKEN_INVALID`        | 401  | ID token malformed or wrong signature                          |
| `TOKEN_REVOKED`        | 401  | ID token revoked server-side                                   |
| `USER_NOT_SYNCED`      | 401  | Verified token but no server user yet — call `/auth/sync`      |
| `FORBIDDEN`            | 403  | Authenticated but not permitted                                |
| `EMAIL_NOT_VERIFIED`   | 403  | Email must be verified before workspace access                 |
| `ACCOUNT_DISABLED`     | 403  | Account disabled (only `/auth/me` remains available)           |
| `ACCOUNT_SUSPENDED`    | 403  | Account suspended from hospital surfaces                       |
| `MEMBERSHIP_REQUIRED`  | 403  | No membership in the target hospital                           |
| `MEMBERSHIP_INACTIVE`  | 403  | Membership exists but is not ACTIVE                            |
| `HOSPITAL_INACTIVE`    | 403  | Phase 1 code, superseded by the two below (kept in the shared contract) |
| `HOSPITAL_SUSPENDED`   | 403  | Organization suspended — member operations denied (Phase 2.1)  |
| `HOSPITAL_DISABLED`    | 403  | Organization disabled — member operations denied (Phase 2.1)   |
| `NOT_FOUND`            | 404  | Resource does not exist (incl. Prisma P2025)                   |
| `CONFLICT`             | 409  | Uniqueness conflict (Prisma P2002)                             |
| `RATE_LIMITED`         | 429  | Rate limit exceeded                                            |
| `SERVICE_UNAVAILABLE`  | 503  | Auth provider unconfigured, or readiness failure               |
| `INTERNAL_ERROR`       | 500  | Unexpected failure (generic message; correlate via logs)       |

## Notes

- There is deliberately **no** endpoint to register privileged roles, verify a
  doctor, or change another user's profile fields beyond membership
  provisioning. See [docs/RBAC.md](RBAC.md).
- Responses never include password material (Firebase owns credentials),
  tokens, or another tenant's data. Audit-log reads are platform-admin only.


## Phase 2.1 endpoints: hospital onboarding

Applicant surface (verified accounts; ownership enforced server-side —
other users’ applications answer `404 APPLICATION_NOT_FOUND`):

| Method | Path | Permission | Description |
|---|---|---|---|
| POST | `/hospital-applications` | `hospital.application.create` | Create draft (strict schema; only organization fields) |
| GET | `/hospital-applications/mine` | `hospital.application.readOwn` | Own applications, paginated |
| GET | `/hospital-applications/:applicationId` | `hospital.application.readOwn` | Own detail + public event history (never internal notes) |
| PATCH | `/hospital-applications/:applicationId` | `hospital.application.updateOwn` | Edit draft/changes-requested; `expectedVersion` required |
| POST | `/hospital-applications/:applicationId/submit` | `hospital.application.submitOwn` | Submit with `confirmAuthority` + `acknowledgePrivacy` |
| POST | `/hospital-applications/:applicationId/withdraw` | `hospital.application.withdrawOwn` | Withdraw an editable/submitted application |

Platform review & lifecycle (`PLATFORM_ADMIN`):

| Method | Path | Permission | Description |
|---|---|---|---|
| GET | `/admin/hospital-applications/stats` | `platform.hospitalApplications.read` | Live status counts |
| GET | `/admin/hospital-applications` | `platform.hospitalApplications.read` | Search/filter/sort/paginate queue |
| GET | `/admin/hospital-applications/:applicationId` | `platform.hospitalApplications.read` | Full detail incl. revisions + labelled internal notes |
| POST | `/admin/hospital-applications/:applicationId/begin-review` | `platform.hospitalApplications.review` | SUBMITTED → UNDER_REVIEW |
| POST | `/admin/hospital-applications/:applicationId/request-changes` | `platform.hospitalApplications.review` | Message (≥10 chars) + optional internal note |
| POST | `/admin/hospital-applications/:applicationId/reject` | `platform.hospitalApplications.reject` | Reason (≥10 chars); creates nothing |
| POST | `/admin/hospital-applications/:applicationId/approve` | `platform.hospitalApplications.approve` | Transactional provisioning; idempotent replay returns `alreadyApproved: true` |
| GET | `/admin/hospitals/:hospitalId` | `platform.hospitals.lifecycle.read` | Operational hospital record |
| GET | `/admin/hospitals/:hospitalId/lifecycle` | `platform.hospitals.lifecycle.read` | Per-hospital lifecycle history |
| POST | `/admin/hospitals/:hospitalId/lifecycle/transition` | `platform.hospitals.lifecycle.manage` | `{targetStatus, reason ≥10 chars, expectedVersion}` |
| GET | `/admin/lifecycle-events` | `platform.hospitals.lifecycle.read` | Platform-wide lifecycle history |

`GET /admin/hospitals` additionally accepts `status` and
`organizationType` filters. Approval/lifecycle/application-transition
writes are transactional (see docs/SECURITY.md).

### Phase 2.1 error codes

| Code | HTTP | Meaning |
|---|---|---|
| `APPLICATION_NOT_FOUND` | 404 | Application missing or owned by someone else |
| `APPLICATION_ACCESS_DENIED` | 403 | Separation of duties: a platform admin cannot review/approve their own application (Phase 2.1.1 audit fix); non-owner applicant access still answers `APPLICATION_NOT_FOUND` |
| `APPLICATION_NOT_EDITABLE` | 409 | Edit attempted outside DRAFT/CHANGES_REQUESTED |
| `INVALID_APPLICATION_TRANSITION` | 409 | State machine forbids the transition |
| `APPLICATION_VERSION_CONFLICT` | 409 | Stale `expectedVersion` (optimistic concurrency) |
| `APPLICATION_ALREADY_APPROVED` | 409 | Reserved in the shared contract; repeated approval currently succeeds idempotently (`alreadyApproved: true`, HTTP 200) |
| `HOSPITAL_DUPLICATE_CONFLICT` | 409 | Non-null registration reference already provisioned |
| `INVALID_HOSPITAL_TRANSITION` | 409 | Lifecycle state machine forbids the transition |
| `HOSPITAL_VERSION_CONFLICT` | 409 | Stale lifecycle `expectedVersion` |
| `HOSPITAL_ADMIN_REQUIRED` | 409 | Reactivation without an eligible ACTIVE hospital admin |
| `ACCOUNT_INACTIVE` | 409 | Applicant account not ACTIVE at provisioning time |

The OpenAPI machine-readable spec at `GET /openapi.json` includes the
Phase 2.1 paths and schemas.

## Phase 2.2 endpoints: departments, staff & invitations

All hospital-scoped routes require an ACTIVE `HOSPITAL_ADMIN`
membership in the path hospital plus the listed permission (see
`docs/RBAC.md`); responses use the standard `{ data }` / `{ data, meta }`
envelope and stable error codes below. Full request/response schemas
are in the OpenAPI document at `GET /openapi.json`.

### Departments

| Method & path | Permission | Notes |
|---|---|---|
| `GET /hospitals/:hospitalId/departments` | `hospital.departments.read.own` | paginated; `search`, `status` (`ACTIVE|ARCHIVED`) |
| `GET /hospitals/:hospitalId/departments/:departmentId` | `hospital.departments.read.own` | tenant-scoped 404 |
| `POST /hospitals/:hospitalId/departments` | `hospital.departments.create` | `201`; normalized name/code uniqueness |
| `PUT /hospitals/:hospitalId/departments/:departmentId` | `hospital.departments.update` | requires `expectedVersion` |
| `POST /hospitals/:hospitalId/departments/:departmentId/archive` | `hospital.departments.archive` | version-checked; dependency-guarded |
| `POST /hospitals/:hospitalId/departments/:departmentId/restore` | `hospital.departments.restore` | version-checked |
| `GET /hospitals/:hospitalId/departments/:departmentId/history` | `hospital.departments.history.read` | audit rows |

### Staff directory & membership lifecycle

| Method & path | Permission | Notes |
|---|---|---|
| `GET /hospitals/:hospitalId/staff/summary` | `hospital.staff.read` | overview counts (registered before `/:membershipId`) |
| `GET /hospitals/:hospitalId/my-membership` | any ACTIVE member | own membership incl. departments/verification |
| `GET /hospitals/:hospitalId/staff` | `hospital.staff.read` | paginated; `search`, `role`, `status`, `departmentId` |
| `GET /hospitals/:hospitalId/staff/:membershipId` | `hospital.staff.read` | full record with assignment/lifecycle trails |
| `PUT /hospitals/:hospitalId/staff/:membershipId/departments` | `hospital.staff.departments.manage` | `{ departmentIds, expectedVersion }`; doctors ≥ 1 |
| `POST /hospitals/:hospitalId/staff/:membershipId/suspend` | `hospital.staff.suspend` | `{ expectedVersion, reason }` |
| `POST /hospitals/:hospitalId/staff/:membershipId/reactivate` | `hospital.staff.reactivate` | re-checks account ACTIVE |
| `POST /hospitals/:hospitalId/staff/:membershipId/revoke` | `hospital.staff.revoke` | permanent in Phase 2.2 |
| `GET /hospitals/:hospitalId/staff/:membershipId/history` | `hospital.staff.history.read` | audit rows |

### Staff invitations (admin surface)

| Method & path | Permission | Notes |
|---|---|---|
| `GET /hospitals/:hospitalId/staff-invitations` | `hospital.staffInvitations.read` | paginated; `search`, `status`; lazy expiry applied |
| `POST /hospitals/:hospitalId/staff-invitations` | `hospital.staffInvitations.create` | returns `{ invitation, invitationPath }` — raw token appears only here, once |
| `GET /hospitals/:hospitalId/staff-invitations/:invitationId` | `hospital.staffInvitations.read` | never exposes the digest |
| `POST /hospitals/:hospitalId/staff-invitations/:invitationId/rotate` | `hospital.staffInvitations.rotate` | new token + fresh TTL; old link dies immediately |
| `POST /hospitals/:hospitalId/staff-invitations/:invitationId/revoke` | `hospital.staffInvitations.revoke` | `{ expectedVersion, reason }` |
| `GET /hospitals/:hospitalId/staff-invitations/:invitationId/history` | `hospital.staffInvitations.read` | audit rows |

### Staff invitations (invitee surface)

Authenticated + verified email required; the token is accepted **only**
in the POST body (strict schemas reject it anywhere else):

| Method & path | Notes |
|---|---|
| `POST /staff-invitations/preview` | `{ token }` → hospital name, role, departments, expiry |
| `POST /staff-invitations/accept` | `{ token }` → `{ membershipId, hospitalId, role, status }`; bound to verified email |
| `POST /staff-invitations/decline` | `{ token }` → terminal DECLINED |

All invitation surfaces additionally sit behind the stricter
per-IP invitation rate limiter (`429 RATE_LIMITED`).

### Phase 2.2 error codes

| Code | HTTP | Meaning |
|---|---|---|
| `DEPARTMENT_NOT_FOUND` | 404 | Department missing in this hospital |
| `DEPARTMENT_NAME_CONFLICT` | 409 | Normalized department name already exists in this hospital |
| `DEPARTMENT_CODE_CONFLICT` | 409 | Normalized department code already exists in this hospital |
| `DEPARTMENT_VERSION_CONFLICT` | 409 | Stale `expectedVersion` (optimistic concurrency) |
| `DEPARTMENT_INVALID_TRANSITION` | 409 | Archive/restore attempted from the wrong status |
| `DEPARTMENT_ARCHIVED` | 409 | Archived department edited or assigned to |
| `DEPARTMENT_IN_USE` | 409 | Archive blocked by live assignments/pending invitations (counts in message) |
| `MEMBERSHIP_NOT_FOUND` | 404 | Staff membership missing in this hospital |
| `MEMBERSHIP_VERSION_CONFLICT` | 409 | Stale `expectedVersion` |
| `INVALID_MEMBERSHIP_TRANSITION` | 409 | Lifecycle state machine forbids the transition |
| `MEMBERSHIP_REVOKED` | 409 | Membership (or re-invitation target) is revoked; permanent in 2.2 |
| `MEMBERSHIP_INACTIVE` | 403 | Caller's membership in this hospital is not ACTIVE |
| `STAFF_ROLE_NOT_MANAGEABLE` | 403 | Administrator (or own) membership targeted via staff management |
| `CROSS_TENANT_ASSIGNMENT` | 409 | Department id belongs to another hospital |
| `INVITATION_NOT_FOUND` | 404 | Invitation missing in this hospital (admin surface) |
| `INVITATION_INVALID` | 404 | Unknown, revoked, consumed or superseded token (invitee surface) |
| `INVITATION_EXPIRED` | 409 | Invitation TTL elapsed |
| `INVITATION_NOT_PENDING` | 409 | Invitation already in a terminal state |
| `INVITATION_VERSION_CONFLICT` | 409 | Stale `expectedVersion` |
| `INVITATION_EMAIL_MISMATCH` | 403 | Verified email ≠ invited email; invitation untouched |
| `INVITATION_ALREADY_PENDING` | 409 | Unexpired PENDING invitation exists for email+role |
| `INVITING_ADMIN_INELIGIBLE` | 409 | Issuing admin no longer an ACTIVE hospital admin at acceptance |

The OpenAPI machine-readable spec at `GET /openapi.json` includes the
Phase 2.2 paths and schemas.
