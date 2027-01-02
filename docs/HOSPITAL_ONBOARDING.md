# Hospital onboarding (Phase 2.1)

How a healthcare organization gets onto VozAvira: an authorized person
prepares an application, the VozAvira platform team reviews it, and approval
transactionally provisions the hospital plus its first administrator.
Submitting an application **never** grants any hospital rights by itself,
and approval is **not** government licensing, accreditation, or professional
verification of the organization or its staff.

## Applicant flow

1. **Entry** — the public landing page and `/register-your-organization`
   explain the process. The entry route requires a signed-in, email-verified
   account (route guard); signed-out visitors are redirected to login.
2. **Application** — from the patient workspace (“Register Organization” →
   *Hospital Applications*), the applicant completes a four-step form:
   Organization (name, type, website, registration reference), Location
   (structured address, country, time zone), Contact (person, official
   email/phone, description), and Review & submit (authority + privacy
   acknowledgements). Drafts are persisted **server-side** on the backend
   (`HospitalApplication` rows); nothing sensitive is kept in browser
   storage, and an unsaved-changes warning guards navigation.
3. **States** (enforced server-side by an explicit transition service in
   `@vozavira/shared`):

   | From | To | Actor |
   |---|---|---|
   | DRAFT | SUBMITTED | applicant (owner) |
   | DRAFT | WITHDRAWN | applicant (owner) |
   | SUBMITTED | UNDER_REVIEW | platform admin |
   | SUBMITTED | WITHDRAWN | applicant (owner) |
   | UNDER_REVIEW | CHANGES_REQUESTED | platform admin (message ≥ 10 chars required) |
   | UNDER_REVIEW | APPROVED | platform admin (transactional provisioning) |
   | UNDER_REVIEW | REJECTED | platform admin (reason ≥ 10 chars required) |
   | CHANGES_REQUESTED | SUBMITTED / WITHDRAWN | applicant (owner) |

   `APPROVED`, `REJECTED` and `WITHDRAWN` are terminal. Applications are
   editable only in `DRAFT`/`CHANGES_REQUESTED`; editing under review is
   rejected server-side. Every transition requires the current `version`
   (optimistic concurrency) and appends an immutable
   `HospitalApplicationEvent`; each submission also stores a
   `HospitalApplicationRevision` snapshot, preserving the full history.

4. **Reviewer messages vs internal notes** — messages to the applicant are
   stored on the event and shown to the applicant. Internal operational
   notes are stored in a separate column, are labelled as such in the admin
   UI, and are **never** present in applicant serializers (covered by API
   and E2E tests).
5. **Notifications** — no email/SMS/WhatsApp is sent in this phase (a later
   phase). Applicants learn outcomes by signing in and opening their
   applications; the UI copy says so honestly and invents no timelines.

## Platform review workspace

`/platform/hospital-applications` shows live status counts (computed from
the database on every load — never hardcoded), server-side search
(organization name, contact email, city), status/organization-type filters,
sorting and pagination. The review page (`/platform/hospital-applications/:id`)
shows the full submission, revision snapshots, applicant account summary
(internal UUID only — Firebase UIDs never appear in serializers), and the
labelled event history. Actions: **Begin review**, **Request changes**,
**Approve**, **Reject** — each with a confirmation dialog, reason/message
validation, optional internal note, and the application `version`.

## Transactional provisioning on approval

Approval runs in **one PostgreSQL transaction**:

1. Atomically claim the application (`status = UNDER_REVIEW` **and**
   `version = expectedVersion`) so concurrent approvals/rejections cannot
   both win.
2. Reject ineligible applicants (non-ACTIVE account → `ACCOUNT_INACTIVE`)
   and duplicate non-null registration references
   (`HOSPITAL_DUPLICATE_CONFLICT`) without side effects. Organization names
   are **not** globally unique; slugs are made unique (`name`, `name-2`, …).
3. Create the `Hospital` (status `ACTIVE`, `onboardingSource: APPLICATION`,
   `approvedAt/approvedById` recorded, structured address + organization
   type carried over, `lifecycleVersion: 1`).
4. Create the applicant’s initial `HOSPITAL_ADMIN` membership. The
   applicant’s existing accounts (including the patient baseline) are
   untouched — approval *adds* the hospital-admin role.
5. Mark the application `APPROVED` with `createdHospitalId` (unique —
   one application provisions at most one hospital), append the event, a
   `HospitalLifecycleEvent` (“Initial provisioning…”), and the audit record
   (`hospital.application.approve`, previous `UNDER_REVIEW` → new `ACTIVE`)
   **in the same transaction**. Any failure rolls back everything; the
   API integration suite proves rollback on injected audit/membership
   failures against the in-memory repository, and the Playwright suite
   proves exactly-one-hospital under concurrent approval against real
   PostgreSQL.
6. Repeating an approval for an already-approved application is idempotent:
   it returns the existing hospital with `alreadyApproved: true` instead of
   creating duplicates.

No external network calls happen inside the transaction. The registration
reference is stored exactly as supplied and labelled unverified everywhere
it appears.

## Applicant endpoints (summary — see docs/API.md)

- `POST /api/v1/hospital-applications` — create draft (verified accounts)
- `GET /api/v1/hospital-applications/mine` — own applications (paginated)
- `GET /api/v1/hospital-applications/:applicationId` — own detail + events
- `PATCH /api/v1/hospital-applications/:applicationId` — edit draft
  (`expectedVersion` required; strict schema — no status/reviewer fields)
- `POST .../:applicationId/submit` — requires both acknowledgements
- `POST .../:applicationId/withdraw`

Ownership is enforced server-side: another user’s application reads/edits
as `404 APPLICATION_NOT_FOUND` (existence is not leaked). Admin endpoints
live under `/api/v1/admin/hospital-applications*` and require the platform
permissions in docs/RBAC.md.

## Frontend

- `/register-your-organization` — public entry (three-step explainer cards,
  verified-account note).
- `/patient/hospital-applications[/new|/:applicationId]` — applicant
  dashboard + multi-step form (React Hook Form + Zod, seeded once from the
  server record, dirty-form navigation warning, approved → “Open hospital
  workspace” shortcut that refreshes the profile before navigating).
- `/platform/hospital-applications[/:applicationId]` — review workspace.
- Landing page carries a “Register your healthcare organization” CTA into
  the same entry point.
