import { z } from 'zod';

/**
 * Environment validation. Server receives ONLY field names in errors (never
 * values) so a misconfiguration can't leak a secret into logs. Firebase
 * public web config (VITE_*) is never read here; Firebase Admin credentials
 * are server-only and never exposed to the frontend bundle.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required').optional(),
  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  STAFF_INVITATION_TTL_HOURS: z.coerce.number().int().min(1).max(8760).default(72),
  STAFF_INVITATION_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
  FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().optional(),
  FIREBASE_PRIVATE_KEY: z.string().optional(),
  FIREBASE_AUTH_EMULATOR_HOST: z.string().optional(),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  databaseUrl?: string;
  corsAllowedOrigins: string[];
  rateLimitWindowMs: number;
  rateLimitMax: number;
  /** Invitation lifetime in milliseconds (server-configured only; default 72h). */
  staffInvitationTtlMs: number;
  /** Per-window cap for invitation endpoints (preview/create/accept/rotate/decline). In-memory limiter: see docs/SECURITY.md. */
  staffInvitationRateLimitMax: number;
  firebase: {
    serviceAccountPath?: string;
    projectId?: string;
    clientEmail?: string;
    privateKey?: string;
    emulatorHost?: string;
  };
  isProduction: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join('.') || '(root)').join(', ');
    throw new Error(`Invalid environment configuration. Check: ${fields}. See .env.example.`);
  }
  const data = parsed.data;
  const corsAllowedOrigins = data.CORS_ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  if (data.NODE_ENV === 'production') {
    if (corsAllowedOrigins.length === 0 || corsAllowedOrigins.includes('*')) {
      throw new Error(
        'CORS_ALLOWED_ORIGINS must be an explicit allowlist in production (no wildcard).',
      );
    }
    for (const origin of corsAllowedOrigins) {
      if (!origin.startsWith('https://')) {
        throw new Error(
          `CORS origin must use https in production: ${origin.replace(/:\/\/.*/, '://…')}`,
        );
      }
    }
    if (!data.DATABASE_URL) {
      throw new Error('DATABASE_URL is required in production.');
    }
    if (data.FIREBASE_AUTH_EMULATOR_HOST) {
      // Emulator mode skips signature verification in the Admin SDK, so it
      // must never be reachable from a production configuration. Fail at
      // startup instead of silently trusting emulator-issued tokens.
      throw new Error('FIREBASE_AUTH_EMULATOR_HOST must not be set in production.');
    }
  }

  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    ...(data.DATABASE_URL ? { databaseUrl: data.DATABASE_URL } : {}),
    corsAllowedOrigins,
    rateLimitWindowMs: data.RATE_LIMIT_WINDOW_MS,
    rateLimitMax: data.RATE_LIMIT_MAX,
    staffInvitationTtlMs: data.STAFF_INVITATION_TTL_HOURS * 3_600_000,
    staffInvitationRateLimitMax: data.STAFF_INVITATION_RATE_LIMIT_MAX,
    firebase: {
      ...(data.FIREBASE_SERVICE_ACCOUNT_PATH
        ? { serviceAccountPath: data.FIREBASE_SERVICE_ACCOUNT_PATH }
        : {}),
      ...(data.FIREBASE_PROJECT_ID ? { projectId: data.FIREBASE_PROJECT_ID } : {}),
      ...(data.FIREBASE_CLIENT_EMAIL ? { clientEmail: data.FIREBASE_CLIENT_EMAIL } : {}),
      ...(data.FIREBASE_PRIVATE_KEY ? { privateKey: data.FIREBASE_PRIVATE_KEY } : {}),
      ...(data.FIREBASE_AUTH_EMULATOR_HOST
        ? { emulatorHost: data.FIREBASE_AUTH_EMULATOR_HOST }
        : {}),
    },
    isProduction: data.NODE_ENV === 'production',
  };
}
