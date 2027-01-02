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
 * Phase 2.2 browser journeys (J1–J17): department management, staff
 * invitations (create/accept/decline/rotate/revoke), membership lifecycle
 * (suspend/reactivate/revoke, department assignment), tenant isolation
 * and overview counts. Emulator-backed staging like workspaces.spec.ts:
 * skips wholesale when unseeded, and every test builds its own fixtures
 * with unique names/emails because both Playwright projects share one
 * seeded database. Seeded users' memberships are never mutated.
 */
test.describe.configure({ mode: 'serial' });

let seed: SeedMarker;
let users: NonNullable<SeedMarker['users']>;
let hospitalAId: string;
let counter = 0;

test.beforeAll(async () => {
  seed = readSeedMarker();
  test.skip(
    !seed.seeded || !seed.users || !seed.hospitals,
    `e2e staging not seeded: ${seed.reason ?? 'unknown reason'}`,
  );
  users = seed.users!;
  hospitalAId = seed.hospitals!.aId;
});

function uniq(label: string): string {
  counter += 1;
  return `${label} ${Date.now().toString(36)}${counter.toString(36)}`;
}

function inviteeEmail(): string {
  return `journey22-${uniq('').replace(/\s/g, '')}@example.test`;
}

async function bearerHeaders(
  request: APIRequestContext,
  email: string,
): Promise<Record<string, string>> {
  const seeded = users[email]!;
  const { idToken } = await signUpOrIn(request, seeded.email, seeded.password);
  return { Authorization: `Bearer ${idToken}` };
}

async function adminAHeaders(request: APIRequestContext) {
  return bearerHeaders(request, 'e2e.admin.a@vozavira.test');
}

interface CreatedDepartment {
  id: string;
  name: string;
}

async function apiCreateDepartment(
  request: APIRequestContext,
  headers: Record<string, string>,
  name: string,
): Promise<CreatedDepartment> {
  const res = await request.post(`${API_BASE}/hospitals/${hospitalAId}/departments`, {
    headers,
    data: { name },
  });
  expect(res.status(), `create department failed: ${await res.text()}`).toBe(201);
  const body = (await res.json()) as { data: CreatedDepartment };
  return body.data;
}

interface CreatedInvitation {
  invitationId: string;
  invitationPath: string;
}

async function apiCreateInvitation(
  request: APIRequestContext,
  headers: Record<string, string>,
  input: { email: string; role: 'DOCTOR' | 'RECEPTIONIST'; departmentIds: string[] },
): Promise<CreatedInvitation> {
  const res = await request.post(`${API_BASE}/hospitals/${hospitalAId}/staff-invitations`, {
    headers,
    data: input,
  });
  expect(res.status(), `create invitation failed: ${await res.text()}`).toBe(201);
  const body = (await res.json()) as {
    data: { invitation: { id: string }; invitationPath: string };
  };
  return { invitationId: body.data.invitation.id, invitationPath: body.data.invitationPath };
}

async function findMembershipId(
  request: APIRequestContext,
  headers: Record<string, string>,
  email: string,
): Promise<string> {
  const res = await request.get(
    `${API_BASE}/hospitals/${hospitalAId}/staff?search=${encodeURIComponent(email)}&page=1&pageSize=5`,
    { headers },
  );
  expect(res.status(), `staff search failed: ${await res.text()}`).toBe(200);
  const body = (await res.json()) as {
    data: Array<{ membershipId: string; email: string }>;
  };
  const found =
    body.data.find((i) => i.email.toLowerCase() === email.toLowerCase()) ?? body.data[0];
  if (!found) throw new Error(`membership not found for ${email}`);
  return found.membershipId;
}

/** Creates an emulator user with a verified email and a synced backend profile. */
async function createVerifiedUser(request: APIRequestContext, email: string): Promise<void> {
  const first = await signUpOrIn(request, email, E2E_PASSWORD);
  await markEmailVerified(request, first.localId);
  const second = await signUpOrIn(request, email, E2E_PASSWORD);
  await syncWithBackend(request, second.idToken);
}

