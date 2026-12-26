import { expect, test } from '@playwright/test';

test('the desktop rail and mobile drawer never duplicate navigation', async ({ page }) => {
  await page.goto('/overview');
  await expect(page).toHaveTitle('Overview · MetricGraph');
  await expect(page.locator('.sidebar .brand')).toHaveText('MetricGraph');
  await expect(page.getByLabel('Search MetricGraph')).toBeVisible();
  const toggle = page.getByRole('button', { name: 'Open menu' });
  const nav = page.getByRole('navigation', { name: 'Workspace' });
  await expect(nav).toHaveCount(1);
  await expect(toggle).toBeHidden();
  const queue = page.getByRole('link', { name: 'Open work queue' });
  await expect(queue).not.toHaveCSS('box-shadow', 'none');
  await queue.focus();
  await expect(queue).toHaveCSS('outline-style', 'solid');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await queue.hover();
  await expect(queue).toHaveCSS('transform', 'none');
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(nav).toBeHidden();
  await toggle.click();
  const menu = page.getByRole('dialog', { name: 'Navigation' });
  await expect(menu.getByText('MetricGraph', { exact: true })).toBeVisible();
  await expect(nav).toHaveCount(1);
  await expect(nav.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
});

test('the selected stage and workspace impact stay readable when a queue narrows', async ({
  page,
}) => {
  await page.goto('/reviews?triage=CONFLICTING');
  const selected = page.getByRole('tab', { selected: true });
  await expect(selected).toContainText('Conflicting');
  const impact = page.locator('.impact-workspace-row').first();
  await expect(impact).toBeVisible();
  const proposal = page.getByRole('article').filter({ hasText: 'Proposed update' }).locator('code');
  await expect(proposal).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1024, 320]) {
    await page.setViewportSize({ width, height: 780 });
    await expect
      .poll(() =>
        proposal.evaluate(
          (el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth,
        ),
      )
      .toBe(true);
  }
  await expect(selected).toBeInViewport({ ratio: 1 });
  const labels = impact.locator('dt');
  await expect(labels).toHaveText(['Reports', 'Visuals', 'Viewers', 'Views']);
  const positions = await labels.evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return { x: box.x, y: box.y, fits: node.scrollWidth <= node.clientWidth };
    }),
  );
  expect(positions.every(({ fits }) => fits)).toBe(true);
  expect(new Set(positions.map(({ x }) => x)).size).toBe(2);
  expect(new Set(positions.map(({ y }) => y)).size).toBe(2);
  await selected.focus();
  await page.keyboard.press('End');
  await expect(selected).toContainText('Placeholder');
  await expect(selected).toBeInViewport({ ratio: 1 });
});

test('phone users can read the selected model count and open a measure in the graph', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto('/report-designer');
  const model = page.getByRole('combobox', { name: 'Semantic model', exact: true });
  const summary = page.locator('.model-summary');
  await expect(summary).toBeVisible();
  const first = await summary.innerText();
  await model.selectOption({ index: 1 });
  await expect(summary).not.toHaveText(first);
  await expect(summary).toHaveText(/\d+ available measures?$/);
  await expect(model).toHaveCSS('font-size', '16px');
  await page.goto('/measures');
  const row = page.locator('.measure-inventory tbody tr').first();
  await expect(row.getByRole('cell')).toHaveCount(6);
  const labels = row.locator('.inventory-label');
  const expected = ['Classification', 'Visual usage', 'Dependencies', 'Coverage'];
  await expect(labels).toHaveCount(expected.length);
  for (const [index, name] of expected.entries()) {
    const label = labels.nth(index);
    await expect(label).toBeVisible();
    expect(await label.evaluate((el) => getComputedStyle(el, '::before').content)).toBe(
      JSON.stringify(name),
    );
  }
  const explore = row.getByRole('link', { name: 'Explore' });
  await expect(explore).toBeInViewport({ ratio: 1 });
  await explore.click();
  await expect(page).toHaveURL(/\/graph\?focus=/);
  await expect(page.getByRole('img', { name: /Interactive 2D/ })).toBeVisible();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByRole('img', { name: /Interactive 3D/ })).toBeVisible();
});
