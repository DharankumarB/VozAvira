# Department management (Phase 2.2)

Tenant-scoped department administration for hospital administrators:
create/read/update with optimistic concurrency, archive/restore with
dependency guards, and audited history. Replaces the Phase 1
display-only `INACTIVE` toggle with a real lifecycle.

## Model

`Department` (migration `20270104000000_phase22_department_staff_management`):

- `name` (display) + `normalizedName` — trimmed, whitespace-collapsed,
  lowercased (`normalizeDepartmentName`). Unique per hospital on the
  normalized value, so `Cardiology`, ` cardiology ` and `CARDIOLOGY`
  are the same department.
- `code` (optional display) + `normalizedCode` — trimmed/uppercased
  (`normalizeDepartmentCode`), unique per hospital when present
  (multiple departments may have no code).
- `description`, `location` (optional display text).
- `status`: `ACTIVE | ARCHIVED` (the legacy `INACTIVE` enum value was
  renamed by the migration; no data is deleted).
- `version` — optimistic-concurrency counter, starts at 1, incremented
  by every mutation. Clients must send `expectedVersion`.
- `createdById`, `archivedAt`, `archivedById` — actor/timestamp trails.

Legacy rows backfill `normalizedName` with
`lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))`. If legacy data
already violates the normalized uniqueness rules (e.g. two departments
that differ only by case/spacing), the migration **fails loudly** when
creating the unique indexes — nothing is silently merged, renamed or
deleted; resolve the data manually and re-run.

## Lifecycle

```
ACTIVE ──archive──▶ ARCHIVED ──restore──▶ ACTIVE
```

- Archive/restore are the only status transitions; there is no generic
  status field in create/update payloads.
- **Archived departments cannot be edited**, cannot receive staff
  assignments, and cannot be added to invitations.
- Archive is blocked with `409 DEPARTMENT_IN_USE` (with live counts in
  the message) while ACTIVE/SUSPENDED staff assignments or unexpired
  PENDING invitations reference the department. Reassign staff or
  resolve invitations first.
- Restore re-validates the normalized name/code uniqueness of the
  hospital (a same-named department may have been created while this
  one was archived — impossible today because uniqueness spans all
  statuses, but the check is kept defense-in-depth).
- Department rows are never deleted; archiving preserves assignments
  history and auditability.

## API (hospital-admin surface, permission-gated)

| Method & path | Permission | Notes |
|---|---|---|
| `GET /hospitals/:hospitalId/departments` | `hospital.departments.read.own` | paginated; `search`, `status` filters |
| `GET /hospitals/:hospitalId/departments/:departmentId` | `hospital.departments.read.own` | tenant-scoped 404 |
| `POST /hospitals/:hospitalId/departments` | `hospital.departments.create` | `201`; duplicate normalized name/code → stable conflict codes, including under concurrent creation |
| `PUT /hospitals/:hospitalId/departments/:departmentId` | `hospital.departments.update` | requires `expectedVersion`; archived → `DEPARTMENT_ARCHIVED` |
| `POST …/:departmentId/archive` | `hospital.departments.archive` | version-checked; `DEPARTMENT_IN_USE` guard |
| `POST …/:departmentId/restore` | `hospital.departments.restore` | version-checked |
| `GET …/:departmentId/history` | `hospital.departments.history.read` | audit rows for this department |

Every mutation writes its audit row in the same database transaction
as the change (`hospital.department.create|update|archive|restore`).

## Web

`/hospital/departments` — search (debounced), status filter,
pagination, create/edit dialogs (version-checked), archive/restore
confirmation dialogs with the server's `DEPARTMENT_IN_USE` explanation,
details dialog, and audited history. Archived rows show Restore instead
of Edit.

## Concurrency

Updates/archives claim the row with
`WHERE id = ? AND version = expectedVersion` inside the transaction
after taking a `SELECT … FOR UPDATE` row lock and re-reading; the loser
of a race gets `DEPARTMENT_VERSION_CONFLICT`. Archive additionally
serializes against assignment/invitation creation on the department
row, so an archived department can never end up referenced by a live
assignment or pending invitation
(`docs/TENANT_ISOLATION.md`, journey-tested in
`tests/db/postgresPhase22Concurrency.test.ts`).
