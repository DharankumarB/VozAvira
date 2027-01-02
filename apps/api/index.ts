/**
 * Vercel serverless entry point for the VozAvira API (D0).
 *
 * Vercel's Node.js runtime zero-config-detects this file as the Express
 * entry (`export default app`) and routes every request to it — the whole
 * API runs as one Vercel Function (see docs/VERCEL_DEPLOYMENT.md). This
 * module deliberately does NOT call `app.listen`: the same `createApp`
 * graph is imported once per warm function instance by `bootstrap.ts`,
 * which creates the PrismaClient/Firebase Admin singletons at module
 * scope. Local development keeps using `src/server.ts` over HTTP.
 *
 * Importing this module must be side-effect-light: it validates config via
 * `loadConfig()` (failing the cold start closed on unsafe production
 * config) but opens no socket and starts no timers.
 */
import { createServerApp } from './src/bootstrap.js';

const { app } = createServerApp();

export default app;
