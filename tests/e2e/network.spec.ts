import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function openNetwork(page: Page) {
  await page.goto('/graph?lens=BUSINESS&view=3d');
  const canvas = page.locator('canvas');
  await expect(canvas).toHaveCount(1);
  await canvas.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      canvas.evaluate(
        (c: HTMLCanvasElement) =>
          c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data[3],
      ),
    )
    .toBeGreaterThan(0);
  await page.evaluate(() => document.fonts.ready);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('No rendered network');
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const finder = page.getByLabel('Find node');
  const bitmap = () =>
    canvas.evaluate(async (c: HTMLCanvasElement) => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      return c.toDataURL();
    });
  return { canvas, x, y, bitmap, finder };
}

test('orbit survives hover, zoom, idle time and fitting without replacing the canvas', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { canvas, x, y, bitmap, finder } = await openNetwork(page);
  const original = await canvas.elementHandle();
  const initial = await bitmap();
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await expect(finder).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Focus selection' })).toBeDisabled();
  const clear = await bitmap();
  // The focus record sits at the center. Dragging from the mark must orbit,
  // never pin it or select it on mouseup.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 95, y + 57, { steps: 12 });
  await page.mouse.up();
  await page.mouse.move(1, 1);
  await expect(finder).toHaveValue('');
  const orbited = await bitmap();
  expect(orbited === clear).toBe(false);
  await page.mouse.move(x, y);
  await expect(page.locator('.map-hint strong')).toHaveText('Enterprise KPI estate');
  await page.mouse.move(1, 1);
  // Longer than the previous startup fit plus its camera tween.
  await page.waitForTimeout(1050);
  expect((await bitmap()) === orbited).toBe(true);
  await page.mouse.click(x, y);
  await expect(finder).toHaveValue('graph-enterprise-estate');
  await page.mouse.wheel(0, -320);
  await expect(page.locator('.zoom-value')).not.toHaveText('100%');
  const zoomed = await bitmap();
  await page.mouse.down();
  await page.mouse.move(x + 60, y - 52, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(1, 1);
  expect((await bitmap()) === zoomed).toBe(false);
  const rotated = await bitmap();
  await page.getByRole('button', { name: 'Pan', exact: true }).click();
  await canvas.press('ArrowLeft');
  expect((await bitmap()) === rotated).toBe(false);
  await canvas.press('ArrowRight');
  expect((await bitmap()) === rotated).toBe(true);
  await page.getByRole('button', { name: 'Fit graph' }).click();
  await expect(finder).toHaveValue('graph-enterprise-estate');
  expect((await bitmap()) === rotated).toBe(false);
  expect(await original?.evaluate((c) => c.isConnected)).toBe(true);
  await page.getByRole('button', { name: 'Reset view' }).click();
  await expect(page.locator('.zoom-value')).toHaveText('100%');
  expect((await bitmap()) === initial).toBe(true);
  await page.getByRole('button', { name: 'Orbit', exact: true }).click();
  await page.keyboard.down('Alt');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 83, y + 35, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.mouse.move(1, 1);
  expect((await bitmap()) === initial).toBe(false);
  await page.mouse.move(x + 83, y + 35);
  await expect(page.locator('.map-hint strong')).toHaveText('Enterprise KPI estate');
  await page.mouse.move(1, 1);
  await canvas.press('Home');
  expect((await bitmap()) === initial).toBe(true);
});

test('switching themes repaints Manrope graph labels without losing the camera or selection', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const { canvas, finder, bitmap } = await openNetwork(page);
  await finder.selectOption('graph-kpi-net-revenue');
  await canvas.press('ArrowRight');
  await canvas.press('Shift+ArrowDown');
  const light = await bitmap();
  const element = await canvas.elementHandle();
  await expect(page.locator('.zoom-value')).toHaveText('170%');
  expect(await canvas.evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.font)).toContain(
    'Manrope',
  );
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  expect((await bitmap()) === light).toBe(false);
  await expect(finder).toHaveValue('graph-kpi-net-revenue');
  await expect(page.locator('.zoom-value')).toHaveText('170%');
  await page.getByRole('button', { name: 'Use light theme' }).click();
  expect((await bitmap()) === light).toBe(true);
  expect(await element?.evaluate((c) => c.isConnected)).toBe(true);
});

test('a short caption stays under the pointer when its full name appears', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { canvas, finder, bitmap } = await openNetwork(page);
  // Read actual draw coordinates so the test follows the layout and font on this device.
  await canvas.evaluate((c: HTMLCanvasElement) => {
    const context = c.getContext('2d')!;
    const draw = context.fillText.bind(context);
    context.fillText = (...args) => {
      if (args[0] === 'Finance') {
        c.dataset.finance = JSON.stringify({ x: args[1], y: args[2] });
        context.fillText = draw;
      }
      draw(...args);
    };
  });
  await canvas.press('Home');
  await expect(canvas).toHaveAttribute('data-finance', /"x"/);
  const { x, y } = await canvas.evaluate((c: HTMLCanvasElement) => {
    const point = JSON.parse(c.dataset.finance!) as { x: number; y: number };
    const rect = c.getBoundingClientRect();
    return { x: rect.x + point.x, y: rect.y + point.y };
  });
  await page.mouse.move(x, y);
  await expect(page.locator('.map-hint strong')).toHaveText('Finance data product');
  await bitmap();
  await page.mouse.move(x + 1, y + 1);
  await page.mouse.click(x + 1, y + 1);
  await expect(finder).toHaveValue('graph-purpose-finance');
  await expect(page.locator('.zoom-value')).toHaveText('100%');
});

