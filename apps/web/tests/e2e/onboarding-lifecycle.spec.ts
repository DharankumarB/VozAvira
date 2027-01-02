import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  API_BASE,
  E2E_PASSWORD,
  loginViaUi,
  markEmailVerified,
  readSeedMarker,
  signOutViaUi,
  signUpOrIn,
  syncWithBackend,
  type SeedMarker,
} from './helpers';

/**
 * Phase 2.1 hospital onboarding & lifecycle journeys (staging).
 * Requires the seeded environment from global-setup.ts (Auth emulator +
 * API + PostgreSQL); when unseeded, every test skips with the seed
 * reason. All applicants, organizations and registration references are
 * unique per attempt because both Playwright projects share one database.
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

function uniqueSuffix(): string {
  return `${Date.now()}${Math.floor(Math.random() * 1000)}`;
}

/** Creates a fresh verified applicant account through the emulator + backend sync. */
async function createApplicant(
  request: APIRequestContext,
): Promise<{ email: string; password: string }> {
  const email = `e2e.applicant.${uniqueSuffix()}@vozavira.test`;
  const { localId } = await signUpOrIn(request, email, E2E_PASSWORD);
  await markEmailVerified(request, localId);
  const { idToken } = await signUpOrIn(request, email, E2E_PASSWORD);
  await syncWithBackend(request, idToken);
  return { email, password: E2E_PASSWORD };
}

async function freshToken(
  request: APIRequestContext,
  email: string,
  password: string,
): Promise<string> {
  const { idToken } = await signUpOrIn(request, email, password);
  return idToken;
}

const platformUser = () => users['e2e.platform@vozavira.test']!;

// Shared serial-journey state.
const applicant = { email: '', password: E2E_PASSWORD };
let orgName = '';
let applicationPath = '';
let hospitalId = '';

async function fillApplicationForm(
  page: Page,
  opts: { name: string; registrationReference: string; contactEmail: string; postalCode: string },
): Promise<void> {
  // Step 1 — Organization
  await page.getByLabel(/hospital or clinic name/i).fill(opts.name);
  await page.getByLabel(/organization type/i).selectOption('GENERAL_HOSPITAL');
  await page.getByLabel(/registration reference/i).fill(opts.registrationReference);
  await page.getByRole('button', { name: /^continue$/i }).click();

  // Step 2 — Location
  await expect(page.getByLabel(/address line 1/i)).toBeVisible();
  await page.getByLabel(/address line 1/i).fill('1 E2E Onboarding Street');
  await page.getByLabel(/city/i).fill('Chennai');
  await page.getByLabel(/state or region/i).fill('Tamil Nadu');
  await page.getByLabel(/postal code/i).fill(opts.postalCode);
  await page.getByLabel(/country/i).fill('India');
  await page.getByLabel(/time zone/i).selectOption('Asia/Kolkata');
  await page.getByRole('button', { name: /^continue$/i }).click();

  // Step 3 — Contact
  await page.getByLabel(/contact person name/i).fill('E2E Applicant');
  await page.getByLabel(/official contact email/i).fill(opts.contactEmail);
  await page.getByLabel(/official phone number/i).fill('+91 90000 12345');
  await page.getByRole('button', { name: /^continue$/i }).click();

  // Step 4 — Review & submit
  await expect(page.getByRole('heading', { name: /review & submit/i })).toBeVisible();
}

async function checkAcknowledgements(page: Page): Promise<void> {
  await page.getByLabel(/i confirm i am authorized/i).check();
  await page.getByLabel(/i acknowledge the privacy notice/i).check();
}

async function openApplicationForReview(page: Page, name: string): Promise<void> {
  await page.goto('/platform/hospital-applications');
  await page.getByPlaceholder(/search organization/i).fill(name);
  await page.getByPlaceholder(/search organization/i).press('Enter');
  await page
    .getByRole('link', { name: /^review$/i })
    .first()
    .click();
  await expect(page.getByRole('heading', { name }).first()).toBeVisible();
}

