import { expect, test } from '@playwright/test';

const VIEWPORTS = [320, 375, 390, 768, 1024, 1280, 1440, 1920];

test.describe('responsive layout', () => {
  for (const width of VIEWPORTS) {
    test(`landing has no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(
        page.getByRole('heading', { level: 1, name: /healthcare appointments, made effortless/i }),
      ).toBeVisible();
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth };
      });
      expect(overflow.scrollWidth, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(
        overflow.clientWidth + 1,
      );
    });
  }

  test('auth pages fit a 320px viewport', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/login');
    const overflow = await page.evaluate(() => {
      const doc = document.documentElement;
      return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth };
    });
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
    await expect(page.getByRole('heading', { name: /welcome back/i })).toBeVisible();
  });
});
