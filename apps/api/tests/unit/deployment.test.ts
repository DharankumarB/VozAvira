import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi, afterEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { loadConfig } from '../../src/config/env.js';
import { makeTestApp } from '../helpers/makeApp.js';
import { ERROR_CODES } from '@vozavira/shared';

// Hermetic PrismaClient stub: the unit-test CI job does not run
// `prisma generate`, and the bootstrap contract under test is instance
// identity/caching — not query behaviour (real-PG suites cover that).
vi.mock('@prisma/client', () => ({
  PrismaClient: class {
    $disconnect = vi.fn(async () => undefined);
  },
}));

/**
 * D0 deployment-compatibility guards (docs/VERCEL_DEPLOYMENT.md).
 * These tests pin the serverless contract: config files parse and target
 * the right shapes, the Vercel entry exports the app factory without
 * listening, the bootstrap keeps exactly one PrismaClient, production
 * config fails closed on pooled-without-direct DB URLs, and no API
 * response is ever cacheable by a shared/browser cache.
 */

const readRepoFile = (relativeToApiRoot: string): string =>
  readFileSync(fileURLToPath(new URL(`../../${relativeToApiRoot}`, import.meta.url)), 'utf8');

describe('Vercel configuration files', () => {
  it('backend vercel.json targets Express with the shared build and a fixed region', () => {
    const config = JSON.parse(readRepoFile('vercel.json')) as Record<string, unknown>;
    expect(config.framework).toBe('express');
    expect(String(config.buildCommand)).toContain('build:shared');
    expect(String(config.buildCommand)).toContain('db:generate');
    // D0.1: the Vercel build must NOT run the api tsc build (it would create
    // dist/server.js — a listen-based entry that could shadow index.ts);
    // @vercel/node transpiles the TS graph itself. CI typecheck gates types.
    expect(String(config.buildCommand)).not.toContain('cd apps/api && npm run build');
    // D0.1: build-critical CLIs (prisma, vite, typescript) are devDependencies;
    // install must include them even under NODE_ENV=production.
    expect(String(config.installCommand)).toContain('npm ci --include=dev');
    expect(config.functions).toEqual({ 'index.ts': { runtime: 'nodejs22.x' } });
    expect(config.regions).toEqual(['bom1']);
    // No catch-all rewrite to a function path: zero-config entry detection
    // routes everything to index.ts.
    expect(config.rewrites).toBeUndefined();
  });

  it('frontend vercel.json provides SPA fallback and split cache policy', () => {
    const webRoot = fileURLToPath(new URL('../../../web/vercel.json', import.meta.url));
    const config = JSON.parse(readFileSync(webRoot, 'utf8')) as {
      outputDirectory?: string;
      rewrites?: Array<{ source: string; destination: string }>;
      headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    expect(config.outputDirectory).toBe('dist');
    expect(config.rewrites).toHaveLength(1);
    expect(config.rewrites?.[0]?.destination).toBe('/index.html');
    // D0.1: SPA fallback must NOT swallow missing static assets — the
    // negative lookahead excludes /assets/, /icons/ and static extensions
    // (filesystem serves real files; missing ones correctly 404).
    const spaSource = config.rewrites?.[0]?.source ?? '';
    expect(spaSource).toContain('(?!assets/|icons/|');
    const spaMatcher = new RegExp(`^${spaSource}$`);
    for (const route of ['/', '/login', '/hospital/staff/abc123', '/staff/invitation']) {
      expect(spaMatcher.test(route), route).toBe(true);
    }
    for (const assetPath of [
      '/assets/index-AbC123.js',
      '/assets/missing-old-chunk.js',
      '/icons/icon-192.png',
      '/favicon.ico',
      '/site.webmanifest',
    ]) {
      expect(spaMatcher.test(assetPath), assetPath).toBe(false);
    }
    // D0.1: CSP connect-src must permit the cross-origin backend in deployed
    // (vercel.app) environments, or every API call is CSP-blocked.
    const csp = (config.headers ?? [])
      .flatMap((h) => h.headers)
      .find((entry) => entry.key === 'Content-Security-Policy')?.value;
    expect(csp).toContain('https://*.vercel.app');
    const headerValues = (config.headers ?? []).flatMap((h) =>
      h.headers.map((entry) => `${entry.key}: ${entry.value}`),
    );
    expect(headerValues.some((v) => v.includes('immutable'))).toBe(true);
    expect(headerValues.some((v) => v.includes('no-cache'))).toBe(true);
    expect(headerValues.some((v) => v.includes("frame-ancestors 'none'"))).toBe(true);
  });
});

describe('serverless entry point contract', () => {
  it('index.ts exports the app without listening or opening sockets', () => {
    const entry = readRepoFile('index.ts');
    expect(entry).toMatch(/export default \w+/);
    expect(entry).not.toContain('.listen(');
    expect(entry).toContain('createServerApp');
    // D0.1: Vercel Express detection selects "the first entry file that
    // imports express" — the entry must import express (type import counts).
    expect(entry).toContain("from 'express'");
  });

  it('package.json main points at the serverless entry, never a listen-based dist file', () => {
    const pkg = JSON.parse(readRepoFile('package.json')) as { main?: string };
    expect(pkg.main).toBe('./index.ts');
  });

  it('bootstrap.ts never listens and caches the PrismaClient on globalThis', () => {
    const bootstrap = readFileSync(
      fileURLToPath(new URL('../../src/bootstrap.ts', import.meta.url)),
      'utf8',
    );
    expect(bootstrap).not.toContain('.listen(');
    expect(bootstrap).toContain('__vozaviraPrismaClient');
    expect(bootstrap).toContain('new PrismaClient()');
  });

  it('server.ts remains the only listen() site (local/traditional path intact)', () => {
    const server = readFileSync(
      fileURLToPath(new URL('../../src/server.ts', import.meta.url)),
      'utf8',
    );
    expect(server).toContain('app.listen');
  });

  afterEach(() => {
    delete process.env.DATABASE_URL;
    delete process.env.DATABASE_URL_UNPOOLED;
    delete process.env.NODE_ENV;
    vi.resetModules();
  });

  it('createServerApp returns the same cached instance (one client per warm runtime)', async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/vozavira_test';
    const bootstrap = await import('../../src/bootstrap.js');
    const first = bootstrap.createServerApp();
    const second = bootstrap.createServerApp();
    expect(second).toBe(first);
    expect(bootstrap.getPrismaClient()).toBe(first.prisma);
    await first.prisma.$disconnect().catch(() => undefined);
  });

  it('index.ts default-exports a working Express handler (credential-free import smoke)', async () => {
    // Clear any cached bootstrap from earlier tests in this file so the
    // import below exercises the real module-load path Vercel uses.
    const g = globalThis as Record<string, unknown>;
    delete g.__vozaviraServerApp;
    delete g.__vozaviraPrismaClient;
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/vozavira_test';
    const entry = await import('../../index.js');
    const handler = entry.default as unknown;
    expect(typeof handler).toBe('function');
    const res = await request(handler as Express).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('production database URL configuration', () => {
  const baseProd = {
    NODE_ENV: 'production',
    CORS_ALLOWED_ORIGINS: 'https://app.example.com',
  } as NodeJS.ProcessEnv;

  it('fails closed when DATABASE_URL is pooled (Neon -pooler) without a direct URL', () => {
    expect(() =>
      loadConfig({
        ...baseProd,
        DATABASE_URL: 'postgresql://u:p@ep-x-pooler.ap-south-1.aws.neon.tech/db?sslmode=require',
      }),
    ).toThrow(/DATABASE_URL_UNPOOLED/);
  });

  it('accepts pooled + direct production URLs and exposes both fields', () => {
    const config = loadConfig({
      ...baseProd,
      DATABASE_URL: 'postgresql://u:p@ep-x-pooler.ap-south-1.aws.neon.tech/db?sslmode=require',
      DATABASE_URL_UNPOOLED: 'postgresql://u:p@ep-x.ap-south-1.aws.neon.tech/db?sslmode=require',
    });
    expect(config.databaseUrl).toContain('-pooler.');
    expect(config.databaseUrlUnpooled).toContain('neon.tech');
    expect(config.databaseUrlUnpooled).not.toContain('-pooler.');
  });

  it('accepts a single direct production URL (local/CI topology)', () => {
    const config = loadConfig({
      ...baseProd,
      DATABASE_URL: 'postgresql://u:p@localhost:5432/vozavira',
    });
    expect(config.databaseUrlUnpooled).toBeUndefined();
  });

  it('scopes pooler detection to the hostname (userinfo/db-name false positives ignored)', () => {
    // '-pooler.' inside userinfo must not classify a direct host as pooled.
    const directWithTrickyUserinfo = loadConfig({
      ...baseProd,
      DATABASE_URL:
        'postgresql://user-pooler.example.com:p@ep-x.ap-south-1.aws.neon.tech/db?sslmode=require',
    });
    expect(directWithTrickyUserinfo.databaseUrl).toBeDefined();
    // '-pooler' inside the database name likewise.
    const directWithTrickyDbName = loadConfig({
      ...baseProd,
      DATABASE_URL: 'postgresql://u:p@ep-x.ap-south-1.aws.neon.tech/my-pooler.db?sslmode=require',
    });
    expect(directWithTrickyDbName.databaseUrl).toBeDefined();
    // A host whose first label merely CONTAINS 'pooler' (no trailing -pooler
    // segment) is also direct.
    const directWithPoolerWord = loadConfig({
      ...baseProd,
      DATABASE_URL: 'postgresql://u:p@poolerhost.internal.example.com/db',
    });
    expect(directWithPoolerWord.databaseUrl).toBeDefined();
  });

  it('rejects malformed database URLs naming the field, not the value', () => {
    let message = '';
    try {
      loadConfig({ ...baseProd, DATABASE_URL: 'not-a-url-secret-value' });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('not-a-url-secret-value');
  });
});

describe('cache headers on API responses (D0 §29)', () => {
  it('health and error responses are never storable', async () => {
    const { app } = makeTestApp();
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.headers['cache-control']).toBe('no-store');

    const unauthorized = await request(app).get('/api/v1/auth/me');
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers['cache-control']).toBe('no-store');
  });
});

describe('.env.example public-variable allowlist (D0 §35)', () => {
  const PUBLIC_VITE_VARS = new Set([
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_STORAGE_BUCKET',
    'VITE_FIREBASE_MESSAGING_SENDER_ID',
    'VITE_FIREBASE_APP_ID',
    'VITE_API_BASE_URL',
    'VITE_FIREBASE_AUTH_EMULATOR_URL',
    'VITE_PUBLIC_APP_ORIGIN',
  ]);

  it('documents no VITE_* server secrets', () => {
    const envExample = readFileSync(
      fileURLToPath(new URL('../../../../.env.example', import.meta.url)),
      'utf8',
    );
    const documented = envExample
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('VITE_'))
      .map((line) => line.split('=')[0] ?? '');
    expect(documented.length).toBeGreaterThan(0);
    for (const name of documented) {
      expect(PUBLIC_VITE_VARS.has(name), `${name} must be public-by-design`).toBe(true);
    }
  });
});

describe('shared package resolution from the API workspace', () => {
  it('@vozavira/shared imports its built entry (Vercel root-dir build guard)', () => {
    expect(ERROR_CODES.UNAUTHENTICATED).toBe('UNAUTHENTICATED');
  });
});