/** Ages an invitation fixture in the test database (the only way to time-travel TTL). */
async function expireInvitationInDb(invitationId: string): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  test.skip(!databaseUrl, 'DATABASE_URL required to age the invitation fixture');
  if (!databaseUrl) throw new Error('DATABASE_URL missing'); // test.skip throws above in Playwright
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    await prisma.hospitalStaffInvitation.update({
      where: { id: invitationId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
  } finally {
    await prisma.$disconnect();
  }
}

async function confirmSensitiveDialog(
  page: Page,
  confirmLabel: string,
  opts: { reason?: string; checkbox?: boolean } = {},
): Promise<void> {
  const dialog = page.getByRole('dialog');
  if (opts.reason !== undefined) {
    await dialog.getByLabel(/reason \(recorded in audit history\)/i).fill(opts.reason);
  }
  if (opts.checkbox !== false) {
    await dialog.getByLabel(/i understand/i).check();
  }
  await dialog.getByRole('button', { name: confirmLabel }).click();
}

async function loginAs(page: Page, email: string): Promise<void> {
  await loginViaUi(page, email, E2E_PASSWORD);
}

const ADMIN_A = 'e2e.admin.a@vozavira.test';
const ADMIN_B = 'e2e.admin.b@vozavira.test';

test.describe('Phase 2.2 — departments', () => {
  test('J1: admin creates a department and sees it listed with its code', async ({ page }) => {
    const name = uniq('Cardiology');
    const code = `E2E-${Date.now().toString(36).toUpperCase()}`;
    await loginAs(page, ADMIN_A);
    await page.goto('/hospital/departments');
    await page.getByRole('button', { name: /^create department$/i }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/department name/i).fill(name);
    await dialog.getByLabel(/code \(optional\)/i).fill(code);
    await dialog.getByRole('button', { name: /^create department$/i }).click();

    const row = page.locator('tr', { hasText: name });
    await expect(row).toBeVisible();
    await expect(row).toContainText(code);
    await expect(row).toContainText('ACTIVE');
  });

  test('J2: admin edits a department name', async ({ page, request }) => {
    const headers = await adminAHeaders(request);
    const created = await apiCreateDepartment(request, headers, uniq('RenameMe'));
    const newName = uniq('Renamed');

    await loginAs(page, ADMIN_A);
    await page.goto('/hospital/departments');
    await page.getByLabel(/search departments/i).fill(created.name);
    await page
      .locator('tr', { hasText: created.name })
      .getByRole('button', { name: /^edit$/i })
      .click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/department name/i).fill(newName);
    await dialog.getByRole('button', { name: /save changes/i }).click();

    await page.getByLabel(/search departments/i).fill(newName);
    await expect(page.locator('tr', { hasText: newName })).toBeVisible();
  });

  test('J3: duplicate department name (case/whitespace variant) is rejected', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const created = await apiCreateDepartment(request, headers, uniq('DupDept'));

    await loginAs(page, ADMIN_A);
    await page.goto('/hospital/departments');
    await page.getByRole('button', { name: /^create department$/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel(/department name/i)
      .fill(`  ${created.name.toUpperCase().replace(/\s+/g, '   ')}  `);
    await dialog.getByRole('button', { name: /^create department$/i }).click();

    await expect(dialog.getByRole('alert')).toContainText(/already exists in this hospital/i);
  });

  test('J4: a department with assigned staff cannot be archived', async ({ page, request }) => {
    const headers = await adminAHeaders(request);
    const department = await apiCreateDepartment(request, headers, uniq('BusyDept'));
    const email = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email,
      role: 'DOCTOR',
      departmentIds: [department.id],
    });
    await createVerifiedUser(request, email);
    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await page.getByRole('button', { name: /accept invitation/i }).click();
    await page.waitForURL(/\/doctor\/overview/, { timeout: 20_000 });

    await signOutViaUi(page);
    await loginAs(page, ADMIN_A);
    await page.goto('/hospital/departments');
    await page.getByLabel(/search departments/i).fill(department.name);
    await page
      .locator('tr', { hasText: department.name })
      .getByRole('button', { name: /^archive$/i })
      .click();
    await confirmSensitiveDialog(page, 'Archive department', { checkbox: true });

    await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
      /cannot be archived yet/i,
    );
  });

  test('J18: admin archives an unused department and restores it (non-destructive)', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const department = await apiCreateDepartment(request, headers, uniq('ArchiveMe'));

    await loginAs(page, ADMIN_A);
    await page.goto('/hospital/departments');
    await page.getByLabel(/search departments/i).fill(department.name);
    const row = page.locator('tr', { hasText: department.name });
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: /^archive$/i }).click();
    await confirmSensitiveDialog(page, 'Archive department', {
      reason: 'Consolidating services during e2e journey.',
      checkbox: true,
    });
    await expect(page.getByText(/department archived/i)).toBeVisible();
    await expect(row).toContainText('ARCHIVED');
    await expect(row.getByRole('button', { name: /^edit$/i })).toBeDisabled();

    await row.getByRole('button', { name: /^restore$/i }).click();
    await confirmSensitiveDialog(page, 'Restore department', {
      reason: 'Service reopened during e2e journey.',
      checkbox: true,
    });
    await expect(page.getByText(/department restored to active/i)).toBeVisible();
    await expect(row).toContainText('ACTIVE');

    // Persisted end state (not just the notice): ACTIVE again, version moved.
    const res = await request.get(
      `${API_BASE}/hospitals/${hospitalAId}/departments/${department.id}`,
      { headers },
    );
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { data: { status: string; version: number } };
    expect(body.data.status).toBe('ACTIVE');
    expect(body.data.version).toBeGreaterThan(1);
  });
});

