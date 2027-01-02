import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';

export const EMULATOR_BASE = process.env.E2E_AUTH_EMULATOR_URL ?? 'http://localhost:9099';
export const EMULATOR_PROJECT_ID =
  process.env.E2E_FIREBASE_PROJECT_ID ?? process.env.VITE_FIREBASE_PROJECT_ID ?? 'vozavira-e2e';
export const API_BASE = process.env.E2E_API_URL ?? 'http://localhost:4000/api/v1';

export const E2E_PASSWORD = 'Password1';

export interface SeededUser {
  email: string;
  password: string;
}

export interface SeedMarker {
  seeded: boolean;
  reason?: string;
  users?: Record<string, SeededUser>;
  hospitals?: { aId: string; aSlug: string; bId: string; bSlug: string };
}

const MARKER_PATH = join(process.cwd(), 'tests', 'e2e', '.seeded.json');

export function readSeedMarker(): SeedMarker {
  if (!existsSync(MARKER_PATH))
    return { seeded: false, reason: 'no seed marker (run global-setup)' };
  try {
    return JSON.parse(readFileSync(MARKER_PATH, 'utf8')) as SeedMarker;
  } catch {
    return { seeded: false, reason: 'unreadable seed marker' };
  }
}

interface EmulatorTokenResponse {
  idToken?: string;
  localId?: string;
  error?: { message?: string };
}

/** Creates (or signs into) an Auth-emulator user via the Identity Toolkit REST API. */
export async function signUpOrIn(
  request: APIRequestContext,
  email: string,
  password: string,
): Promise<{ idToken: string; localId: string }> {
  const signUp = await request.post(
    `${EMULATOR_BASE}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    { data: { email, password, returnSecureToken: true } },
  );
  let body = (await signUp.json()) as EmulatorTokenResponse;
  if (!body.idToken) {
    const signIn = await request.post(
      `${EMULATOR_BASE}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
      { data: { email, password, returnSecureToken: true } },
    );
    body = (await signIn.json()) as EmulatorTokenResponse;
  }
  if (!body.idToken || !body.localId) {
    throw new Error(
      `Emulator sign-up/sign-in failed for ${email}: ${JSON.stringify(body.error ?? {})}`,
    );
  }
  return { idToken: body.idToken, localId: body.localId };
}

/**
 * Marks an emulator user email-verified through the emulator's admin
 * endpoint. The client accounts:update call (idToken + emailVerified)
 * answers 200 but does NOT apply the flag in the Auth emulator, so it must
 * not be used here; projects/{project}/accounts:update with localId and
 * `Authorization: Bearer owner` is the endpoint that applies it. The
 * response flag is asserted because a 200 alone does not prove the update.
 * Callers must sign in again afterwards so the issued token carries the
 * email_verified claim.
 */
export async function markEmailVerified(
  request: APIRequestContext,
  localId: string,
): Promise<void> {
  const res = await request.post(
    `${EMULATOR_BASE}/identitytoolkit.googleapis.com/v1/projects/${EMULATOR_PROJECT_ID}/accounts:update`,
    {
      headers: { Authorization: 'Bearer owner' },
      data: { localId, emailVerified: true },
    },
  );
  const body = (await res.json().catch(() => ({}))) as {
    emailVerified?: boolean;
    error?: { message?: string };
  };
  if (res.status() !== 200 || body.emailVerified !== true) {
    throw new Error(
      `Emulator admin email verification failed for ${localId} (${res.status()}): ${body.error?.message ?? 'emailVerified not set'}`,
    );
  }
}

export async function syncWithBackend(
  request: APIRequestContext,
  idToken: string,
): Promise<Record<string, unknown>> {
  const res = await request.post(`${API_BASE}/auth/sync`, {
    headers: { Authorization: `Bearer ${idToken}` },
    data: {},
  });
  if (res.status() !== 200) {
    throw new Error(`Backend sync failed (${res.status()}): ${await res.text()}`);
  }
  const body = (await res.json()) as { data: Record<string, unknown> };
  return body.data;
}

export async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByPlaceholder('Your password').fill(password);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await page.waitForURL(/\/(patient|doctor|receptionist|hospital|platform)\//, { timeout: 20_000 });
}

export async function signOutViaUi(page: Page): Promise<void> {
  await page.getByLabel('Account menu').click();
  await page.getByRole('button', { name: /sign out/i }).click();
  await page.waitForURL('/login', { timeout: 15_000 });
}
