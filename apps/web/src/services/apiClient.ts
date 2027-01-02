import type { PaginationMeta } from '@vozavira/shared';

/**
 * Typed REST client for the versioned VozAvira API.
 *
 * - Base URL: VITE_API_BASE_URL (absolute in deployed environments,
 *   '/api/v1' + dev proxy locally). Never hardcodes a backend host.
 * - Auth: the current Firebase ID token is injected by AuthContext via
 *   setTokenGetter; this module never stores tokens itself.
 * - Errors: the backend envelope { error: { code, message, correlationId } }
 *   is normalized into ApiClientError so UI code switches on stable codes.
 */
export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly correlationId: string | null;
  readonly details: unknown;

  constructor(args: {
    status: number;
    code: string;
    message: string;
    correlationId?: string | null;
    details?: unknown;
  }) {
    super(args.message);
    this.name = 'ApiClientError';
    this.status = args.status;
    this.code = args.code;
    this.correlationId = args.correlationId ?? null;
    this.details = args.details;
  }
}

type TokenGetter = () => Promise<string | null>;
let tokenGetter: TokenGetter | null = null;

export function setTokenGetter(getter: TokenGetter | null): void {
  tokenGetter = getter;
}

const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
}

function buildUrl(path: string, query?: RequestOptions['query']): string {
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

interface EnvelopeMeta {
  meta?: PaginationMeta;
}

async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<{ data: T } & EnvelopeMeta> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const token = tokenGetter ? await tokenGetter().catch(() => null) : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method: options.method ?? 'GET',
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch {
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Cannot reach the VozAvira server. Check your connection and try again.',
    });
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const errorBody = (
      payload as {
        error?: { code?: string; message?: string; correlationId?: string; details?: unknown };
      } | null
    )?.error;
    throw new ApiClientError({
      status: response.status,
      code: errorBody?.code ?? 'INTERNAL_ERROR',
      message: errorBody?.message ?? `Request failed (${response.status}).`,
      correlationId: errorBody?.correlationId ?? response.headers.get('x-correlation-id'),
      ...(errorBody?.details !== undefined ? { details: errorBody.details } : {}),
    });
  }

  const body = payload as { data: T; meta?: PaginationMeta } | null;
  return body?.meta ? { data: body.data, meta: body.meta } : { data: body?.data as T };
}

export async function apiGet<T>(
  path: string,
  options: Omit<RequestOptions, 'method' | 'body'> = {},
): Promise<T> {
  return (await request<T>(path, options)).data;
}

export async function apiGetList<T>(
  path: string,
  options: Omit<RequestOptions, 'method' | 'body'> = {},
): Promise<{ items: T[]; meta: PaginationMeta }> {
  const result = await request<T[]>(path, options);
  return {
    items: result.data,
    meta: result.meta ?? {
      page: 1,
      pageSize: result.data.length,
      total: result.data.length,
      totalPages: 1,
    },
  };
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  return (await request<T>(path, { method: 'POST', body })).data;
}

export async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  return (await request<T>(path, { method: 'PATCH', body })).data;
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  return (await request<T>(path, { method: 'PUT', body })).data;
}