test.describe('Phase 2.2 — staff invitations', () => {
  test('J5: admin-created invitation shows a one-time fragment link that is never rendered again', async ({
    page,
    request,
  }) => {
    const email = inviteeEmail();
    await loginAs(page, ADMIN_A);
    await page.goto('/hospital/invitations');
    await page.getByRole('button', { name: /invite staff member/i }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/invited email address/i).fill(email);
    await dialog.getByLabel(/role/i).selectOption('RECEPTIONIST');
    await dialog.getByRole('button', { name: /create invitation link/i }).click();

    await expect(page.getByRole('heading', { name: /invitation link created/i })).toBeVisible();
    const linkInput = page.getByLabel('Invitation link', { exact: true });
    const link = await linkInput.inputValue();
    expect(link).toContain('#token=');
    const rawToken = link.split('#token=')[1]!;

    await page.reload();
    await expect(page.locator(`input[value*="${rawToken}"]`)).toHaveCount(0);

    await createVerifiedUser(request, email);
    await signOutViaUi(page);
    await loginAs(page, email);
    await page.goto(link);
    await expect(page.getByText(/invited to join/i)).toBeVisible();
  });

  test('J6: invitee accepts a doctor invitation, fragment token is stripped, link cannot be reused', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const department = await apiCreateDepartment(request, headers, uniq('AcceptDept'));
    const email = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email,
      role: 'DOCTOR',
      departmentIds: [department.id],
    });
    await createVerifiedUser(request, email);

    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await expect(page.getByText(/invited to join e2e city general/i)).toBeVisible();
    await expect(page.getByText(department.name)).toBeVisible();
    expect(page.url()).not.toContain('#token=');

    await page.getByRole('button', { name: /accept invitation/i }).click();
    await page.waitForURL(/\/doctor\/overview/, { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: /hospital affiliation/i })).toBeVisible();
    await expect(page.getByText(department.name)).toBeVisible();

    await page.goto(invitation.invitationPath);
    await expect(page.getByRole('heading', { name: /invitation link is invalid/i })).toBeVisible();
  });

  test('J7: an expired invitation link shows the distinct expired state', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const email = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email,
      role: 'RECEPTIONIST',
      departmentIds: [],
    });
    await expireInvitationInDb(invitation.invitationId);
    await createVerifiedUser(request, email);

    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await expect(page.getByRole('heading', { name: /invitation has expired/i })).toBeVisible();
  });

  test('J8: a different verified email cannot accept; the invited account still can', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const department = await apiCreateDepartment(request, headers, uniq('MismatchDept'));
    const invitedEmail = inviteeEmail();
    const otherEmail = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email: invitedEmail,
      role: 'DOCTOR',
      departmentIds: [department.id],
    });
    await createVerifiedUser(request, invitedEmail);
    await createVerifiedUser(request, otherEmail);

    await loginAs(page, otherEmail);
    await page.goto(invitation.invitationPath);
    await expect(page.getByText(/invited to join/i)).toBeVisible();
    await page.getByRole('button', { name: /accept invitation/i }).click();
    await expect(page.getByRole('alert')).toContainText(/different email/i);

    // The accept route renders outside the workspace layout (no account
    // menu); sign out from the patient workspace instead.
    await page.goto('/patient/overview');
    await expect(page.getByLabel('Account menu')).toBeVisible();
    await signOutViaUi(page);
    await loginAs(page, invitedEmail);
    await page.goto(invitation.invitationPath);
    await page.getByRole('button', { name: /accept invitation/i }).click();
    await page.waitForURL(/\/doctor\/overview/, { timeout: 20_000 });
  });

  test('J19: an unverified invitee sees the distinct verify-email state and the link stays usable', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const email = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email,
      role: 'RECEPTIONIST',
      departmentIds: [],
    });
    // The account exists and is backend-synced, but the email is NOT verified.
    const first = await signUpOrIn(request, email, E2E_PASSWORD);
    await syncWithBackend(request, first.idToken);

    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await expect(page.getByRole('heading', { name: /verify your email first/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /accept invitation/i })).toHaveCount(0);

    // The unverified visit must not consume the invitation: after email
    // verification the very same link accepts.
    await page.goto('/patient/overview');
    await expect(page.getByLabel('Account menu')).toBeVisible();
    await signOutViaUi(page);
    await markEmailVerified(request, first.localId);
    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await page.getByRole('button', { name: /accept invitation/i }).click();
    await page.waitForURL(/\/receptionist\/overview/, { timeout: 20_000 });
  });

  test('J9: a doctor invitation without a department is rejected in the dialog', async ({
    page,
  }) => {
    await loginAs(page, ADMIN_A);
    await page.goto('/hospital/invitations');
    await page.getByRole('button', { name: /invite staff member/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/invited email address/i).fill(inviteeEmail());
    await dialog.getByLabel(/role/i).selectOption('DOCTOR');
    // The dialog rejects before submit: explanatory message + disabled
    // submit (the API independently returns 400 for the same payload).
    await expect(dialog.getByText(/join at least one department/i)).toBeVisible();
    await expect(dialog.getByRole('button', { name: /create invitation link/i })).toBeDisabled();
  });

  test('J10: rotating an invitation kills the old link and the new link works', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const email = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email,
      role: 'RECEPTIONIST',
      departmentIds: [],
    });
    await createVerifiedUser(request, email);

    await loginAs(page, ADMIN_A);
    await page.goto('/hospital/invitations');
    // Pending invitations are cards (the Card component renders a
    // <section>); take the nearest ancestor of the email text that
    // contains action buttons.
    const rotateCard = page
      .getByText(email, { exact: true })
      .first()
      .locator('xpath=ancestor::*[.//button][1]');
    await rotateCard.getByRole('button', { name: /rotate link/i }).click();
    await confirmSensitiveDialog(page, 'Rotate link', { checkbox: true });
    await expect(page.getByRole('heading', { name: /invitation link rotated/i })).toBeVisible();
    const newLink = await page.getByLabel('Invitation link', { exact: true }).inputValue();
    expect(newLink).toContain('#token=');

    // The rotated-link dialog is modal (account menu unreachable behind
    // it); reload like J5 does after capturing the link, then sign out.
    await page.reload();
    await signOutViaUi(page);
    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await expect(page.getByRole('heading', { name: /invitation link is invalid/i })).toBeVisible();
    await page.goto(newLink);
    // Same route, hash-only change: the browser does not remount the
    // accept page, so force a full load to read the rotated token.
    await page.reload();
    await expect(page.getByText(/invited to join/i)).toBeVisible();
    await page.getByRole('button', { name: /accept invitation/i }).click();
    await page.waitForURL(/\/receptionist\/overview/, { timeout: 20_000 });
  });

  test('J11: revoking an invitation kills the link with an audit reason', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const email = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email,
      role: 'RECEPTIONIST',
      departmentIds: [],
    });
    await createVerifiedUser(request, email);

    await loginAs(page, ADMIN_A);
    await page.goto('/hospital/invitations');
    const revokeCard = page
      .getByText(email, { exact: true })
      .first()
      .locator('xpath=ancestor::*[.//button][1]');
    await revokeCard.getByRole('button', { name: /^revoke$/i }).click();
    await confirmSensitiveDialog(page, 'Revoke invitation', {
      reason: 'Sent to the wrong address during e2e setup.',
      checkbox: true,
    });
    await expect(page.getByText(/invitation revoked/i)).toBeVisible();

    await signOutViaUi(page);
    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await expect(page.getByRole('heading', { name: /invitation link is invalid/i })).toBeVisible();
  });

  test('J17: invitee can decline; the link then becomes invalid', async ({ page, request }) => {
    const headers = await adminAHeaders(request);
    const email = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email,
      role: 'RECEPTIONIST',
      departmentIds: [],
    });
    await createVerifiedUser(request, email);

    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await page.getByRole('button', { name: /^decline$/i }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /yes, decline/i })
      .click();
    await expect(page.getByRole('heading', { name: /invitation declined/i })).toBeVisible();

    await page.goto(invitation.invitationPath);
    // Same-document hash-only change: reload so the accept page remounts
    // and re-reads the (now declined) token.
    await page.reload();
    await expect(page.getByRole('heading', { name: /invitation link is invalid/i })).toBeVisible();
  });
});

