# Membership lifecycle (Phase 2.2)

`HospitalMembership.status` is `ACTIVE | SUSPENDED | REVOKED`, guarded
by `lifecycleVersion` (optimistic concurrency, starts at 1) and the
shared `canTransitionMembership` state machine.

## Transitions

```
ACTIVE ──suspend──▶ SUSPENDED ──reactivate──▶ ACTIVE
ACTIVE ──revoke───▶ REVOKED (terminal)
SUSPENDED ─revoke─▶ REVOKED (terminal)
```

- All transitions require: hospital-admin actor (`hospital.staff.*`
  permissions), `expectedVersion`, a recorded reason (≥ 10 chars,
  schema-enforced) and, in the UI, an explicit confirmation checkbox.
  The audit row (actor, previous/new state, reason) commits in the
  same transaction as the transition.
- **Self-protection:** an admin cannot suspend/revoke their own
  membership through this surface. Administrator memberships are
  excluded entirely (`STAFF_ROLE_NOT_MANAGEABLE`) — admin lifecycle
  remains the platform/operator path from Phase 2.1.
- **REVOKED is permanent in Phase 2.2:** no reactivation, and the
  person cannot be re-invited to the same hospital
  (`MEMBERSHIP_REVOKED` at invitation creation and acceptance). The
  record, assignments and history are preserved for audit; nothing is
  deleted. (A future phase may add a governed restore path; it does
  not exist now.)
- Suspension retains department assignments; reactivation restores
  them after the server re-checks account and hospital eligibility.
  Suspension is hospital-scoped — the global account, patient
  workspace and other hospitals are unaffected.

## Enforcement semantics

- Permissions resolve from **ACTIVE memberships only**. A suspended
  doctor immediately loses `DOCTOR` effective role server-side: every
  hospital API call is denied (`MEMBERSHIP_INACTIVE` where the tenant
  guard surfaces it, generic `FORBIDDEN` where permission checks run
  first — denial is unaffected either way).
- The web route guard admits suspended/revoked doctors and
  receptionists into their workspace shells **only** so the pages can
  render the explicit restricted states ("Your membership is
  suspended" / "…was revoked"); all data calls still fail server-side.
  The guard is a UX layer, never the enforcement mechanism.

## API

| Method & path | Permission |
|---|---|
| `POST /hospitals/:hospitalId/staff/:membershipId/suspend` | `hospital.staff.suspend` |
| `POST /hospitals/:hospitalId/staff/:membershipId/reactivate` | `hospital.staff.reactivate` |
| `POST /hospitals/:hospitalId/staff/:membershipId/revoke` | `hospital.staff.revoke` |

Body: `{ expectedVersion, reason }`. Responses are the updated staff
record. Invalid transitions return `INVALID_MEMBERSHIP_TRANSITION`
(revoked target: `MEMBERSHIP_REVOKED`); stale versions return
`MEMBERSHIP_VERSION_CONFLICT`. Concurrent transitions resolve to
exactly one winner (row lock + version claim; proven in
`tests/db/postgresPhase22Concurrency.test.ts`).

## Audit history

`GET …/staff/:membershipId/history` returns the membership's audit
trail (assignment changes, lifecycle transitions, invitation
acceptance) newest-first, paginated.
