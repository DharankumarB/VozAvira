import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env.js';

describe('environment validation', () => {
  it('applies safe development defaults', () => {
    const config = loadConfig({ NODE_ENV: 'development' } as NodeJS.ProcessEnv);
    expect(config.port).toBe(4000);
    expect(config.nodeEnv).toBe('development');
    expect(config.corsAllowedOrigins).toContain('http://localhost:5173');
  });

  it('rejects a wildcard CORS origin in production', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://x',
        CORS_ALLOWED_ORIGINS: '*',
      } as NodeJS.ProcessEnv),
    ).toThrow(/allowlist/);
  });

  it('requires https CORS origins in production', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://x',
        CORS_ALLOWED_ORIGINS: 'http://app.example.com',
      } as NodeJS.ProcessEnv),
    ).toThrow(/https/);
  });

  it('requires DATABASE_URL in production', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        CORS_ALLOWED_ORIGINS: 'https://app.example.com',
      } as NodeJS.ProcessEnv),
    ).toThrow(/DATABASE_URL/);
  });

  it('rejects the Firebase Auth emulator host in production', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://x',
        CORS_ALLOWED_ORIGINS: 'https://app.example.com',
        FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
      } as NodeJS.ProcessEnv),
    ).toThrow(/FIREBASE_AUTH_EMULATOR_HOST.*production/);
  });

  it('names invalid fields without printing their values', () => {
    let message = '';
    try {
      loadConfig({
        NODE_ENV: 'development',
        PORT: 'not-a-port-secret-value',
      } as unknown as NodeJS.ProcessEnv);
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('PORT');
    expect(message).not.toContain('not-a-port-secret-value');
  });
});
