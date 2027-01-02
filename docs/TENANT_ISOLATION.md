# Tenant isolation

VozAvira is multi-tenant per hospital. The tenant guard
(`apps/api/src/middleware/tenant.ts`) is the cross-tenant attack boundary
and runs on every hospital-scoped route. Phase 2.1 narrows and documents
its semantics; the guard’s inputs are always re-resolved from PostgreSQL
per request — Firebase Auth claims never carry tenant or lifecycle state,
so restrictions apply immediately to existing sessions after a commit.

## Member access (unchanged core rule)

Access requires, server-side on every request:

1. an authenticated, verified, ACTIVE user account;
2. an `ACTIVE` membership in the hospital named by the (untrusted) URL id —
   other hospitals’ memberships grant nothing here (`MEMBERSHIP_REQUIRED`),
   and suspended/revoked memberships are denied even in ACTIVE hospitals;
3. where the route requires a role (e.g. hospital profile writes:
   `HOSPITAL_ADMIN`), that exact membership role;
4. the route permission for the caller’s effective roles (single shared
   permission matrix — see docs/RBAC.md).

Permission checks run before the tenant guard on hospital routes, so a
caller whose *only* relevant membership is suspended in the target hospital
may receive the generic `403 FORBIDDEN` from the permission layer; callers
holding the permission via another active membership receive the specific
`MEMBERSHIP_INACTIVE` from the guard. Both are denials; the distinction is
asserted honestly in the API tests.

## Organization lifecycle restrictions (Phase 2.1)

After membership resolution the guard applies hospital status:

- **ACTIVE** — normal member operations per role/permission.
- **SUSPENDED** — ordinary members denied on *all* hospital-scoped routes
  (`403 HOSPITAL_SUSPENDED`), reads included; profile mutations denied the
  same way. Hospital-scoped only: other ACTIVE hospitals and the personal
  patient workspace remain fully available.
- **DISABLED** — identical denial with `HOSPITAL_DISABLED`.
- **ONBOARDING** (legacy Phase 1 provisioning state) — Phase 1 member
  behavior preserved; no lifecycle transitions target this state.

## Platform-admin access (narrowed, no blanket bypass)

Resolving the Phase 1 ambiguity: `PLATFORM_ADMIN` confers **no** implicit
tenant bypass. Platform admins receive only specifically authorized
operational permissions:

- **Inspection reads** (`readOnly` routes: hospital record, staff list,
  admin directory/detail/lifecycle history): allowed on any lifecycle
  status, **without** a membership — operational metadata and counts only,
  never clinical tenant data beyond what the Phase 1 platform reads
  already exposed.
- **Operational writes**: allowed only on ACTIVE hospitals, and only
  through routes guarded by platform permissions (`platform.hospitals.write`,
  application review, lifecycle manage). On SUSPENDED/DISABLED hospitals
  the guard returns the lifecycle-specific denial instead of proceeding.
- **Lifecycle transitions** live exclusively on
  `POST /api/v1/admin/hospitals/:hospitalId/lifecycle/transition`, guarded
  by `platform.hospitals.lifecycle.manage` — there is no path through
  profile PATCH (strict schema rejects `status`), no hospital-admin
  lifecycle rights, and no deletion endpoint.

## Applicant surface isolation

Hospital applications are guarded by verified-account middleware plus
ownership checks in the service layer: `mine` lists only the caller’s rows;
single-application routes resolve through the owner and answer
`404 APPLICATION_NOT_FOUND` for everyone else (no existence oracle).
Applicant serializers exclude reviewer internals and internal notes;
admin serializers exclude Firebase UIDs (internal UUIDs only). Submitting
an application grants no membership, role, or tenant access of any kind.

## Frontend enforcement (supplementary only)

The web app mirrors these rules for UX (role guards, restricted-state
panel with switch-hospital/patient-workspace recovery) but every rule is
re-enforced server-side; hiding UI is never the control. Tests cover
cross-tenant reads, suspended/revoked memberships, suspended/disabled
denials, credential-stale sessions (restriction applies without re-login),
and platform write-denial on restricted hospitals.

## Phase 2.2 surfaces (departments, staff, invitations)

- Every hospital-scoped Phase 2.2 route
  (`/hospitals/:hospitalId/departments…`, `…/staff…`,
  `…/staff-invitations…`) resolves the caller's membership in the
  path hospital and requires role `HOSPITAL_ADMIN` with ACTIVE status
  plus the route permission. There is **no platform-admin bypass** on
  these routes.
- All repository queries filter by `hospitalId`; foreign ids answer
  with tenant-scoped 404s or guard denials without leaking the other
  tenant's records (journey J15 covers departments and staff counts
  from hospital B against hospital A).
- `MembershipDepartment` and `InvitationDepartment` join rows carry
  `hospitalId` and composite foreign keys to
  `(Department.id, hospitalId)` and `(HospitalMembership|HospitalStaffInvitation.id, hospitalId)`,
  so a cross-tenant assignment/invitation row cannot be inserted even
  by buggy or malicious application code paths.
- The invitee surface (`POST /staff-invitations/preview|accept|decline`)
  is the one deliberate exception to path-tenancy: it has no hospital
  in the path and looks the invitation up by unique token digest. It
  requires an authenticated account with a verified email; preview
  returns only hospital name, invited role, department names and
  expiry; accept binds to the invited normalized email and creates
  the membership only in the invitation's hospital after re-checks
  (inviter eligibility, account/hospital status, archived
  departments). The token is a capability only together with control
  of the invited mailbox identity.
- Frontend guards admitting suspended/revoked doctors/receptionists
  into their workspace shells (`allowInactiveMembershipRoles`) change
  display only: permission resolution uses ACTIVE memberships, so the
  API denies their data calls (`MEMBERSHIP_INACTIVE`/generic
  `FORBIDDEN`). See `docs/MEMBERSHIP_LIFECYCLE.md`.
