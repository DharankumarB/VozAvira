# VozAvira Phase 1 — Architecture

## Overview

VozAvira is an npm-workspaces monorepo. The web app never makes authorization
decisions of record: it collects credentials via Firebase Auth, sends the
Firebase ID token to the API, and renders whatever the server-resolved profile
allows. All role, permission, and tenancy checks are enforced by the API on
every request.

```mermaid
flowchart LR
  Browser["React web app<br/>(untrusted client)"]
  Firebase["Firebase Auth<br/>email/password + Google"]
  API["Express API<br/>/api/v1"]
  DB[("PostgreSQL<br/>Prisma")]
  Shared["@vozavira/shared<br/>roles · permissions · schemas · errors"]

  Browser -->|"ID token (Bearer)"| Firebase
  Browser -->|"REST + token"| API
  API -->|"verify token (Admin SDK)"| Firebase
  API --> DB
  API -.-> Shared
  Browser -.-> Shared
```

## Authentication flow

1. The user signs in with Firebase (email/password or Google) in the browser.
2. The web app obtains a Firebase ID token and calls `POST /api/v1/auth/sync`.
3. The API verifies the token with the Firebase Admin SDK (`verifyIdToken`,
   distinguishing expired / invalid / revoked), then **idempotently** creates
   a server-side user record (patient baseline) if none exists.
4. `GET /api/v1/auth/me` returns the authoritative profile: account status,
   preferences, platform roles, and per-hospital memberships. The frontend
   derives workspaces from this response only — never from client-side claims.
5. Role grants never happen through sync. Platform roles come from a database
   assignment (operator bootstrap script); hospital memberships come from the
   audited provisioning endpoint or the staff-provisioning CLI script.

Fail-closed behaviour: if Firebase Admin credentials are absent, the API uses
an “unconfigured” verifier that rejects every token with `503
SERVICE_UNAVAILABLE`. There is no development bypass. In emulator mode
(`FIREBASE_AUTH_EMULATOR_HOST` set), the Admin SDK verifies against the local
Auth emulator; the system-health endpoint reports this distinctly so emulator
verification can never be mistaken for live verification.

Email verification gates workspace access (`EMAIL_NOT_VERIFIED`), enforced by
route middleware in addition to UI guards.

## Authorization model (summary — see docs/RBAC.md)

- Effective roles = `PATIENT` (everyone) + platform assignments +
  per-hospital memberships (`DOCTOR` | `RECEPTIONIST` | `HOSPITAL_ADMIN`).
- Permissions are a single matrix in `@vozavira/shared` consumed by both the
  API (authoritative `requirePermission` middleware) and the web app
  (supplementary UX guards only).
- Deny by default: routes declare their middleware explicitly; unknown paths
  404 rather than falling through an authenticated router.
- `PLATFORM_ADMIN` is operational only: the matrix grants no clinical,
  doctor-profile, or hospital-operating permissions.

## Multi-tenancy

Every hospital-scoped row carries a `hospitalId`. For each request the API:

1. Takes `hospitalId` from the URL **without trusting it**.
2. Loads the caller's membership; absence → `403 MEMBERSHIP_REQUIRED`.
3. Requires membership status `ACTIVE` (`MEMBERSHIP_INACTIVE` otherwise) for
   hospital surfaces.
4. Blocks `DISABLED` hospitals entirely and `SUSPENDED` hospitals for writes
   (`HOSPITAL_INACTIVE`).
5. Passes the verified membership into the repository layer, whose queries are
   tenant-scoped — a caller cannot widen scope by crafting IDs.

Cross-tenant probes therefore fail closed with `403` and no data leak.

## Data model

`apps/api/prisma/schema.prisma` — `User`, `PlatformRoleAssignment`,
`PatientProfile`, `UserPreferences`, `Hospital`, `HospitalMembership`,
`DoctorProfile`, `Department`, `AuditLog`, plus enums for account status,
hospital status, membership role/status, doctor verification
(`UNVERIFIED` default; a doctor can never self-verify through the API), and
department status. Database constraints (uniques, FKs, cascades) are part of
the tested migration — see `apps/api/tests/db/migration.test.ts`.

## API conventions

- Base path `/api/v1`; success envelope `{ data, meta? }`, error envelope
  `{ error: { code, message, details?, correlationId } }`.
- Every response carries `x-correlation-id` (echoed when well-formed, else
  minted) so logs and client reports can be joined.
- Unknown errors collapse to a generic `500 INTERNAL_ERROR`; known Prisma
  errors map deterministically (`P2002 → 409 CONFLICT`, `P2025 → 404`).
- Write schemas are `.strict()` Zod objects: unknown fields (including
  attempted `role`, `hospitalId`, `status` mass-assignment) fail validation.
- Audit events (provisioning, department changes, profile updates, bootstrap)
  are recorded after successful mutations with payloads minimized — no clinical
  content exists in Phase 1, and secrets/PII fields are never copied into audit
  rows. Writes are best-effort: failures are logged with the correlation ID
  instead of silently rolled into the already-completed operation.

Full reference: [docs/API.md](API.md) and the live OpenAPI document at
`GET /api/v1/openapi.json`.

## Frontend architecture

- `AuthProvider` owns the session lifecycle: Firebase auth-state → token →
  backend sync (single de-duplicated in-flight sync) → profile state machine
  (`loading | unconfigured | unauthenticated | syncing | ready | error`).
- Route guards (`RequireAuth`) check roles/verification for UX; the API
  re-checks everything. Disabled accounts land on a dedicated page; suspended
  accounts keep personal surfaces but lose hospital surfaces (server-enforced).
- The active-hospital selector is a UX hint persisted in `localStorage`; the
  server re-validates membership on every request.
- Tokens are held by the Firebase SDK persistence layer; the app never copies
  tokens into its own storage.

## Trust boundaries

| Boundary                                  | Rule                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------- |
| Browser → API                             | Authenticate + authorize every request server-side                   |
| Public Firebase web config                | Safe to embed (by design); gated by Firebase authorized domains      |
| Firebase Admin credentials                | Server-only env vars; never in the web bundle, logs, or repo        |
| URL `hospitalId`                          | Untrusted input; membership re-checked per request                   |
| Client-sent roles/status fields           | Rejected by strict schemas (400 `VALIDATION_FAILED`)                 |
| Logs/audit                                | Field names only for config errors; payload-free audit summaries     |
