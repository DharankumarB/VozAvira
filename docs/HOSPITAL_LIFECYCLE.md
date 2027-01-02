# Hospital lifecycle management (Phase 2.1)

Organization lifecycle is managed by platform administrators through
dedicated endpoints — never through profile edits. Hospitals cannot be
deleted.

## States and transitions

The existing `HospitalStatus` enum is reused (no parallel status system):

| Transition | Allowed | Notes |
|---|---|---|
| ACTIVE → SUSPENDED | yes | temporary operational hold |
| ACTIVE → DISABLED | yes | stronger exclusion |
| SUSPENDED → ACTIVE | yes | reactivation (eligibility-checked) |
| SUSPENDED → DISABLED | yes | escalation |
| DISABLED → ACTIVE | yes | sensitive recovery (eligibility-checked) |
| DISABLED → SUSPENDED | **no** | must recover via ACTIVE |
| ONBOARDING → anything | **no** | legacy Phase 1 provisioning state; untouched by lifecycle API |
| same-state | **no** | rejected as invalid transition |

Every transition requires: `PLATFORM_ADMIN` with
`platform.hospitals.lifecycle.manage`, a target status, a reason of at
least 10 characters, and the current `lifecycleVersion`
(optimistic concurrency; stale versions get `409 HOSPITAL_VERSION_CONFLICT`).

## Transactional semantics

The status change, a `HospitalLifecycleEvent` row (previous/new status,
actor, reason), and the audit record (`hospital.lifecycle.transition` with
previous/new state and reason) are written in **one transaction**. If the
audit write fails, the transition rolls back entirely — proven by
failure-injection tests asserting the persisted state is unchanged.
Concurrent transitions with the same version produce exactly one winner;
the loser receives a conflict, and the surviving audit/event agree with the
final persisted status.

## What restriction means (enforced server-side, per request)

Organization status is re-read from the database on every request (Firebase
claims are never consulted), so suspension/disabling takes effect
immediately for existing sessions:

- **SUSPENDED hospitals** — ordinary members are denied all hospital-scoped
  routes (`403 HOSPITAL_SUSPENDED`), including profile mutations. The
  denial is hospital-scoped: memberships in other ACTIVE hospitals and the
  personal patient workspace keep working. The web UI renders a dedicated
  restricted state with “switch hospital” / “patient workspace” recovery.
- **DISABLED hospitals** — same denial with `HOSPITAL_DISABLED`.
- **Platform admins** get only the specifically authorized operational
  surface: inspection reads (organization record, lifecycle events, member
  counts) on any status, and lifecycle management via the dedicated
  endpoints. There is no blanket tenant bypass and no lifecycle shortcut
  through profile PATCH (strict schemas reject `status` mass-assignment);
  platform profile writes on non-ACTIVE hospitals are denied by the tenant
  guard. See docs/TENANT_ISOLATION.md.

## Reactivation eligibility

Reactivating (→ ACTIVE) is a sensitive recovery operation. It requires the
organization to still exist **and** at least one eligible administrator:
an `ACTIVE` `HOSPITAL_ADMIN` membership whose user account is `ACTIVE`.
Suspended/revoked memberships are **never** silently reactivated by a
lifecycle transition — if no eligible admin exists, the transition fails
with `409 HOSPITAL_ADMIN_REQUIRED` until an operator restores a membership
through the provisioning paths. Restoring access never depends on
membership row counts alone.

## Audit and history

- `GET /api/v1/admin/hospitals/:hospitalId/lifecycle` — per-hospital
  lifecycle history (paginated).
- `GET /api/v1/admin/lifecycle-events` — platform-wide history.
- UI: hospital detail page (`/platform/hospitals/:hospitalId`) shows the
  operational record + lifecycle card + per-hospital history;
  `/platform/lifecycle` shows the global history.
- Audit records store actor, hospital, previous/new state, reason (capped)
  and correlation id — never passwords, tokens, or clinical payloads.

## Out of scope (later phases)

Department management, general staff invitations (Phase 2.2), doctor
professional verification (2.3), and any organization deletion are not part
of this phase. There is no self-service suspension/reactivation for
hospital admins.
