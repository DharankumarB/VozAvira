# VozAvira — D0.1 Independent Acceptance Audit (PR #5)

Independent re-verification of the D0 deployment-compatibility implementation
(PR #5, reported head `60ae400f`, CI run `53305615539`) against baseline
`main` `6accaa595838a27905c7b02789f2421c81f52a7f`. Method: full PR diff
review, source inspection of every touched subsystem, current official
Vercel/Neon/Firebase documentation checks, local execution (suites, builds,
bundle inspection, reporter dry-runs), and repeated CI runs on each
correction head. No cloud resource was created, nothing was deployed, no
private `.env` was accessed, no external database was contacted.

## Repository verification (§1)

* `origin/main` = `6accaa595838a27905c7b02789f2421c81f52a7f` ✓; PR head
  `60ae400f678ceaeea8e48e58187804e050a2b47c` (parent = baseline) ✓.
* PR #5 OPEN, MERGEABLE/CLEAN at audit start. CI run `53305615539`.headSha =
  `60ae400f…`, conclusion success ✓ (all 7 jobs).
* Complete diff reviewed (23 files at `60ae400f`): migrations directory
  **byte-unchanged** (no path under `prisma/migrations` in the diff);
  secret scan clean (only pre-existing test password `Password1` and CI
  placeholders); no existing test weakened or deleted — D0 only *added*
  tests and the `index.ts` line in `tsconfig.test.json` include.
* **Deployment-trigger risk:** GitHub Deployments API = 0 deployments;
  Environments API = none; PR #4 and #5 carry **no Vercel (or any bot)
  comments**, and the PR check rollup contains exactly this repo's 7 CI jobs
  — no Vercel check. `.github/` contains only `ci.yml` with no deploy steps
  and no `vercel` references; no `.vercel/` directories are tracked.
  Residual uncertainty, recorded honestly: the repo-webhooks API returns 403
  for this token, so webhook enumeration was impossible; a GitHub-App
  installation cannot be listed with user credentials either. All
  *observable* integration surfaces are empty, and a Vercel Git integration
  would necessarily have produced checks/comments/deployments on PRs #4/#5.
  Risk assessed **low**; merging creates no deployment object unless an
  external project (none evidenced) is bound to this repo.

## Defects found and corrected (§13)

| ID | Sev | Finding | Correction (commit) |
|---|---|---|---|
| D0.1-1 | HIGH | `apps/api/index.ts` did not import `express`. Official Vercel docs: detection selects the first entry file (`app\|index\|server…`, root or `src/`) **that imports express** — detection could miss our entry entirely. | Express type import used to annotate the handler (erased at runtime) + source guard test. `8a70c7c` |
| D0.1-2 | HIGH | Backend `buildCommand` ran the API `tsc` build, emitting `dist/server.js` (a `listen`-based entry), and `package.json` `main` pointed at it — wrong-entry packaging risk under preset detection. | Removed API tsc step from the Vercel build (`@vercel/node` transpiles the TS graph; CI typecheck gates types); `main` → `./index.ts`; functions pin retained; guarded by tests. `8a70c7c` |
| D0.1-3 | HIGH | `prisma`, `vite`, `typescript` are devDependencies. `npm ci` under `NODE_ENV=production` may omit devDependencies → both Vercel builds could fail. | Both `installCommand`s now `npm ci --include=dev`; asserted in tests. `8a70c7c` |
| D0.1-4 | HIGH | Frontend CSP `connect-src` did not include the backend origin → production API calls CSP-blocked. | Added `https://*.vercel.app` (tighten to exact custom domain at D2); asserted in both web+api config tests. `8a70c7c` |
| D0.1-5 | MEDIUM | SPA rewrite `/(.*)` served `index.html` for missing assets (200 HTML for missing JS → masked errors/MIME breakage). | Negative-lookahead rewrite excluding `/assets/`, `/icons/` and static extensions; filesystem-first serving preserved; app routes verified dot-free (dotted non-asset routes still rewrite); matcher unit-tested in both suites. `8a70c7c` |
| D0.1-6 | MEDIUM | helmet defaults conflicted with `vercel.json` edge headers (`X-Frame-Options: SAMEORIGIN` vs `DENY`; differing HSTS). | helmet `frameguard: deny` + HSTS `63072000; includeSubDomains; preload` aligned to edge values (identical duplicates are harmless; conflicting ones are gone). `8a70c7c` |
| D0.1-7 | MEDIUM | Invitation links always used `window.location.origin` (D0 §11 deviation). | `buildInvitationLink()`: `VITE_PUBLIC_APP_ORIGIN` pinning (sanitized, http/https only) wins when configured — **required for stable staging/production**; current-origin fallback otherwise. Origin never derivable from API params/Host/forwarded headers (backend returns relative path only); preview builds ship only public config; token stays in fragment; stripping/no-storage/no-logging unchanged (existing RTL coverage). 5 new tests. `8a70c7c` |
| D0.1-8 | LOW | Pooler detection was `url.includes('-pooler.')` over the whole string (userinfo/db-name false positives). | Hostname-first-label `endsWith('-pooler')` check + false-positive tests. `8a70c7c` |
| D0.1-9 | MEDIUM | CI test counts were not machine-readable (log bodies unfetchable from the audit sandbox). | JSON reporters + `scripts/report-test-counts.mjs` emitting `::notice` count annotations. First wiring used nested `npm run` forms that swallow forwarded flags (PGlite/Postgres worked; shared/api/web/e2e reported unavailable) — fixed to direct-workspace invocations (`f2bd370`), then Playwright flaky accounting corrected (flaky-retry passes were mislabelled failed) (`2b96d48`). No test behaviour changed at any point. |

Verified non-findings: `framework: "express"` is a valid slug (official
vercel.json reference); `functions` pin, `regions: ["bom1"]`,
`nodejs22.x`, `$schema`, headers/rewrites fields are all supported
properties; trust-proxy=1 correct for Vercel's single edge hop; rate-limit
identity is `req.ip` via express-rate-limit defaults; Prisma (installed
6.19.3) supports `directUrl` (≥4.10); Firebase Admin `\\n`→`\n` private-key
normalization present and documented; `isFirebaseConfigured` fail-closed;
bundle inspection of a local production build found **no** backend URL
(`/api/v1` relative default present), no `:4000` proxy target, and no secret
markers — the only `localhost` literals are third-party library internals
(URL-parser fallbacks, localhost-detection regexes, Firebase SDK constants),
which are not configuration. Credential-free `vercel build` was attempted:
the CLI requires a linked project + `VERCEL_TOKEN` (and api.vercel.com is
unreachable from the audit sandbox) — platform packaging verification is
deferred to D3 as §2 permits; the in-CI `index.ts` import smoke test
(mocked PrismaClient, real module graph, supertest `/health` 200) is the
strongest available pre-link evidence.

## Area verification summary (§2–§10)

* **Backend (§2):** detection (D0.1-1/2 fixed), default-export handler is
  the Express app function, no `listen` in entry, `server.ts` intact and
  e2e-proven, runtime `nodejs22.x`, region `bom1`, `/api/v1` prefix
  unchanged, no rewrites on the backend, root install + `build:shared` +
  `prisma generate` in build, bundle ≪ 250 MB function limit.
* **Frontend (§3):** Vite preset, root `apps/web`, root install, shared
  build, `dist` output, fallback fixed (D0.1-5), auth + invitation routes
  are ordinary client routes covered by the fallback, absolute API origin
  via `VITE_API_BASE_URL`, bundle clean (above).
* **Prisma/Neon (§4):** pooled runtime vs direct migrations, `directUrl`
  supported by installed Prisma, generate needs no live DB (placeholder
  fallbacks), missing-direct fails closed in production only, errors name
  fields never values, single warm-instance client, interactive
  transactions/row locks/uniqueness/audit guarantees untouched (no diff in
  repositories/services; real-PostgreSQL suite green).
* **Migrations (§5):** no migration runs in any build/invocation (grep +
  config review); files byte-identical; operator-run via direct URL only;
  concurrent execution prevented by process (single operator step, advisory
  locks on direct connection); rollback = redeploy prior build, schema
  rollback only via Neon snapshot restore (documented).
* **Firebase (§6):** duplicate-safe init, warm reuse via bootstrap cache,
  fail-closed verifier + production startup refusal when unconfigured,
  emulator rejected in production, Admin credentials env-only (never in
  frontend — allowlist test), private-key `\n` handling documented. Live
  OAuth/CSP-popup compatibility **not** claimed — D2/D5 staging smoke items.
* **Invitation (§7):** see D0.1-7. Boundaries: per-environment Firebase
  project/Neon DB/backend env; pinned frontend origin per build.
* **CORS/headers (§8):** exact allowlist, wildcard rejected at production
  startup, preflight via `cors` middleware, `credentials: false` +
  Authorization header allowed, no `*.vercel.app` CORS allowlisting (that
  wildcard exists only in the frontend CSP `connect-src`, a fetch
  permission — not a trust decision), trust-proxy=1, API `no-store`,
  frontend immutable/no-cache split, Referrer-Policy/HSTS/X-Frame-Options
  aligned (D0.1-6). Live cross-origin behaviour is a D2 smoke item.
* **Staging access (§9):** limitation documented in DEPLOYMENT_SECURITY;
  actionable plan added: Standard Protection (all plans per current docs,
  Vercel Authentication) on the frontend staging project; backend exposure
  decision recorded (reachable URL, auth-gated routes, synthetic data only;
  Deployment Protection deliberately not placed in front of the
  browser-called API because the bypass secret would have to ship in the
  client bundle). **Gate: no public staging deployment until the D2
  checklist (plan-capability verification, frontend protection on, backend
  decision recorded, data isolation confirmed) is satisfied.** No paid
  services introduced; Phase 2.4 untouched.
* **Pipeline (§10):** docs corrected — Vercel does not wait for GitHub
  Actions; auto-deploy stays off; exact-SHA promotion after gates +
  controlled migration + readiness/smoke; post-merge CI is verification
  with rollback path. Prepared documentation distinguished from configured
  automation (none exists; hooks/linking are D6).

## Test execution evidence (§11)

CI `::notice` count annotations (machine-readable, fetched via the
check-runs API — no log-body dependency), head `2b96d48` (runs
`53308031582` + sibling `53308027176`):

| Suite | Total | Passed | Failed | Skipped | Notes |
|---|---|---|---|---|---|
| Shared | 41 | 41 | 0 | 0 | |
| API unit/integration | 136 | 136 | 0 | 0 | 120 baseline + 13 D0 + 3 D0.1 |
| Web RTL | 75 | 75 | 0 | 0 | 64 + 4 D0 + 7 D0.1-phase (invitation 5, config +2) |
| PGlite | 11 | 11 | 0 | 0 | |
| Real PostgreSQL | 70 | 70 | 0 | 0 | incl. migrate/drift/seed in same job |
| Playwright | 112 | 111 | 0 | 1 | flaky=0 on this run; prior run had 1 retry-recovered flake (job green) |

All mandatory elements preserved: real-PostgreSQL migration/rollback/
concurrency/upgrade suites, seed smoke + seed typecheck (in typecheck job),
desktop+mobile Chromium projects, real API + Firebase Emulator,
`E2E_REQUIRE_SEED=1`, journeys J1–J21 incl. audit-added J18–J21. D0
regression tests mapped to requirements: config shapes (both projects),
detection contract (`express` import, `main`, functions pin, no dist
build), singleton bootstrap, entry import smoke, pooled/direct rules,
cache headers, SPA-rewrite behaviour, CSP backend reachability, install
devDeps flag, VITE allowlist, shared resolution, apiClient URL resolution,
invitation-origin rules.

## Merge conditions (§14) checklist

* All code-level compatibility requirements pass (defects above corrected
  with regression coverage): ✓
* Existing functionality/transactions preserved (full suites green,
  no-diff in services/repositories/migrations): ✓
* No unresolved critical/high code-level defects: ✓ (D0.1-1…4 HIGHs fixed;
  remaining items are live-environment verifications, explicitly gated)
* Seven CI gates green on exact final head: ✓ (see run IDs in the PR;
  final head re-verified before merging)
* Actual test execution established via annotations: ✓ (table above)
* No secrets exposed; no private `.env` accessed: ✓
* No unauthorized deployment triggerable by merging: ✓ to the extent
  observable (see §1 residual-uncertainty note)
* Live Neon/Firebase/Vercel items documented as pending gates (D2 staging
  smoke incl. §9 access gate; D3 first-deploy packaging; D6 automation):
  ✓ — not classified as completed anywhere.

**Decision: APPROVED for normal merge commit** (no squash/rebase/force),
subject to the final head's seven gates being green at merge time.
Post-merge verification per §15 is recorded in the PR/final report.
