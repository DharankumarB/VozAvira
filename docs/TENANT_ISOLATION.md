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