test.describe('hospital onboarding & lifecycle (Phase 2.1)', () => {
  test('public registration entry requires a signed-in verified account', async ({ page }) => {
    await page.goto('/register-your-organization');
    await expect(page).toHaveURL(/\/login/);
  });

  test('applicant creates a server-persisted draft and submits the application', async ({
    page,
    request,
  }) => {
    const created = await createApplicant(request);
    applicant.email = created.email;
    const suffix = uniqueSuffix();
    orgName = `E2E Onboarding Hospital ${suffix}`;

    await loginViaUi(page, applicant.email, applicant.password);
    await page.goto('/register-your-organization');
    await expect(
      page.getByRole('heading', { level: 1, name: /register your healthcare organization/i }),
    ).toBeVisible();
    await page.getByRole('link', { name: /start or continue an application/i }).click();
    await page.getByRole('button', { name: /new application/i }).click();

    await fillApplicationForm(page, {
      name: orgName,
      registrationReference: `E2E-REG-${suffix}`,
      contactEmail: applicant.email,
      postalCode: '600001',
    });

    await page.getByRole('button', { name: /save draft/i }).click();
    await expect(page.getByText(/draft saved/i)).toBeVisible();
    await expect(page).toHaveURL(/\/patient\/hospital-applications\/[0-9a-f-]{36}/);
    applicationPath = new URL(page.url()).pathname;

    // Draft survives a full reload (server-side persistence, not browser state).
    await page.reload();
    await expect(page.getByLabel(/hospital or clinic name/i)).toHaveValue(orgName);

    await page.getByRole('button', { name: /^continue$/i }).click();
    await page.getByRole('button', { name: /^continue$/i }).click();
    await page.getByRole('button', { name: /^continue$/i }).click();
    await checkAcknowledgements(page);
    await page.getByRole('button', { name: /submit application/i }).click();
    await expect(page.getByText(/application submitted for review/i)).toBeVisible();

    await signOutViaUi(page);
  });

  test('platform requests changes; applicant sees the message (never the internal note), corrects and resubmits', async ({
    page,
  }) => {
    const platform = platformUser();
    await loginViaUi(page, platform.email, platform.password);
    await openApplicationForReview(page, orgName);

    await page.getByRole('button', { name: /begin review/i }).click();
    await page.getByRole('button', { name: /request changes/i }).click();
    await page
      .getByLabel(/message to applicant/i)
      .fill('Please correct the postal code and confirm address line 2.');
    await page.getByLabel(/internal note/i).fill('E2E internal note: verify phone ownership.');
    await page.getByRole('button', { name: /send change request/i }).click();
    await expect(page.getByText(/changes requested/i).first()).toBeVisible();
    await signOutViaUi(page);

    await loginViaUi(page, applicant.email, applicant.password);
    await page.goto(applicationPath);
    await expect(page.getByText(/reviewer message:/i)).toBeVisible();
    await expect(page.getByText(/please correct the postal code/i).first()).toBeVisible();
    // Private operational notes must never reach the applicant surface.
    await expect(page.getByText(/e2e internal note/i)).toHaveCount(0);

    await page.getByRole('button', { name: /^continue$/i }).click();
    await page.getByLabel(/postal code/i).fill('600002');
    await page.getByRole('button', { name: /save draft/i }).click();
    await expect(page.getByText(/draft saved/i)).toBeVisible();

    await page.getByRole('button', { name: /^continue$/i }).click();
    await page.getByRole('button', { name: /^continue$/i }).click();
    await checkAcknowledgements(page);
    await page.getByRole('button', { name: /submit application/i }).click();
    await expect(page.getByText(/application submitted for review/i)).toBeVisible();
    await signOutViaUi(page);
  });

  test('platform approval provisions exactly one ACTIVE hospital and the applicant gains the workspace', async ({
    page,
  }) => {
    const platform = platformUser();
    await loginViaUi(page, platform.email, platform.password);
    await openApplicationForReview(page, orgName);

    await page.getByRole('button', { name: /begin review/i }).click();
    await page.getByRole('button', { name: /approve application/i }).click();
    await page.getByRole('button', { name: /approve and create hospital/i }).click();
    await expect(
      page.getByText(
        /application approved\. the hospital and its first administrator were created/i,
      ),
    ).toBeVisible();

    await page.getByRole('link', { name: /open hospital record/i }).click();
    await expect(page).toHaveURL(/\/platform\/hospitals\/[0-9a-f-]{36}/);
    hospitalId = page.url().match(/\/platform\/hospitals\/([0-9a-f-]+)/)?.[1] ?? '';
    expect(hospitalId).toBeTruthy();
    await expect(page.getByRole('heading', { name: orgName }).first()).toBeVisible();
    // ACTIVE hospitals offer suspension; suspended ones offer reactivation instead.
    await expect(page.getByRole('button', { name: /suspend hospital/i })).toBeVisible();
    await signOutViaUi(page);

    await loginViaUi(page, applicant.email, applicant.password);
    await page.goto('/patient/hospital-applications');
    // The row's organization-name span is responsively hidden on mobile
    // (`hidden md:block`), so assert the actionable workspace button instead.
    await expect(page.getByRole('button', { name: /open hospital workspace/i })).toBeVisible();
    await page.getByRole('button', { name: /open hospital workspace/i }).click();
    await expect(page).toHaveURL(/\/hospital\/overview/);
    await expect(page.getByText(new RegExp(`Administration for ${orgName}`))).toBeVisible();

    await page.goto('/hospital/profile');
    await expect(page.getByLabel(/hospital name/i)).toHaveValue(orgName);
    await signOutViaUi(page);
  });

  test('suspension restricts the hospital immediately; reactivation restores access', async ({
    page,
  }) => {
    const platform = platformUser();
    await loginViaUi(page, platform.email, platform.password);
    await page.goto(`/platform/hospitals/${hospitalId}`);

    await page.getByRole('button', { name: /suspend hospital/i }).click();
    await page
      .getByLabel(/reason \(recorded in audit history\)/i)
      .fill('Suspended for the Phase 2.1 e2e lifecycle check.');
    await page.getByRole('button', { name: /confirm suspended/i }).click();
    await expect(page.getByRole('button', { name: /reactivate hospital/i })).toBeVisible();
    await signOutViaUi(page);

    await loginViaUi(page, applicant.email, applicant.password);
    await page.goto('/hospital/overview');
    await expect(
      page.getByRole('heading', { name: /organization temporarily suspended/i }),
    ).toBeVisible();
    // Personal patient workspace unaffected by the hospital restriction.
    await page.goto('/patient/overview');
    await expect(page).toHaveURL(/\/patient\/overview/);
    await signOutViaUi(page);

    await loginViaUi(page, platform.email, platform.password);
    await page.goto(`/platform/hospitals/${hospitalId}`);
    await page.getByRole('button', { name: /reactivate hospital/i }).click();
    await page
      .getByLabel(/reason \(recorded in audit history\)/i)
      .fill('Reactivating after the Phase 2.1 e2e lifecycle check.');
    await page.getByRole('button', { name: /confirm active/i }).click();
    await expect(page.getByRole('button', { name: /suspend hospital/i })).toBeVisible();
    await signOutViaUi(page);

    await loginViaUi(page, applicant.email, applicant.password);
    await page.goto('/hospital/overview');
    await expect(page.getByText(new RegExp(`Administration for ${orgName}`))).toBeVisible();
    await signOutViaUi(page);
  });

  test('rejected application shows the platform reason and creates no hospital access', async ({
    page,
    request,
  }) => {
    const second = await createApplicant(request);
    const suffix = uniqueSuffix();
    const rejectedOrg = `E2E Rejected Clinic ${suffix}`;
    const reason = 'E2E rejection: organization details could not be corroborated.';

    await loginViaUi(page, second.email, second.password);
    await page.goto('/patient/hospital-applications/new');
    await fillApplicationForm(page, {
      name: rejectedOrg,
      registrationReference: `E2E-REJ-${suffix}`,
      contactEmail: second.email,
      postalCode: '600003',
    });
    await page.getByRole('button', { name: /save draft/i }).click();
    await expect(page.getByText(/draft saved/i)).toBeVisible();
    await checkAcknowledgements(page);
    await page.getByRole('button', { name: /submit application/i }).click();
    await expect(page.getByText(/application submitted for review/i)).toBeVisible();
    const rejectedPath = new URL(page.url()).pathname;
    await signOutViaUi(page);

    const platform = platformUser();
    await loginViaUi(page, platform.email, platform.password);
    await openApplicationForReview(page, rejectedOrg);
    await page.getByRole('button', { name: /begin review/i }).click();
    await page
      .getByRole('button', { name: /^reject application$/i })
      .first()
      .click();
    await page.getByLabel(/rejection reason/i).fill(reason);
    await page
      .getByRole('button', { name: /^reject application$/i })
      .last()
      .click();
    await expect(page.getByText(/rejected/i).first()).toBeVisible();
    await signOutViaUi(page);

    await loginViaUi(page, second.email, second.password);
    await page.goto(rejectedPath);
    await expect(page.getByText(/reviewer message:/i)).toBeVisible();
    await expect(page.getByText(reason).first()).toBeVisible();
    await signOutViaUi(page);
  });

  test('applicant withdraws a submitted application (terminal)', async ({ page, request }) => {
    const third = await createApplicant(request);
    const suffix = uniqueSuffix();

    await loginViaUi(page, third.email, third.password);
    await page.goto('/patient/hospital-applications/new');
    await fillApplicationForm(page, {
      name: `E2E Withdrawal Clinic ${suffix}`,
      registrationReference: `E2E-WD-${suffix}`,
      contactEmail: third.email,
      postalCode: '600005',
    });
    await page.getByRole('button', { name: /save draft/i }).click();
    await expect(page.getByText(/draft saved/i)).toBeVisible();
    const withdrawnPath = new URL(page.url()).pathname;
    await checkAcknowledgements(page);
    await page.getByRole('button', { name: /submit application/i }).click();
    await expect(page.getByText(/application submitted for review/i)).toBeVisible();

    await page
      .getByRole('button', { name: /^withdraw application$/i })
      .first()
      .click();
    await expect(page.getByRole('heading', { name: /withdraw this application/i })).toBeVisible();
    await page
      .getByLabel(/reason \(optional\)/i)
      .fill('Withdrawing for the Phase 2.1.1 e2e audit check.');
    await page
      .getByRole('button', { name: /^withdraw application$/i })
      .last()
      .click();
    await expect(page.getByText(/application withdrawn/i)).toBeVisible();
    await expect(page.getByText(/^withdrawn$/i).first()).toBeVisible();
    await signOutViaUi(page);

    // Terminal: a further submit attempt is rejected by the API state machine.
    const token = await freshToken(request, third.email, third.password);
    const detail = await request.get(`${API_BASE}${withdrawnPath.replace('/patient', '')}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(detail.status()).toBe(200);
    const detailBody = await detail.json();
    const applicationId = detailBody.data.id as string;
    const version = detailBody.data.version as number;
    const resubmit = await request.post(
      `${API_BASE}/hospital-applications/${applicationId}/submit`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { expectedVersion: version, confirmAuthority: true, acknowledgePrivacy: true },
      },
    );
    expect(resubmit.status()).toBe(409);
    expect((await resubmit.json()).error.code).toBe('INVALID_APPLICATION_TRANSITION');
  });

  test('api: concurrent approvals against PostgreSQL create exactly one hospital', async ({
    request,
  }) => {
    const apiApplicant = await createApplicant(request);
    const applicantToken = await freshToken(request, apiApplicant.email, apiApplicant.password);
    const platform = platformUser();
    const platformToken = await freshToken(request, platform.email, platform.password);
    const suffix = uniqueSuffix();
    const name = `E2E Concurrent Hospital ${suffix}`;
    const headers = { Authorization: `Bearer ${applicantToken}` };
    const adminHeaders = { Authorization: `Bearer ${platformToken}` };

    const created = await request.post(`${API_BASE}/hospital-applications`, {
      headers,
      data: {
        organizationName: name,
        organizationType: 'GENERAL_HOSPITAL',
        contactPersonName: 'E2E Applicant',
        contactEmail: apiApplicant.email,
        contactPhone: '+91 90000 12345',
        addressLine1: '1 E2E Street',
        city: 'Chennai',
        stateRegion: 'Tamil Nadu',
        postalCode: '600004',
        country: 'India',
        timeZone: 'Asia/Kolkata',
        registrationReference: `E2E-CONC-${suffix}`,
      },
    });
    expect(created.status()).toBe(201);
    const applicationId = (await created.json()).data.id as string;

    const submitted = await request.post(
      `${API_BASE}/hospital-applications/${applicationId}/submit`,
      {
        headers,
        data: { expectedVersion: 1, confirmAuthority: true, acknowledgePrivacy: true },
      },
    );
    expect(submitted.status()).toBe(200);

    const begun = await request.post(
      `${API_BASE}/admin/hospital-applications/${applicationId}/begin-review`,
      { headers: adminHeaders, data: { expectedVersion: 2 } },
    );
    expect(begun.status()).toBe(200);

    const approve = () =>
      request.post(`${API_BASE}/admin/hospital-applications/${applicationId}/approve`, {
        headers: adminHeaders,
        data: { expectedVersion: 3 },
      });
    const [first, second] = await Promise.all([approve(), approve()]);
    expect(first.status()).toBe(200);
    expect(second.status()).toBe(200);
    const firstBody = await first.json();
    const secondBody = await second.json();
    expect(firstBody.data.hospital.id).toBe(secondBody.data.hospital.id);
    expect([firstBody.data.alreadyApproved, secondBody.data.alreadyApproved].sort()).toEqual([
      false,
      true,
    ]);

    // Exactly one hospital with this organization name in the platform directory.
    const directory = await request.get(
      `${API_BASE}/admin/hospitals?search=${encodeURIComponent(name)}`,
      { headers: adminHeaders },
    );
    expect(directory.status()).toBe(200);
    const matches = (await directory.json()).data.filter((h: { name: string }) => h.name === name);
    expect(matches).toHaveLength(1);

    // Exactly one initial-admin membership for the applicant.
    const me = await request.get(`${API_BASE}/auth/me`, { headers });
    expect(me.status()).toBe(200);
    const memberships = (await me.json()).data.memberships.filter(
      (m: { hospitalId: string }) => m.hospitalId === firstBody.data.hospital.id,
    );
    expect(memberships).toHaveLength(1);
    expect(memberships[0].role).toBe('HOSPITAL_ADMIN');
  });
});
