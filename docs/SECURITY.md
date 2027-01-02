# Security model (Phase 1)

This document describes what Phase 1 implements, what it deliberately does
not claim, and what must happen before handling real patient data.

## Principles

Backend is authoritative; deny by default; least privilege; fail closed.
The browser is an untrusted client: route guards and hidden menus are UX
only. Every request is authenticated (verified Firebase ID token) and
authorized (permission + tenant membership) by the API.

## Implemented controls

**Authentication**
- Firebase Auth (email/password + Google) with mandatory email verification
  for workspace access.
- Server-side verification via Firebase Admin SDK; expired / invalid /
  revoked tokens distinguished (`TOKEN_EXPIRED`, `TOKEN_INVALID`,
  `TOKEN_REVOKED`).
- Fail-closed verifier: without Admin credentials (and without emulator
  mode) every token is rejected `503`. No dev bypass exists.
- Public registration creates only a patient-baseline user; privileged roles
  cannot be self-assigned through any endpoint (`PRIVILEGED_ROLES`).

**Authorization & tenancy**
- Single permission matrix in `@vozavira/shared`; API enforces it per route
  (`requirePermission`), web mirrors it for UX only.
- Per-request tenant check: URL `hospitalId` is untrusted; membership must
  exist and be `ACTIVE`; `DISABLED` hospitals are fully blocked, `SUSPENDED`
  hospitals are read-only. Repository queries are tenant-scoped.
- `PLATFORM_ADMIN` receives no clinical/hospital-operating permissions.
- Strict Zod schemas (`.strict()`) on every write reject mass-assignment of
  `role`, `status`, `hospitalId`, verification fields, etc. (`400`).
- Doctors cannot alter `verificationStatus` (no endpoint exists in Phase 1).

**Platform/network**
- Helmet security headers; JSON body limit 100 kB; rate limiting
  (configurable window/max, health endpoints exempt).
- CORS: explicit allowlist only. Production refuses wildcards and non-HTTPS
  origins at startup.
- Correlation IDs on every response; structured logs (pino) with redaction
  of sensitive fields; config errors report field names, never values.
- Error hygiene: unknown failures collapse to generic `500 INTERNAL_ERROR`;
  no stack traces, SQL, or provider internals in responses.

**Auditability**
- Administrative mutations (membership provisioning, department changes,
  hospital/profile updates, platform bootstrap) record `AuditLog` rows with
  actor, action, and minimized metadata — never passwords, tokens, or
  clinical payloads (none exist in Phase 1). Audit writes are best-effort
  after the mutation succeeds: a failed write is logged with the correlation
  ID for operations follow-up rather than failing the completed operation.
- Platform admins can read the audit trail (`platform.audit.read`); nobody
  else can.

**Secrets handling**
- Two distinct credential classes: public Firebase *web* config (safe to
  embed in the browser bundle; protected by Firebase authorized-domains) vs.
  server-only Admin credentials (service-account path or env vars, API
  process only). Server env is never exposed to the frontend build.
- `.env.example` contains placeholders only. `.env*` files are git-ignored.
  CI uses obviously-fake demo values for the emulator e2e job.
- Dependency posture: `npm audit` reports **zero** vulnerabilities at the
  time of writing (see docs/TESTING.md). Two Prisma-CLI transitive deps are
  pinned to patched versions via `overrides` in the root `package.json`
  because `Prisma 6.19` pins vulnerable exact versions;
  `npm ls effect deepmerge-ts` shows the effective versions.

## Known limitations / required before real data

- **No independent security audit or penetration test has been performed.**
  Phase 1 must not process real patient-identifiable clinical data until one
  is completed.
- Firebase project hardening (authorized domains, API-key restrictions,
  App Check, breach-password protection, MFA for admins) is an operator
  responsibility — see docs/DEPLOYMENT.md checklist. MFA is not yet enforced
  by the application.
- Account status changes and role revocation are operator actions (DB/CLI)
  in Phase 1; admin UIs plus step-up authentication are future phases.
- Tokens are standard Firebase ID tokens (1 h). There is no custom
  server-side session store; revocation relies on Firebase (`TOKEN_REVOKED`
  surfaces when the Admin SDK reports it).
- Rate limiting is per-instance in-memory; scale-out deployments need a
  shared store (e.g. Redis) at the proxy/app layer.
- Privacy/Terms pages ship as clearly-marked provisional drafts pending
  legal review — they are not legal advice and must be finalized (DPDP Act
  2023 / applicable regulation review) before launch.

## Reporting a vulnerability

A dedicated security contact must be published before public launch.
Until then, report privately to the VozLook Studios maintainers via the
repository owners — please do not open public issues for security reports.
