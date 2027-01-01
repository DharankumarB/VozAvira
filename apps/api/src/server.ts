import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { loadConfig } from './config/env.js';
import { createFirebaseAuthVerifier } from './config/firebaseAdmin.js';
import { PrismaVozAviraRepository } from './repositories/prismaRepository.js';
import { createLogger } from './utils/logger.js';
import { createApp } from './app.js';

const logger = createLogger(process.env.LOG_LEVEL ?? 'info');
const config = loadConfig();
const prisma = new PrismaClient();
const repo = new PrismaVozAviraRepository(prisma);
const authVerifier = createFirebaseAuthVerifier(config, logger);

if (config.isProduction && authVerifier.providerKind === 'unconfigured') {
  logger.error('Refusing to start in production without a configured Firebase Admin verifier.');
  process.exit(1);
}
if (!config.databaseUrl && config.isProduction) {
  logger.error('DATABASE_URL is required in production.');
  process.exit(1);
}

const app = createApp({ config, repo, authVerifier, logger });

const server = app.listen(config.port, () => {
  logger.info(
    {
      port: config.port,
      env: config.nodeEnv,
      authProvider: authVerifier.providerKind,
    },
    'VozAvira API listening',
  );
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down');
  server.close(async () => {
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