test.describe('Phase 2.2 — membership lifecycle & assignments', () => {
  test('J12: suspend blocks the doctor workspace with an explanation; reactivation restores it', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const department = await apiCreateDepartment(request, headers, uniq('LifecycleDept'));
    const email = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email,
      role: 'DOCTOR',
      departmentIds: [department.id],
    });
    await createVerifiedUser(request, email);
    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await page.getByRole('button', { name: /accept invitation/i }).click();
    await page.waitForURL(/\/doctor\/overview/, { timeout: 20_000 });

    const membershipId = await findMembershipId(request, headers, email);
    await signOutViaUi(page);
    await loginAs(page, ADMIN_A);
    await page.goto(`/hospital/staff/${membershipId}`);
    await page.getByRole('button', { name: /suspend membership/i }).click();
    await confirmSensitiveDialog(page, 'Confirm suspension', {
      reason: 'Credentials under review during e2e journey.',
      checkbox: true,
    });
    await expect(page.getByText('SUSPENDED', { exact: true }).first()).toBeVisible();

    await signOutViaUi(page);
    await loginAs(page, email);
    await page.goto('/doctor/overview');
    await expect(page.getByText(/membership is suspended/i)).toBeVisible();

    await signOutViaUi(page);
    await loginAs(page, ADMIN_A);
    await page.goto(`/hospital/staff/${membershipId}`);
    await page.getByRole('button', { name: /reactivate membership/i }).click();
    await confirmSensitiveDialog(page, 'Confirm reactivation', {
      reason: 'Credentials verified; restoring access.',
      checkbox: true,
    });
    await expect(page.getByRole('button', { name: /suspend membership/i })).toBeVisible();

    await signOutViaUi(page);
    await loginAs(page, email);
    await page.goto('/doctor/overview');
    await expect(page.getByRole('heading', { name: /hospital affiliation/i })).toBeVisible();
  });

  test('J13: revoking a membership is permanent and explains itself to the staff member', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const email = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email,
      role: 'RECEPTIONIST',
      departmentIds: [],
    });
    await createVerifiedUser(request, email);
    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await page.getByRole('button', { name: /accept invitation/i }).click();
    await page.waitForURL(/\/receptionist\/overview/, { timeout: 20_000 });

    const membershipId = await findMembershipId(request, headers, email);
    await signOutViaUi(page);
    await loginAs(page, ADMIN_A);
    await page.goto(`/hospital/staff/${membershipId}`);
    await page.getByRole('button', { name: /revoke membership/i }).click();
    await confirmSensitiveDialog(page, 'Confirm revocation', {
      reason: 'Left the organization; access removed.',
      checkbox: true,
    });
    await expect(page.getByText('REVOKED', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /reactivate membership/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /suspend membership/i })).toHaveCount(0);

    await signOutViaUi(page);
    await loginAs(page, email);
    await page.goto('/receptionist/overview');
    await expect(page.getByText(/membership was revoked/i)).toBeVisible();
  });

  test('J14: admin reassigns a doctor between departments; removing the last one is blocked', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const deptA = await apiCreateDepartment(request, headers, uniq('AssignA'));
    const deptB = await apiCreateDepartment(request, headers, uniq('AssignB'));
    const email = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email,
      role: 'DOCTOR',
      departmentIds: [deptA.id],
    });
    await createVerifiedUser(request, email);
    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await page.getByRole('button', { name: /accept invitation/i }).click();
    await page.waitForURL(/\/doctor\/overview/, { timeout: 20_000 });

    const membershipId = await findMembershipId(request, headers, email);
    await signOutViaUi(page);
    await loginAs(page, ADMIN_A);
    await page.goto(`/hospital/staff/${membershipId}`);
    await page.getByRole('button', { name: /manage departments/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(new RegExp(deptA.name)).uncheck();
    await dialog.getByLabel(new RegExp(deptB.name)).check();
    await dialog.getByRole('button', { name: /save assignments/i }).click();
    await expect(page.getByText(deptB.name).first()).toBeVisible();

    // Reload so the second dialog definitely starts from server-fresh
    // assignments rather than the mutation's cache-update timing.
    await page.reload();
    await page.getByRole('button', { name: /manage departments/i }).click();
    const dialog2 = page.getByRole('dialog');
    await dialog2.getByLabel(new RegExp(deptB.name)).uncheck();
    // Pre-submit rejection: explanatory alert + disabled Save (the API
    // independently enforces the same rule).
    await expect(dialog2.getByRole('alert').first()).toContainText(
      /must belong to at least one department/i,
    );
    await expect(dialog2.getByRole('button', { name: /save assignments/i })).toBeDisabled();
  });

  test('J20: an already-signed-in doctor sees the restricted state on reload after suspension, with no department data', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const department = await apiCreateDepartment(request, headers, uniq('MidSessionDept'));
    const email = inviteeEmail();
    const invitation = await apiCreateInvitation(request, headers, {
      email,
      role: 'DOCTOR',
      departmentIds: [department.id],
    });
    await createVerifiedUser(request, email);
    await loginAs(page, email);
    await page.goto(invitation.invitationPath);
    await page.getByRole('button', { name: /accept invitation/i }).click();
    await page.waitForURL(/\/doctor\/overview/, { timeout: 20_000 });
    await expect(page.getByText(department.name)).toBeVisible();

    // Suspend the membership through the API while the doctor's browser
    // session stays open (no sign-out on the doctor side).
    const membershipId = await findMembershipId(request, headers, email);
    const detailRes = await request.get(
      `${API_BASE}/hospitals/${hospitalAId}/staff/${membershipId}`,
      { headers },
    );
    expect(detailRes.status(), `staff detail failed: ${await detailRes.text()}`).toBe(200);
    const detail = (await detailRes.json()) as { data: { lifecycleVersion: number } };
    const suspendRes = await request.post(
      `${API_BASE}/hospitals/${hospitalAId}/staff/${membershipId}/suspend`,
      {
        headers,
        data: {
          expectedVersion: detail.data.lifecycleVersion,
          reason: 'Credentials under review during e2e journey.',
        },
      },
    );
    expect(suspendRes.status(), `suspend failed: ${await suspendRes.text()}`).toBe(200);

    // Reload re-syncs the profile server-side: the workspace must collapse
    // to the minimal restricted display and expose no department data.
    await page.reload();
    await expect(page.getByText(/membership is suspended/i)).toBeVisible();
    await expect(page.getByText(department.name)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /hospital affiliation/i })).toHaveCount(0);
  });
});

