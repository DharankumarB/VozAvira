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
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid connection URL').optional(),
  // Direct (unpooled) connection used ONLY by Prisma migrations when the
  // runtime DATABASE_URL goes through a pooler (Neon `-pooler` host).
  // Wired to `directUrl` in schema.prisma; never used for app queries.
  DATABASE_URL_UNPOOLED: z
    .string()
    .url('DATABASE_URL_UNPOOLED must be a valid connection URL')
    .optional(),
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
  databaseUrlUnpooled?: string;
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

/**
 * True when the URL's *hostname* is a pooled endpoint (Neon's PgBouncer
 * host looks like `ep-<id>-pooler.<region>.aws.neon.tech`). Scoped to the
 * first DNS label of the hostname only — matching anywhere in the raw URL
 * could false-positive on userinfo or database-name text (D0.1 audit).
 */
function isPooledDatabaseHost(databaseUrl: string): boolean {
  try {
    const firstLabel = new URL(databaseUrl).hostname.split('.')[0] ?? '';
    return firstLabel.endsWith('-pooler');
  } catch {
    return false;
  }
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
    if (isPooledDatabaseHost(data.DATABASE_URL) && !data.DATABASE_URL_UNPOOLED) {
      // Pooled runtime URL (Neon PgBouncer) without a direct URL: Prisma
      // migrations must not run through the transaction-mode pooler
      // (advisory locks/session state break). Fail closed at startup —
      // set DATABASE_URL_UNPOOLED to the direct connection string.
      throw new Error(
        'DATABASE_URL_UNPOOLED (direct connection) is required in production when DATABASE_URL uses a pooled endpoint.',
      );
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
    ...(data.DATABASE_URL_UNPOOLED ? { databaseUrlUnpooled: data.DATABASE_URL_UNPOOLED } : {}),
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
