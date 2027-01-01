import { expect, test } from '@playwright/test';

test.describe('public landing page', () => {
  test('renders hero, CTAs and VozLook branding', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: /healthcare appointments, made effortless/i }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /get started/i }).first()).toHaveAttribute(
      'href',
      '/register',
    );
    await expect(page.getByText(/VozLook Studios/).first()).toBeVisible();
  });

  test('header navigation anchors scroll to sections and all CTAs work', async ({
    page,
  }, testInfo) => {
    // The desktop header nav is hidden on small viewports (mobile menu instead).
    test.skip(
      testInfo.project.name === 'mobile-chrome',
      'Desktop header links are not rendered visible in the mobile project.',
    );
    await page.goto('/');
    await page.getByRole('link', { name: 'For Patients' }).first().click();
    await expect(page).toHaveURL(/#patients$/);
    await expect(page.locator('#patients')).toBeVisible();

    await page.getByRole('link', { name: 'For Hospitals' }).first().click();
    await expect(page).toHaveURL(/#hospitals$/);
    await expect(page.locator('#hospitals')).toBeVisible();

    await page.getByRole('link', { name: /explore vozavira/i }).click();
    await expect(page.locator('#features')).toBeVisible();
  });

  test('FAQ expands answers', async ({ page }) => {
    await page.goto('/#faq');
    const question = page.getByRole('button', {
      name: /can i create a doctor or hospital account myself/i,
    });
    await question.click();
    await expect(question).toHaveAttribute('aria-expanded', 'true');
    await expect(
      page.getByText(/public registration creates patient accounts only/i),
    ).toBeVisible();
  });

  test('footer legal links resolve', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Privacy Policy' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /privacy policy/i })).toBeVisible();
    await page.getByRole('link', { name: 'Terms of Service' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /terms of service/i })).toBeVisible();
  });

  test('unknown routes render the branded 404 page', async ({ page }) => {
    await page.goto('/this-page-does-not-exist');
    await expect(page.getByRole('heading', { name: /page not found/i })).toBeVisible();
  });
});
