# Staff invitations (Phase 2.2)

Secure, email-bound, one-time invitation links for doctors and
receptionists. Hospital admins have no other way to add clinical
staff: provisioned accounts, platform grants and operator SQL remain
the only paths for administrators themselves.

## Token discipline

- The raw token is 32 bytes (256 bits) from the CSPRNG, base64url
  encoded (43 chars). Only its **SHA-256 digest** is persisted
  (`HospitalStaffInvitation.tokenDigest`, unique). With 256 bits of
  entropy the digest is not a credential oracle; no encryption-key
  surface is introduced.
- The raw token exists only in memory inside the create/rotate request
  and travels to the invitee exclusively in the URL **fragment**:
  `/staff/invitation#token=…`. Fragments are never sent to servers,
  proxies or access logs.
- The web acceptance page captures the fragment into memory and
  immediately strips it from the URL (`history.replaceState`). The
  token is never written to local/session storage or query strings,
  and invitee endpoints accept it **only in POST bodies**
  (strict schemas reject query-token variants):
  - `POST /staff-invitations/preview` `{ token }`
  - `POST /staff-invitations/accept` `{ token }`
  - `POST /staff-invitations/decline` `{ token }`
- All invitation surfaces sit behind a stricter per-IP rate limiter
  (`STAFF_INVITATION_RATE_LIMIT_MAX`, default 60/min; the API's general
  limiter still applies). The store is in-memory per process — Phase
  2.4 hardens this; see `docs/SECURITY.md`.

## Uniqueness of pending invitations

At most one unexpired PENDING invitation may exist per
(hospital, normalized email, role). This is enforced by a **persisted
`pendingKey` column** (`hospitalId|normalizedEmail|role`, unique) that
is non-NULL exactly while the invitation is PENDING (enforced by a
CHECK constraint): terminal transitions release the key in the same
statement, and stale PENDING rows are expired transactionally.
Time-dependent predicates cannot live in partial unique indexes, hence
the persisted column. Concurrent duplicate creation degrades to one
winner plus `409 INVITATION_ALREADY_PENDING`.

Email addresses are normalized (trim + lowercase). Inviting an address
that already has a membership returns `MEMBERSHIP_ALREADY_EXISTS`
(suspended → "reactivate instead"); a revoked membership returns
`MEMBERSHIP_REVOKED` and cannot be re-invited in Phase 2.2.

## Lifecycle

```
PENDING ──accept──▶ ACCEPTED      PENDING ──decline──▶ DECLINED
PENDING ──revoke──▶ REVOKED       PENDING ──TTL──▶ EXPIRED
```
all terminal (enforced by `canTransitionInvitation` in shared code;
the repository re-checks status + version under a row lock).

- TTL: `STAFF_INVITATION_TTL_HOURS`, default 72 h. Rotation issues a
  new digest and a fresh TTL (`tokenVersion` increments, old link dies
  immediately).
- Expiry is lazy: reads/writes expire stale PENDING rows first;
  previews/accepts of a stale row return `INVITATION_EXPIRED`, which
  the UI renders distinctly from `INVITATION_INVALID` (unknown,
  revoked, consumed or superseded tokens).
- Acceptance is bound to the **Firebase-verified email** of the
  authenticated caller: preview requires a verified email, and accept
  compares `normalizeEmail(verifiedEmail)` to the invitation's
  normalized email (`INVITATION_EMAIL_MISMATCH` → 403, invitation
  untouched). Client-supplied identity fields are rejected by the
  strict schemas.
- Acceptance re-checks, inside the claiming transaction: account
  ACTIVE, hospital acceptable (not suspended/disabled), invited-by
  admin still an ACTIVE `HOSPITAL_ADMIN` with an active account
  (`INVITING_ADMIN_INELIGIBLE`), no pre-existing membership, invited
  departments not archived, doctors have ≥ 1 department.
- The claim is bound to the presented token digest
  (`WHERE status='PENDING' AND tokenDigest=presented`), so a rotation
  can never lose to a stale-token acceptance; concurrent
  accept/decline/rotate races resolve to exactly one terminal state
  with exactly the corresponding side effects (proven against real
  PostgreSQL in `tests/db/postgresPhase22Concurrency.test.ts`).
- On doctor acceptance an `UNVERIFIED` doctor profile is created if
  absent. Membership activation is **not** verification (Phase 2.3).

## Admin surface

| Method & path | Permission |
|---|---|
| `GET /hospitals/:hospitalId/staff-invitations` | `hospital.staffInvitations.read` |
| `POST /hospitals/:hospitalId/staff-invitations` | `hospital.staffInvitations.create` |
| `GET …/:invitationId` | `hospital.staffInvitations.read` |
| `POST …/:invitationId/rotate` | `hospital.staffInvitations.rotate` |
| `POST …/:invitationId/revoke` | `hospital.staffInvitations.revoke` |
| `GET …/:invitationId/history` | `hospital.staffInvitations.read` |

Create/rotate return `{ invitation, invitationPath }` — the path is
the only place the raw token ever appears, exactly once. List/detail
never expose digests.

## Delivery honesty

**VozAvira sends no email, SMS or WhatsApp in Phase 2.2.** The admin
copies the one-time link from the result dialog and shares it through
their usual secure channel; the UI says so explicitly, warns that the
link is shown only once, and the invitations page never re-renders a
raw link from stored data (there is none to render).

## Web

- `/hospital/invitations` — pending section, searchable/filterable
  history, create dialog (doctor requires ≥ 1 department), one-time
  link dialog with copy action, rotate/revoke confirmations,
  details + audited history.
- `/staff/invitation` — signed-out / unverified-email / preview /
  accept / decline / expired / invalid states; on acceptance the
  profile is refreshed and the user lands in their new workspace.
