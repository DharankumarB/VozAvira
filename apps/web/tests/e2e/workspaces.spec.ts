import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  API_BASE,
  loginViaUi,
  readSeedMarker,
  signOutViaUi,
  signUpOrIn,
  type SeedMarker,
} from './helpers';

/**
 * Emulator-backed workspace journeys (staging). Requires the seeded
 * environment from global-setup.ts (Auth emulator + API + PostgreSQL).
 * When unseeded, every test in this file skips with the seed reason —
 * see docs/TESTING.md for the one-command staging setup.
 */
test.describe.configure({ mode: 'serial' });

let seed: SeedMarker;
let users: NonNullable<SeedMarker['users']>;

test.beforeAll(async () => {
  seed = readSeedMarker();
  test.skip(
    !seed.seeded || !seed.users,
    `e2e staging not seeded: ${seed.reason ?? 'unknown reason'}`,
  );
  users = seed.users!;
});

async function freshToken(
  request: APIRequestContext,
  email: string,
  password: string,
): Promise<string> {
  const { idToken } = await signUpOrIn(request, email, password);
  return idToken;
}

test.describe('patient journey', () => {
  test('patient registration, login, session restore and profile persistence', async ({ page }) => {
    const patient = users['e2e.patient@vozavira.test']!;
    await loginViaUi(page, patient.email, patient.password);
    await expect(page.getByText(/welcome/i).first()).toBeVisible();

    // Session survives a full reload (Firebase persistence + backend me).
    await page.reload();
    await expect(page).toHaveURL(/\/patient\/overview/);

    // Profile update persists across reload. The number is unique per
    // attempt: both Playwright projects share one seeded database, so a
    // fixed number saved by the chromium run (or a prior retry) would make
    // the mobile fill a no-op and leave Save disabled (form not dirty).
    const phoneNumber = `+91 90000 ${String(Date.now()).slice(-5)}`;
    await page.goto('/patient/profile');
    const phone = page.getByLabel(/phone number/i);
    await phone.fill(phoneNumber);
    await page.getByRole('button', { name: /save changes/i }).click();
    await expect(page.getByText('Profile saved.')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(/phone number/i)).toHaveValue(phoneNumber);

    // Upcoming modules are honest, not simulated.
    await page.goto('/patient/appointments');
    await expect(page.getByText(/coming in a future phase/i)).toBeVisible();

    await signOutViaUi(page);
    await expect(page.getByRole('heading', { name: /welcome back/i })).toBeVisible();
  });

  test('patient is rejected from the doctor workspace (403)', async ({ page }) => {
    const patient = users['e2e.patient@vozavira.test']!;
    await loginViaUi(page, patient.email, patient.password);
    await page.goto('/doctor/overview');
    await expect(page.getByRole('heading', { name: /access denied/i })).toBeVisible();
  });
});

test.describe('doctor journey', () => {
  test('doctor sees own profile and UNVERIFIED status, and can update it', async ({ page }) => {
    const doctor = users['e2e.doctor.a@vozavira.test']!;
    await loginViaUi(page, doctor.email, doctor.password);
    await expect(page).toHaveURL(/\/doctor\/overview/);
    // The topbar hospital name is hidden below the md breakpoint; assert the
    // visible Hospital affiliation card in the page content instead.
    await expect(page.getByRole('heading', { name: /hospital affiliation/i })).toBeVisible();
    await expect(page.getByText(/e2e city general/i).last()).toBeVisible();

    await page.goto('/doctor/profile');
    await expect(page.getByText(/verification status/i)).toBeVisible();
    const specialization = page.getByLabel(/specialization/i);
    // Unique per attempt for the same cross-project reason as the phone test.
    const specializationValue = `Cardiology (e2e ${Date.now()})`;
    await specialization.fill(specializationValue);
    await page.getByRole('button', { name: /save professional profile/i }).click();
    await expect(page.getByText('Professional profile saved.')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(/specialization/i)).toHaveValue(specializationValue);

    // Self-verification is impossible in the UI and via the API (covered in API tests).
    await expect(page.getByLabel(/verification status/i)).toHaveCount(0);
  });

  test('unverified doctor is gated to email verification', async ({ page }) => {
    const doctor = users['e2e.doctor.unverified@vozavira.test']!;
    await page.goto('/login');
    await page.getByPlaceholder('you@example.com').fill(doctor.email);
    await page.getByPlaceholder('Your password').fill(doctor.password);
    await page.getByRole('button', { name: /^sign in$/i }).click();
    await page.waitForURL(/\/(doctor|verify-email)/, { timeout: 20_000 });
    await page.goto('/doctor/overview');
    await expect(page).toHaveURL(/\/verify-email/);
  });
});

