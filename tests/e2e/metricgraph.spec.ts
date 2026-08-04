import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('catalog and KPI record keep business meaning primary', async ({ page }) => {
  await page.goto('/catalog');
  await expect(page.getByRole('heading', { name: 'KPI Catalog' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Net Revenue/ })).toContainText(/approved/i);
  await page.getByRole('link', { name: /Net Revenue/ }).click();
  await expect(page.getByRole('heading', { name: 'Net Revenue', level: 1 })).toBeVisible();
  await expect(page.getByText('Approved business definition')).toBeVisible();
  await page.getByRole('tab', { name: 'Technical' }).click();
  await expect(page.getByText(/temporal contract and audit model/)).toBeVisible();
});

test('workspace names resolve to stable IDs and complete an asynchronous scan', async ({
  page,
}) => {
  await page.goto('/connections');
  await page.getByRole('button', { name: 'Resolve and check access' }).click();
  await expect(page.getByText('Confirm resolved workspace IDs')).toBeVisible();
  await page
    .getByLabel('Select Regional Sales workspace')
    .selectOption({ label: 'Regional Sales · …4441' });
  await page.getByRole('button', { name: 'Run capability preflight' }).click();
  await expect(page.getByText('Review expected scan coverage')).toBeVisible();
  await expect(page.getByText('5 with visual usage')).toBeVisible();
  await page.getByRole('button', { name: 'Start initial scan' }).click();
  await expect(page.getByText('Asynchronous scan · safe to leave')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'complete' })).toBeVisible({ timeout: 12_000 });
  await expect(page.getByText('100%')).toBeVisible();
});

test('review decisions and sandbox promotion remain explicit human actions', async ({ page }) => {
  await page.goto('/reviews');
  const decision = page.getByRole('button', { name: 'Confirm exact implementation' });
  await expect(decision).toBeVisible();
  await decision.click();
  await expect(
    page.getByText('Decision recorded with actor, rationale, and audit timestamp.'),
  ).toBeVisible();

  await page.goto('/sandbox');
  await expect(page.getByText('Sandbox trust boundary')).toBeVisible();
  const firstCard = page.locator('.sandbox-card').first();
  await firstCard.getByRole('button', { name: 'Promote to draft' }).click();
  await expect(
    firstCard.getByText('Governed draft created. Approval was not inherited.'),
  ).toBeVisible();
});

test('measure evidence, matrix coverage, typed triage, and global search are operable', async ({
  page,
}) => {
  await page.goto('/measures');
  await expect(page.getByRole('heading', { name: 'Measures', level: 1 })).toBeVisible();
  await expect(page.getByRole('cell', { name: /CANONICAL KPI CANDIDATE/ }).first()).toBeVisible();
  await page.getByPlaceholder('Search measure, table, or semantic model').fill('Net Revenue');
  await page.getByPlaceholder('Search measure, table, or semantic model').press('Enter');
  await expect(page.getByRole('cell', { name: /Net Revenue/ }).first()).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(
    accessibility.violations.filter(({ impact }) => impact === 'critical' || impact === 'serious'),
  ).toEqual([]);
  await page.screenshot({ path: 'output/playwright/measures-inventory.png', fullPage: true });
  await page.getByRole('button', { name: 'Usage matrix' }).click();
  await expect(page.getByText('No measure–dimension co-usage observed')).toBeVisible();

  await page.goto('/reviews');
  await expect(page.getByRole('tab', { name: 'conflicting' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: 'duplicate' }).click();
  await expect(page.getByText(/duplicate cases/)).toBeVisible();

  await page.getByLabel('Search MetricGraph').fill('Executive Scorecard');
  await page.getByLabel('Search MetricGraph').press('Enter');
  await expect(
    page.getByRole('heading', { name: /Results for “Executive Scorecard”/ }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Executive Scorecard/ })).toContainText('REPORT');
});

test('graph preserves the same task in 2D, 3D, and relationship table modes', async ({ page }) => {
  await page.goto('/graph');
  await expect(
    page.getByRole('img', { name: /Focused MetricGraph relationship map/ }),
  ).toBeVisible();
  await page.getByRole('button', { name: /Select Regulated Region A/ }).click();
  await expect(page.getByRole('heading', { name: 'Regulated Region A' })).toBeVisible();
  await page.getByRole('button', { name: '3D' }).click();
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (box) {
    await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.45);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.38, box.y + box.height * 0.33, { steps: 8 });
    await page.mouse.up();
  }
  const labels = page.locator('.graph-label');
  await expect(labels.first()).toBeVisible();
  expect(await labels.first().evaluate((element) => getComputedStyle(element).transform)).toBe(
    'none',
  );
  await page.screenshot({ path: 'output/playwright/graph-after-orbit.png', fullPage: true });
  await page.getByRole('button', { name: 'Table' }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Evidence' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset view' }).click();
});

test('primary shell is accessible, keyboard reachable, reduced-motion aware, and responsive', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/overview');
  const results = await new AxeBuilder({ page }).exclude('canvas').analyze();
  expect(
    results.violations.filter(({ impact }) => impact === 'critical' || impact === 'serious'),
  ).toEqual([]);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeVisible();
  await page.screenshot({ path: 'output/playwright/overview-mobile.png', fullPage: true });
});
