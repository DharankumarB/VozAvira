# VozAvira — Firebase staging setup (D0 plan)

Status: **plan only.** D0 created/modified no Firebase project and verified
nothing against a live Firebase project (the sandbox has no Firebase access;
CI uses the Auth emulator only). Provisioning is a gated phase (D1/D2).

## Model (unchanged from local/CI; already compatible)

* **Browser**: Firebase JS SDK (`apps/web/src/lib/firebase.ts`) initialized
  from public `VITE_FIREBASE_*` config. These values identify the project and
  are safe to ship; the app **fails closed** (`isFirebaseConfigured` checks
  for missing/placeholder values → auth UI shows a configuration notice).
  Tokens are held by the SDK (browserLocalPersistence), never copied to app
  storage. Google sign-in uses `signInWithPopup` (redirect fallback is not
  implemented — popup blockers show the existing error surface).
* **Backend**: Firebase Admin SDK verifies ID tokens server-side
  (`apps/api/src/config/firebaseAdmin.ts`). Duplicate-safe initialization
  (`getApps().length === 0`), three credential sources in order: service
  account JSON path → discrete env fields (`FIREBASE_PROJECT_ID` /
  `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY`) → emulator host
  (dev/CI only; production config **rejects** `FIREBASE_AUTH_EMULATOR_HOST`
  at startup). If unconfigured, the verifier fails closed (503 envelope) and
  production refuses to start at all (bootstrap guard).
* A Vercel Function cold start initializes Admin once per warm instance
  (bootstrap singleton) — compatible with serverless; no filesystem writes,
  no cert caching to disk. The discrete-env-fields option is the natural fit
  for Vercel: paste the service-account fields as project env vars (see
  `ENVIRONMENT_VARIABLES.md`), never commit the JSON.

## Staging project checklist (execute in D1)

1. Create a **separate** Firebase project for staging (never reuse a
   production project for staging sign-ins, and never point staging builds at
   production Firebase). Enable Authentication → Email/Password and
   Google provider.
2. Authorized domains: add the staging frontend origin(s) — production domain
   and, if preview sign-in is required, each preview origin. Firebase
   authorized-domain lists are **exact hosts** (no wildcards), so Vercel
   preview URLs (`vozavira-frontend-<hash>-<team>.vercel.app`) would each
   need adding — operationally untenable per-preview. Options, decide in D2:
   (a) only stable staging/production domains are authorized; previews are
   unauthenticated visual checks; (b) maintain the list via script; (c) use a
   custom domain with stable subdomains per environment. Do NOT weaken this
   by using the Auth emulator in any deployed build.
3. Backend env: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`,
   `FIREBASE_PRIVATE_KEY` (with `\n` escapes exactly as `.env.example` shows)
   from the staging project's service account. `FIREBASE_SERVICE_ACCOUNT_PATH`
   is for local filesystems only.
4. Frontend env: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`
   (`<project>.firebaseapp.com`), `VITE_FIREBASE_PROJECT_ID`,
   `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`,
   `VITE_FIREBASE_APP_ID` from the staging project's web app registration.
   `VITE_FIREBASE_AUTH_EMULATOR_URL` stays unset outside local/CI.
5. Smoke (D2): register → verification email → login → Google popup →
   `/api/v1/auth/sync` → role-gated page; confirm wrong-project tokens are
   rejected (staging backend + production token must 401/403).

## Known limitations (carried, not introduced by D0)

* Email delivery (verification.password-reset) depends on Firebase project
  configuration/reputation — unverified until D2 smoke.
* No App Check is wired (the logger redacts `x-firebase-appcheck` if it ever
  appears). Adding it is a future hardening phase, not D0.
* Hosting-shaped features (custom auth domains, email-link domains) are out
  of scope; the app uses password + Google popup only.
