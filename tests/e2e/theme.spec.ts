import { expect, test } from '@playwright/test';

test('system theme, saved preference and Fluent controls agree across Studio', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/report-designer');
  const root = page.locator('html');
  const generate = page.getByRole('button', { name: 'Generate report blueprint' });
  const confirmation = page.getByLabel('I confirm this semantic model');
  const active = page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('link', { name: 'Report Designer' });
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(generate).toBeDisabled();
  await expect(generate).toHaveCSS('font-family', /Manrope/);
  await expect(page.getByLabel('Describe the dashboard or report')).toHaveCSS(
    'font-family',
    /Manrope/,
  );
  await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('font-family', /Manrope/);
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() =>
      [...document.fonts].some(
        (font) => font.family.includes('Manrope') && font.status === 'loaded',
      ),
    ),
  ).toBe(true);
  await confirmation.check();
  await expect(generate).toBeEnabled();
  await expect(active).toHaveCSS('color', 'rgb(136, 173, 255)');
  await expect(generate).toHaveCSS('background-color', 'rgb(136, 173, 255)');
  await page.getByRole('button', { name: 'Use light theme' }).click();
  await expect(confirmation).toBeChecked();
  await expect(generate).toHaveCSS('background-color', 'rgb(22, 74, 221)');
  await expect(active).toHaveCSS('color', 'rgb(22, 74, 221)');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(generate).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  const drawer = page.getByRole('dialog', { name: 'Navigation' });
  await expect(drawer).toHaveCSS('background-color', 'rgb(238, 243, 250)');
  await drawer.getByRole('link', { name: 'Governance' }).click();
  await expect(page.getByRole('heading', { name: 'Governance Health' })).toBeVisible();
  await expect(page.locator('.score-card [role="progressbar"]').first()).toBeVisible();
  expect(
    await page
      .locator('.score-card [role="progressbar"]')
      .evaluateAll((bars) => bars.every((bar) => bar.clientHeight <= 8)),
  ).toBe(true);
});

test('theme controls remain usable when preference storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/overview');
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('link', { name: 'Open work queue' }).click();
  await expect(page.locator('.review-case').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use light theme' })).toBeVisible();
});