test.describe('receptionist & hospital admin journeys', () => {
  test('receptionist sees only their hospital affiliation', async ({ page }) => {
    const receptionist = users['e2e.receptionist.a@vozavira.test']!;
    await loginViaUi(page, receptionist.email, receptionist.password);
    await expect(page).toHaveURL(/\/receptionist\/overview/);
    // The topbar hospital name is hidden below the md breakpoint; assert the
    // visible Hospital affiliation card in the page content instead.
    await expect(page.getByRole('heading', { name: /hospital affiliation/i })).toBeVisible();
    await expect(page.getByText(/e2e city general/i).last()).toBeVisible();
    await page.goto('/receptionist/walk-in');
    await expect(page.getByText(/coming in a future phase/i)).toBeVisible();
  });

  test('hospital admin manages departments and sees tenant-scoped staff', async ({ page }) => {
    const admin = users['e2e.admin.a@vozavira.test']!;
    await loginViaUi(page, admin.email, admin.password);
    await expect(page).toHaveURL(/\/hospital\/overview/);
    // Sidebar nav labels are hidden on mobile (drawer closed); assert the
    // visible stat card in the page content instead.
    await expect(page.getByRole('heading', { name: /hospital overview/i })).toBeVisible();
    await expect(page.getByText('Active doctors')).toBeVisible();

    await page.goto('/hospital/departments');
    const deptName = `E2E Dept ${Date.now()}`;
    // Creation happens in a dialog opened from the page action button.
    await page.getByRole('button', { name: /create department/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/department name/i).fill(deptName);
    await dialog.getByRole('button', { name: /create department/i }).click();
    await expect(page.getByText('Department created.')).toBeVisible();
    // Find it through the page's own server-side search (viewport- and
    // pagination-independent listing proof).
    await page.getByLabel(/search departments/i).fill(deptName);
    await expect(page.getByText(deptName).first()).toBeVisible();

    await page.goto('/hospital/doctors');
    await expect(page.getByText('e2e.doctor.a@vozavira.test')).toBeVisible();
    await expect(page.getByText('e2e.doctor.b@vozavira.test')).toHaveCount(0);
  });
});

test.describe('platform & cross-tenant API checks', () => {
  test('platform admin sees live counts and hospital directory', async ({ page }) => {
    const platform = users['e2e.platform@vozavira.test']!;
    await loginViaUi(page, platform.email, platform.password);
    await expect(page).toHaveURL(/\/platform\/overview/);
    await page.goto('/platform/hospitals');
    await expect(page.getByText(/e2e city general/i)).toBeVisible();
    await expect(page.getByText(/e2e river specialty/i)).toBeVisible();
  });

  test('cross-tenant API access is rejected (Hospital A token vs Hospital B id)', async ({
    request,
  }) => {
    const hospitals = seed.hospitals!;
    const adminA = users['e2e.admin.a@vozavira.test']!;
    const token = await freshToken(request, adminA.email, adminA.password);
    const res = await request.get(`${API_BASE}/hospitals/${hospitals.bId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status()).toBe(403);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('MEMBERSHIP_REQUIRED');
  });

  test('patient token cannot reach platform endpoints', async ({ request }) => {
    const patient = users['e2e.patient@vozavira.test']!;
    const token = await freshToken(request, patient.email, patient.password);
    const res = await request.get(`${API_BASE}/admin/overview`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status()).toBe(403);
  });

  test('backend failure surfaces a retryable error state (not a blank screen)', async ({
    page,
  }) => {
    const patient = users['e2e.patient@vozavira.test']!;
    await loginViaUi(page, patient.email, patient.password);
    await page.route('**/api/v1/preferences', (route) => route.abort('failed'));
    await page.goto('/patient/settings');
    await expect(page.getByRole('button', { name: /try again/i })).toBeVisible();
    await page.unroute('**/api/v1/preferences');
    await page.reload();
    await expect(page.getByLabel(/theme/i)).toBeVisible();
  });
});
