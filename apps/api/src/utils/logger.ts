import pino from 'pino';

const SENSITIVE_KEY =
  /password|passwd|secret|token|authorization|cookie|private[-_]?key|api[-_]?key|service[-_]?account/i;

/**
 * Deep-redacts well-known sensitive keys. Exported for unit tests and reused
 * for anything logged outside pino's own `redact` paths (defence in depth).
 * Never mutates the input.
 */
export function redactSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSensitive);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : redactSensitive(entry);
    }
    return out;
  }
  return value;
}

export type Logger = pino.Logger;

export function createLogger(level: string = 'info'): Logger {
  return pino({
    level,
    base: { service: 'vozavira-api' },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-firebase-appcheck"]',
        '*.password',
        '*.token',
        '*.idToken',
        '*.accessToken',
        '*.refreshToken',
        '*.secret',
        '*.privateKey',
        '*.apiKey',
        '*.serviceAccount',
      ],
      censor: '[REDACTED]',
    },
    serializers: {
      err: pino.stdSerializers.err,
    },
  });
}
