import { createServerApp, disconnectPrisma } from './bootstrap.js';

/**
 * Local/traditional HTTP entry point (development, CI e2e, self-hosted).
 * The Vercel serverless deployment uses `apps/api/index.ts` instead, which
 * imports the same `createServerApp()` graph from `bootstrap.ts` without
 * listening. Fail-closed production checks live in `loadConfig()` and in
 * `createServerApp()` — an unsafe configuration must never serve traffic.
 */
async function main(): Promise<void> {
  let serverApp;
  try {
    serverApp = createServerApp();
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Failed to start VozAvira API.');
    process.exit(1);
  }

  const { app, config, logger } = serverApp;
  const server = app.listen(config.port, () => {
    logger.info({ port: config.port, env: config.nodeEnv }, 'VozAvira API listening');
  });

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'Shutting down');
    server.close(async () => {
      await disconnectPrisma();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

void main();