test.describe('Phase 2.2 — isolation & overview', () => {
  test('J15: hospital B never sees hospital A departments or staff (UI and API)', async ({
    page,
    request,
  }) => {
    await loginAs(page, ADMIN_B);
    await page.goto('/hospital/departments');
    await expect(page.getByRole('heading', { name: /departments/i }).first()).toBeVisible();
    await expect(page.getByText('E2E General Medicine')).toHaveCount(0);

    const headersB = await bearerHeaders(request, ADMIN_B);
    const departmentsRes = await request.get(`${API_BASE}/hospitals/${hospitalAId}/departments`, {
      headers: headersB,
    });
    expect([403, 404]).toContain(departmentsRes.status());
    expect(await departmentsRes.text()).not.toContain('E2E General Medicine');

    const staffRes = await request.get(`${API_BASE}/hospitals/${hospitalAId}/staff/summary`, {
      headers: headersB,
    });
    expect([403, 404]).toContain(staffRes.status());
  });

  test('J16: overview exposes the six Phase 2.2 counts and they move with real activity', async ({
    page,
    request,
  }) => {
    const headers = await adminAHeaders(request);
    const summary = async () => {
      const res = await request.get(`${API_BASE}/hospitals/${hospitalAId}/staff/summary`, {
        headers,
      });
      expect(res.status()).toBe(200);
      return (await res.json()) as {
        data: { activeDepartments: number; pendingInvitations: number };
      };
    };
    const before = (await summary()).data;

    await loginAs(page, ADMIN_A);
    await page.goto('/hospital/overview');
    for (const label of [
      'Active departments',
      'Archived departments',
      'Active doctors',
      'Active receptionists',
      'Suspended memberships',
      'Pending invitations',
    ]) {
      await expect(page.getByText(label)).toBeVisible();
    }

    await apiCreateDepartment(request, headers, uniq('CountDept'));
    await apiCreateInvitation(request, headers, {
      email: inviteeEmail(),
      role: 'RECEPTIONIST',
      departmentIds: [],
    });

    const after = (await summary()).data;
    expect(after.activeDepartments).toBe(before.activeDepartments + 1);
    expect(after.pendingInvitations).toBe(before.pendingInvitations + 1);
  });
});