test('focus is interruptible, and expanded view and cancel leave the controls usable', async ({
  page,
}) => {
  const { canvas, x, y, bitmap, finder } = await openNetwork(page);
  await finder.selectOption('graph-kpi-net-revenue');
  await expect(page.getByRole('heading', { name: 'Net Revenue', exact: true })).toBeVisible();
  await expect(page.locator('.zoom-value')).toHaveText('170%');
  await page.getByRole('button', { name: 'Reset view' }).click();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 63, y + 35, { steps: 3 });
  await page.mouse.up();
  await page.mouse.move(1, 1);
  const interrupted = await bitmap();
  await page.waitForTimeout(400);
  expect((await bitmap()) === interrupted).toBe(true);
  await expect(finder).toHaveValue('graph-kpi-net-revenue');
  await page.getByRole('button', { name: 'Expand view', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Exit expanded view' })).toBeVisible();
  await expect(page.locator('.sidebar')).toHaveAttribute('inert', '');
  await page
    .locator('.sidebar a')
    .first()
    .evaluate((link) => (link as HTMLElement).focus());
  await expect(page.getByRole('button', { name: 'Exit expanded view' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.sidebar')).not.toHaveAttribute('inert', '');
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeVisible();
  expect((await bitmap()) === interrupted).toBe(true);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(canvas).toHaveClass(/dragging/);
  await canvas.dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'mouse' });
  await expect(canvas).not.toHaveClass(/dragging/);
  await page.mouse.up();
  await expect(finder).toHaveValue('graph-kpi-net-revenue');
  await canvas.press('Shift+ArrowDown');
  expect((await bitmap()) === interrupted).toBe(false);
  await page.getByRole('button', { name: 'Graph controls' }).click();
  await expect(page.getByRole('dialog')).toContainText('two fingers');
  await page.keyboard.press('Escape');
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual(
    [],
  );
});

test('touch orbit and two-finger pinch work without scrolling or selecting a node', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { canvas, x, y, bitmap, finder } = await openNetwork(page);
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const before = await bitmap();
  const start = await page.evaluate(() => window.scrollY);
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', points: number[][]) => {
    await session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([a, b], id) => ({ id, x: a!, y: b! })),
    });
  };
  await touch('touchStart', [[x, y]]);
  await touch('touchMove', [[x + 40, y + 60]]);
  await touch('touchEnd', []);
  expect((await bitmap()) === before).toBe(false);
  await touch('touchStart', [
    [x - 32, y],
    [x + 32, y],
  ]);
  await touch('touchMove', [
    [x - 67, y + 20],
    [x + 67, y + 20],
  ]);
  await touch('touchEnd', []);
  await expect
    .poll(async () => Number.parseInt(await page.locator('.zoom-value').innerText()))
    .toBeGreaterThan(155);
  await expect(finder).toHaveValue('graph-enterprise-estate');
  await expect(canvas).not.toHaveClass(/dragging/);
  expect(await page.evaluate(() => window.scrollY)).toBe(start);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await session.detach();
});

test('lenses, bounded depth, connections and history traverse the displayed evidence', async ({
  page,
}) => {
  const { finder } = await openNetwork(page);
  await expect(page.getByText('120 records')).toBeVisible();
  await page.getByLabel('Depth').selectOption('1');
  await expect(page.getByText('6 records')).toBeVisible();
  await page.getByLabel('Depth').selectOption('2');
  await page.getByRole('tab', { name: 'Reconciliation' }).click();
  await expect(page.getByText('120 records')).toHaveCount(0);
  await expect(finder).toHaveValue('graph-enterprise-estate');
  await page.getByRole('button', { name: /Finance data product/ }).press('Enter');
  await expect(page.getByRole('complementary', { name: 'Node inspector' })).toBeFocused();
  await expect(finder).toHaveValue('graph-purpose-finance');
  await finder.selectOption('graph-measure-finance');
  await page.getByRole('button', { name: 'Explore from here' }).click();
  await expect(page).toHaveURL(/focus=graph-measure-finance&lens=RECONCILIATION&depth=2/);
  await expect(finder).toHaveValue('graph-measure-finance');
  await expect(page.getByRole('button', { name: 'Explore from here' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand downstream' }).click();
  await expect(page.getByRole('tab', { name: 'Usage impact' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('button', { name: /Executive Scorecard/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('tab', { name: 'Reconciliation' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});
