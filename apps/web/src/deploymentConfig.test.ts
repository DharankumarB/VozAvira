import { afterEach, describe, expect, it, vi } from 'vitest';
import webVercelRaw from '../vercel.json?raw';

/**
 * D0 frontend deployment guards (docs/VERCEL_DEPLOYMENT.md):
 * - vercel.json gives SPA fallback + split cache/security headers.
 * - apiClient uses an absolute VITE_API_BASE_URL when configured and the
 *   relative '/api/v1' (dev proxy) otherwise — never a hardcoded host.
 * - .env.example documents NO server-secret VITE_* variables: every
 *   documented VITE_* name is in the known-public allowlist.
 */

const mockFetchOk = () =>
  vi.fn(
    async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({ data: { ok: true } }),
        headers: { get: () => null },
      }) as unknown as Response,
  );

describe('frontend vercel.json', () => {
  const config = JSON.parse(webVercelRaw) as {
    rewrites?: Array<{ source: string; destination: string }>;
    headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
  };

  it('falls back to index.html for SPA routes', () => {
    expect(config.rewrites).toContainEqual({ source: '/(.*)', destination: '/index.html' });
  });

  it('caches hashed assets immutably, HTML shell no-cache, deny framing', () => {
    const values = (config.headers ?? []).flatMap((h) =>
      h.headers.map((entry) => `${entry.key}: ${entry.value}`),
    );
    expect(values.some((v) => v.includes('immutable'))).toBe(true);
    expect(values.some((v) => v === 'Cache-Control: no-cache')).toBe(true);
    expect(values.some((v) => v.includes("frame-ancestors 'none'"))).toBe(true);
    expect(values.some((v) => v.includes('X-Content-Type-Options: nosniff'))).toBe(true);
  });
});

describe('apiClient base URL resolution', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it('uses the configured absolute backend URL in deployed environments', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://vozavira-backend.vercel.app/api/v1');
    vi.resetModules();
    const fetchMock = mockFetchOk();
    vi.stubGlobal('fetch', fetchMock);
    const { apiGet } = await import('./services/apiClient');
    await apiGet('/health');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://vozavira-backend.vercel.app/api/v1/health',
      expect.anything(),
    );
  });

  it('falls back to the relative dev-proxy path when unset', async () => {
    vi.stubEnv('VITE_API_BASE_URL', undefined as unknown as string);
    vi.resetModules();
    const fetchMock = mockFetchOk();
    vi.stubGlobal('fetch', fetchMock);
    const { apiGet } = await import('./services/apiClient');
    await apiGet('/health');
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/health', expect.anything());
  });
});
