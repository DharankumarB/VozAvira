import { PrismaClient } from '@prisma/client';
import { loadConfig, type AppConfig } from './config/env.js';
import { createFirebaseAuthVerifier } from './config/firebaseAdmin.js';
import { PrismaVozAviraRepository } from './repositories/prismaRepository.js';
import { createLogger, type Logger } from './utils/logger.js';
import { createApp } from './app.js';
import type { AuthVerifier } from './services/authVerifier.js';

export interface ServerApp {
  app: ReturnType<typeof createApp>;
  prisma: PrismaClient;
  config: AppConfig;
  authVerifier: AuthVerifier;
  logger: Logger;
}

declare global {
  var __vozaviraServerApp: ServerApp | undefined;
  var __vozaviraPrismaClient: PrismaClient | undefined;
}

/**
 * Process bootstrap shared by the local HTTP server (`server.ts`) and the
 * Vercel serverless entry (`index.ts`).
 *
 * Lifecycle contract: call once per process / warm function instance. The
 * `PrismaClient` and Firebase Admin app are created exactly once and kept
 * at module scope (cached on `globalThis` so duplicate module graphs from
 * bundlers/HMR cannot create a second client); `createApp` is then a pure
 * factory over those singletons. Nothing here calls `listen`, opens a
 * socket, starts timers, or touches the filesystem at request time, so the
 * same graph is safe to import in a serverless invocation. Authoritative
 * state stays in PostgreSQL — module scope only holds clients/loggers.
 *
 * Throws (after logging) when production configuration is unsafe or
 * incomplete: the local server converts that to `process.exit(1)`, while
 * a serverless cold start fails fast instead of serving traffic.
 */
export function getPrismaClient(): PrismaClient {
  const existing = globalThis.__vozaviraServerApp?.prisma;
  if (existing) return existing;
  return new PrismaClient();
}

export function createServerApp(): ServerApp {
  if (globalThis.__vozaviraServerApp) return globalThis.__vozaviraServerApp;

  const logger = createLogger(process.env.LOG_LEVEL ?? 'info');
  const config = loadConfig();
  const prisma = new PrismaClient();
  const repo = new PrismaVozAviraRepository(prisma);
  const authVerifier = createFirebaseAuthVerifier(config, logger);

  if (config.isProduction && authVerifier.providerKind === 'unconfigured') {
    logger.error('Refusing to start in production without a configured Firebase Admin verifier.');
    throw new Error('Firebase Admin verifier is unconfigured in production.');
  }
  if (!config.databaseUrl && config.isProduction) {
    logger.error('DATABASE_URL is required in production.');
    throw new Error('DATABASE_URL is required in production.');
  }

  const app = createApp({ config, repo, authVerifier, logger });
  const serverApp: ServerApp = { app, prisma, config, authVerifier, logger };
  globalThis.__vozaviraServerApp = serverApp;
  return serverApp;
}

/** Disconnects the process PrismaClient (local shutdown path only). */
export async function disconnectPrisma(): Promise<void> {
  await globalThis.__vozaviraServerApp?.prisma.$disconnect().catch(() => undefined);
}
