# VozAvira — Release & rollback runbook (D0)

Companion to `VERCEL_DEPLOYMENT.md` (topology/settings) and
`NEON_DATABASE_SETUP.md` (migration procedure). Written for the gated
deployment phases (D1 first deploy, D2 verification) — D0 executed none of
this against any live system.

## Release pipeline (per environment, in order)

**Automation reality (D0.1 §10):** Vercel does **not** wait for GitHub
Actions. If Vercel Git auto-deploy were enabled, a merge would deploy
immediately, in parallel with — not after — CI. Prepared posture: keep
auto-deploy **off** and promote exact commits manually (step 3) only after
the gates below pass. Deploy hooks and any GitHub-Actions→Vercel wiring are
a separate, explicitly approved automation phase (D6); none exists today and
none is created by D0/D0.1. Post-merge CI on `main` then serves as
independent verification of the promoted commit; if it fails, roll back
(deployments are immutable — promote the previous deployment).

1. **Gate**: PR merged to the deploy branch; all 7 CI jobs green on the exact
   head (typecheck, unit/integration, real-PostgreSQL + drift check, prod
   builds, dependency audit, web RTL, Playwright e2e). Record the exact SHA
   being promoted; never promote `latest`/`main` by name.
2. **Migrate** (operator workstation, direct DB URL):
   `DATABASE_URL_UNPOOLED=<direct-url> npm run db:migrate:deploy --workspace=@vozavira/api`
   then `prisma migrate status` via the same env. Never put migration in a
   Vercel build command or deploy hook.
3. **Deploy backend** (`vozavira-backend`): deploy/promote the exact gated
   SHA from step 1 (not a same-named branch tip that may have moved).
   Watch the first cold-start logs for config failures (field-named errors,
   no values). Smoke:
   * `GET /api/v1/health` → 200 `{status:"ok"}` (no DB needed).
   * `GET /api/v1/ready` → 200 (DB ping OK) — if 503, stop; check pooled URL
     + region alignment before touching the frontend.
   * Unauthenticated `GET /api/v1/auth/me` → 401 envelope with
     `Cache-Control: no-store`.
4. **Deploy frontend** (`vozavira-frontend`) with env from
   `ENVIRONMENT_VARIABLES.md`. Smoke:
   * Landing page loads; `Cache-Control` on `/` is `no-cache`, hashed assets
     `immutable`.
   * Deep-link refresh on a client route (e.g. `/login`) returns the SPA
     (rewrite works), not a 404.
   * Login with a staging test account (email + Google popup), sync
     succeeds, role-gated page renders; browser devtools shows API calls to
     the absolute backend origin and no CSP violations.
   * Sign out → back-button does not resurrect authenticated data.
5. **Record**: deployment URL pair, commit SHA, migration names applied,
   smoke results, in the phase report. Never record secret values.

## Rollback

* **Application rollback** = redeploy the previous commit on the affected
  Vercel project (Vercel: Deployments → previous → Promote to Production, or
  re-deploy that SHA). Backend-first if the fault is API-side; frontend-only
  rollback is safe when the API contract didn't change.
* **Schema rollback**: there are no down-migrations. If a migration caused
  harm, restore the Neon branch/point-in-time snapshot taken before step 2
  and redeploy the previous app build. Discipline that prevents this scenario:
  expand-then-contract migrations only; never drop/rename in the same release
  that stops using a column; always snapshot before `migrate deploy`.
* **Config rollback**: env-var mistakes (wrong CORS origin, pooled-without-
  direct URL) fail closed at startup by design — fix the var and redeploy;
  the previous working values are in the operator's secret manager (never in
  git).
* **Data repair** is out of runbook scope: use audited admin tooling
  (`bootstrap:admin`, `provision:staff` scripts) under the same approval as
  the release.

## Environment promotion rules

* Staging always deploys first and soaks (smoke + manual pass) before any
  production-equivalent environment is considered.
* Preview deployments: auth/CORS will (by design) block sign-in until origins
  are allowlisted per `DEPLOYMENT_SECURITY.md`. Do not "fix" previews by
  wildcarding CORS or pointing them at production data.
* One environment = one Neon database + one Firebase project + one backend
  Vercel project + one frontend Vercel project. No shared mutable state
  across environments.
