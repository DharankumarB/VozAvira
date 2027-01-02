/**
 * Vercel serverless entry point for the VozAvira API (D0).
 *
 * Vercel's Node.js runtime zero-config-detects this file as the Express
 * entry and routes every request to it — the whole API runs as one Vercel
 * Function (see docs/VERCEL_DEPLOYMENT.md). Detection keys off this file
 * importing `express` (official Express-on-Vercel docs), hence the type
 * import below; it is erased at runtime and costs nothing. The app itself
 * comes from the shared bootstrap — this module deliberately does NOT call
 * `app.listen`: the same `createApp` graph is imported once per warm
 * function instance by `bootstrap.ts`, which creates the PrismaClient /
 * Firebase Admin singletons at module scope. Local development keeps using
 * `src/server.ts` over HTTP.
 *
 * Importing this module must be side-effect-light: it validates config via
 * `loadConfig()` (failing the cold start closed on unsafe production
 * config) but opens no socket and starts no timers.
 */
import type { Express } from 'express';
import { createServerApp } from './src/bootstrap.js';

const { app } = createServerApp();

const handler: Express = app;

export default handler;
