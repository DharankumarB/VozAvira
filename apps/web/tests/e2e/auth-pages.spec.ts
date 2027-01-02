import { expect, test } from '@playwright/test';

/** Skips (with reason) when the built frontend has no Firebase config — forms cannot render then. */
async function hasUsableForm(page: import('@playwright/test').Page): Promise<boolean> {
  if (
    await page
      .getByText(/sign-in is not configured/i)
      .isVisible()
      .catch(() => false)
  ) {
    test.skip(
      true,
      'Frontend built without Firebase public config; auth forms are honestly disabled. Provide VITE_FIREBASE_* (CI does) to run these specs.',
    );
    return false;
  }
  return true;
}

test.describe('authentication pages (client-side validation)', () => {
  test('login shows validation errors and toggles password visibility', async ({ page }) => {
    await page.goto('/login');
    if (!(await hasUsableForm(page))) return;

    await page.getByRole('button', { name: /^sign in$/i }).click();
    await expect(page.getByText('Enter a valid email address')).toBeVisible();
    await expect(page.getByText('Enter your password')).toBeVisible();

    const password = page.getByPlaceholder('Your password');
    await expect(password).toHaveAttribute('type', 'password');
    await page.getByLabel('Show password').click();
    await expect(password).toHaveAttribute('type', 'text');
  });

  test('registration enforces password match, policy and terms acceptance', async ({ page }) => {
    await page.goto('/register');
    if (!(await hasUsableForm(page))) return;

    await page.getByLabel(/full name/i).fill('E2E Visitor');
    await page.getByPlaceholder('you@example.com').fill('visitor@example.com');
    const password = page.getByPlaceholder(/at least 8 characters/i);
    await password.fill('onlyletters');
    await page.getByPlaceholder('Repeat your password').fill('onlyletters');
    await page.getByRole('button', { name: /create patient account/i }).click();
    await expect(page.getByText(/include at least one letter and one number/i)).toBeVisible();
    await expect(page.getByText(/please accept the terms/i)).toBeVisible();

    // With a policy-valid password and the required terms accepted, the
    // cross-field refine runs and reports the mismatch.
    await password.fill('Password1');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /create patient account/i }).click();
    await expect(page.getByText('Passwords do not match')).toBeVisible();
  });

  test('forgot-password page explains the reset flow', async ({ page }) => {
    await page.goto('/forgot-password');
    if (!(await hasUsableForm(page))) return;
    await expect(page.getByRole('heading', { name: /reset your password/i })).toBeVisible();
    await page.getByPlaceholder('you@example.com').fill('nobody@example.com');
    await page.getByRole('button', { name: /send reset link/i }).click();
    await expect(page.getByText(/if an account exists for that email/i)).toBeVisible();
  });
});