test.describe('Phase 2.2 — responsive admin pages', () => {
  test('J21: hospital admin pages have no horizontal overflow at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await loginAs(page, ADMIN_A);

    const pages: Array<{ path: string; heading: RegExp }> = [
      { path: '/hospital/departments', heading: /departments/i },
      { path: '/hospital/staff', heading: /staff directory/i },
      { path: '/hospital/invitations', heading: /staff invitations/i },
    ];
    for (const { path, heading } of pages) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
      // Measure only after the page's data queries settle, so the check
      // covers the loaded table layout rather than the loading skeleton.
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        const offenders: Array<{ el: string; right: number; width: number }> = [];
        for (const node of Array.from(document.querySelectorAll('*'))) {
          const rect = node.getBoundingClientRect();
          if (rect.right > doc.clientWidth + 1 && rect.width > 0) {
            offenders.push({
              el: `${node.tagName.toLowerCase()}.${(node.getAttribute('class') ?? '').slice(0, 90)}`,
              right: Math.round(rect.right),
              width: Math.round(rect.width),
            });
          }
        }
        offenders.sort((a, b) => b.right - a.right);
        // Ancestor chain of the first wide table: widths + computed overflow
        // pinpoint where the scroll containment breaks.
        const chain: string[] = [];
        let node: HTMLElement | null = document.querySelector('table');
        while (node && chain.length < 9) {
          const style = getComputedStyle(node);
          chain.push(
            `${node.tagName.toLowerCase()}.${(node.getAttribute('class') ?? '').slice(0, 60)} w=${node.clientWidth} sw=${node.scrollWidth} ox=${style.overflowX} right=${Math.round(node.getBoundingClientRect().right)}`,
          );
          node = node.parentElement;
        }
        return {
          scrollWidth: doc.scrollWidth,
          clientWidth: doc.clientWidth,
          offenders: offenders.slice(0, 3),
          chain,
        };
      });
      expect(
        overflow.scrollWidth,
        `horizontal overflow at ${path} (${overflow.scrollWidth} > ${overflow.clientWidth}): ${JSON.stringify(overflow.offenders)} chain: ${overflow.chain.join(' | ')}`,
      ).toBeLessThanOrEqual(overflow.clientWidth + 1);
    }
  });
});
