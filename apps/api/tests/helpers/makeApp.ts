import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import type { AppConfig } from '../../src/config/env.js';
import { createLogger } from '../../src/utils/logger.js';
import { UnconfiguredAuthVerifier, type AuthVerifier } from '../../src/services/authVerifier.js';
import { InMemoryVozAviraRepository } from './inMemoryRepository.js';
import { FakeAuthVerifier, tokenFor, type FakeTokenPayload } from './fakeAuth.js';

export const testConfig: AppConfig = {
  nodeEnv: 'test',
  port: 0,
  corsAllowedOrigins: ['http://localhost:5173'],
  rateLimitWindowMs: 60_000,
  rateLimitMax: 10_000,
  staffInvitationTtlMs: 72 * 3_600_000,
  staffInvitationRateLimitMax: 10_000,
  firebase: {},
  isProduction: false,
};

export interface TestContext {
  app: Express;
  repo: InMemoryVozAviraRepository;
  verifier: AuthVerifier;
  /** The app logger instance, so tests can capture log output. */
  logger: ReturnType<typeof createLogger>;
  /** Mint a token and sync the identity (the real registration→sync path). */
  syncUser: (
    payload: FakeTokenPayload,
  ) => Promise<{ profile: Record<string, unknown>; token: string }>;
  tokenFor: (payload: FakeTokenPayload) => string;
}

export function makeTestApp(options: { verifier?: AuthVerifier } = {}): TestContext {
  const repo = new InMemoryVozAviraRepository();
  const verifier = options.verifier ?? new FakeAuthVerifier();
  const logger = createLogger('silent');
  const app = createApp({ config: testConfig, repo, authVerifier: verifier, logger });
  return {
    app,
    repo,
    verifier,
    logger,
    tokenFor,
    async syncUser(payload) {
      const token = tokenFor(payload);
      const res = await request(app)
        .post('/api/v1/auth/sync')
        .set('Authorization', `Bearer ${token}`)
        .send({});
      if (res.status !== 200) {
        throw new Error(`syncUser failed (${res.status}): ${JSON.stringify(res.body)}`);
      }
      return { profile: res.body.data as Record<string, unknown>, token };
    },
  };
}

export function bearer(token: string): string {
  return `Bearer ${token}`;
}

export { UnconfiguredAuthVerifier };
