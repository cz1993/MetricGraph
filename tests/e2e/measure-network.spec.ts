import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

const path =
  '/graph?lens=LINEAGE&scopeId=scope-enterprise-demo&modelId=model-finance&measureId=measure-net-revenue';
test('Graph Explorer expands each direction around Net Revenue without resetting its camera', async ({
  page,
}) => {
  await page.goto(path + '&view=3d');
  await page.getByRole('tab', { name: 'Lineage & ontology' }).click();
  await expect(page.getByRole('button', { name: 'Expand upstream' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Expand downstream' })).toBeVisible();
  const inspector = page.getByRole('complementary', { name: 'Node inspector' });
  const finder = page.getByLabel('Find node', { exact: true });
  const canvas = page.locator('canvas');
  await expect(inspector.getByRole('heading', { name: 'Net Revenue', exact: true })).toBeVisible();
  await expect(inspector).toContainText('SUM(Sales[Gross Sales])');
  await expect(finder).toHaveValue('ObservedMeasure:measure-net-revenue');
  await expect(finder).not.toContainText('Sales ledger');
  await expect(finder).toContainText('Primary KPI');
  await expect(finder).not.toContainText('Performance trend');
  const original = await canvas.elementHandle();
  await canvas.press('+');
  await expect(page.locator('.zoom-value')).toHaveText('125%');
  await page.getByRole('button', { name: 'Expand upstream' }).press('Enter');
  await expect(finder).toContainText('Sales ledger');
  await expect(finder).toContainText('Revenue register');
  await expect(finder).not.toContainText('Performance trend');
  await page.getByRole('button', { name: 'Expand downstream' }).click();
  await expect(finder).toContainText('Performance trend');
  await expect(finder).toContainText('Dimensional detail');
  await expect(finder).toHaveValue('ObservedMeasure:measure-net-revenue');
  await expect(page.locator('.zoom-value')).toHaveText('125%');
  expect(await original.evaluate((n) => n.isConnected)).toBe(true);
  await page.getByRole('button', { name: 'Lineage', exact: true }).click();
  await expect(finder).not.toContainText('Ontology Entity');
  await page.goBack();
  await expect(finder).toContainText('Sales · Ontology Entity');
  await finder.selectOption({ label: 'Performance trend · Report Visual' });
  await expect(inspector).toContainText('Finance Monthly');
  await expect(inspector).toContainText('Summary');
  await expect(inspector).toContainText('Region.Region (Series)');
  await inspector.getByRole('button', { name: /Net Revenue YTD/ }).click();
  await expect(inspector).toContainText('DATESYTD');
  await inspector.getByRole('button', { name: 'Center this measure' }).click();
  await expect(page.getByLabel('Center measure')).toHaveValue('measure-net-revenue-ytd');
  await page.goBack();
  await expect(page.getByLabel('Center measure')).toHaveValue('measure-net-revenue');
  await finder.selectOption({ label: 'Revenue register · Book of record' });
  await expect(inspector).toContainText('Proposed');
  await expect(inspector).toContainText('Steward confirmation pending');
  await expect(inspector).toContainText('Sales ledger');
});

test('ontology edits follow the selected scope and model into the graph and back', async ({
  page,
}) => {
  await page.goto(
    '/ontology?scopeId=scope-enterprise-demo&modelId=model-finance&measureId=measure-net-revenue',
  );
  await page.getByLabel('Entity name', { exact: true }).fill('Transactions');
  await page.getByLabel('Proposed book of record').fill('Example journal');
  await page.getByLabel('Evidence or steward reference').fill('Proposed by demo owner');
  await page.getByRole('main').getByRole('link', { name: 'Graph Explorer', exact: true }).click();
  const finder = page.getByLabel('Find node', { exact: true });
  await expect(finder).toContainText('Transactions · Ontology Entity');
  await page.getByRole('button', { name: 'Expand upstream' }).click();
  await expect(
    page.getByRole('button', { name: 'Example journal · Book of record' }),
  ).toBeAttached();
  await finder.selectOption({ label: 'Example journal · Book of record' });
  const inspector = page.getByRole('complementary', { name: 'Node inspector' });
  await expect(inspector).toContainText('Proposed by demo owner');
  await finder.selectOption({ label: 'Region · Ontology Entity' });
  await expect(inspector).toContainText('Sales.Region → Region.Region');
  await inspector.getByRole('link', { name: 'Review ontology' }).click();
  await expect(page.getByLabel('Entity name', { exact: true })).toHaveValue('Region');
  await expect(page.getByLabel('Proposed book of record')).toHaveValue('Example journal');
  await page.reload();
  await expect(page.getByLabel('Proposed book of record')).toHaveValue('Revenue register');
});

test('dark mobile network is keyboard accessible and recovers from unavailable scopes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 810 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto(path.replace('scope-enterprise-demo', 'absent'));
  await expect(page.getByText(/outside the available scan/)).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  await page
    .getByRole('combobox', { name: 'Semantic model', exact: true })
    .selectOption({ label: 'Finance Model · Corporate Finance' });
  await page.getByRole('button', { name: 'Expand upstream' }).press('Enter');
  await page.getByRole('button', { name: 'Expand downstream' }).press('Enter');
  await page.getByRole('button', { name: 'Collapse upstream' }).press('Enter');
  await page.getByRole('button', { name: 'Collapse downstream' }).press('Enter');
  await page.getByRole('button', { name: 'Expand downstream' }).press('Enter');
  await page.getByRole('button', { name: 'Expand upstream' }).press('Enter');
  await expect(page.getByLabel('Find node', { exact: true })).toContainText('Revenue register');
  await page.getByRole('button', { name: 'Expand view' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Expand view' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  const axe = await new AxeBuilder({ page }).include('main').analyze();
  expect(axe.violations).toEqual([]);
});

test('switching lenses follows the inspected measure and retains the correct scan scope', async ({
  page,
}) => {
  await page.goto('/graph?focus=graph-measure-finance&lens=DEPENDENCIES');
  await page.getByRole('tab', { name: 'Lineage & ontology' }).click();
  await expect(page.getByLabel('Center measure')).toHaveValue('measure-net-revenue');
  await page.getByLabel('Center measure').selectOption('measure-net-revenue-ytd');
  await page.getByRole('tab', { name: 'Dependencies' }).click();
  await expect(page).toHaveURL(/focus=measure-net-revenue-ytd.*scopeId=scope-enterprise-demo/);
  await page.goBack();
  await expect(page.getByLabel('Center measure')).toHaveValue('measure-net-revenue-ytd');
  await expect(page.getByRole('button', { name: 'Expand upstream' })).toBeVisible();
  await expect(page.getByLabel('Find node')).not.toContainText('Sales ledger');
  await page.getByRole('button', { name: 'Expand upstream' }).click();
  await expect(page.getByLabel('Find node')).toContainText('Sales ledger');
});

test('2D defaults to a combined, clickable measure map and keeps both cameras independent', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(path);
  const two = page.getByRole('button', { name: '2D', exact: true });
  const three = page.getByRole('button', { name: '3D', exact: true });
  await expect(two).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Orbit', exact: true })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Lineage & ontology' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Combined' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const diagram = page.getByRole('group', {
    name: /Interactive 2D MetricGraph network.*centered on Net Revenue$/,
  });
  const card = (name: string) => diagram.getByRole('button', { name, exact: true });
  const panel = page.getByRole('complementary', { name: 'Node inspector' });
  await expect(diagram.locator('.flow-card')).toHaveCount(8);
  await page.getByRole('button', { name: 'Expand upstream' }).click();
  await page.getByRole('button', { name: 'Expand downstream' }).click();
  await expect(diagram.locator('.flow-card')).toHaveCount(20);
  await expect(diagram).toContainText('Power BI visuals');
  await expect(diagram).toContainText('Proposed book of record');
  await expect(diagram.locator('svg.flow-links>path.dashed')).toHaveCount(7);
  const center = card('Net Revenue · Observed Measure');
  await expect(center).toHaveAttribute('aria-pressed', 'true');
  const book = card('Revenue register · Book of record');
  await card('Prepare sales · Source Asset').click();
  await expect(panel).toContainText('Fabric dataflow');
  await expect(panel).toContainText('Sales ledger');
  await book.click();
  await expect(panel).toContainText('Steward confirmation pending');
  await page.getByRole('button', { name: 'Show details' }).click();
  await expect(panel).toBeFocused();
  await card('Gross Sales · Model Column').press('Enter');
  await expect(panel).toContainText('decimal');
  await card('Region · Ontology Entity').click();
  await expect(panel).toContainText('Sales.Region → Region.Region');
  const visual = card('Performance trend · Report Visual');
  await visual.click();
  await expect(panel).toContainText('Region.Region (Series)');
  const sheet = diagram.locator('.flow-sheet');
  const transform = () => sheet.evaluate((e) => (e as HTMLElement).style.transform);
  const before = await transform();
  await diagram.press('ArrowLeft');
  await expect.poll(transform).not.toBe(before);
  await diagram.press('+');
  await expect(page.locator('.zoom-value')).toHaveText('125%');
  const panned = await transform();
  await page.getByRole('button', { name: 'Collapse upstream' }).click();
  await expect(book).toHaveCount(0);
  await expect(visual).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(transform).toBe(panned);
  await three.click();
  await expect(page.getByRole('img', { name: /Interactive 3D/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Orbit', exact: true })).toBeVisible();
  await expect(page.getByLabel('Find node')).not.toContainText('Revenue register');
  await expect(panel).toContainText('Performance trend');
  await page.locator('canvas').press('-');
  await expect(page.locator('.zoom-value')).toHaveText('80%');
  await two.click();
  await expect.poll(transform).toBe(panned);
  await expect(visual).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  await expect(three).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.zoom-value')).toHaveText('80%');
  await page.goForward();
  await diagram.press('Home');
  await expect.poll(transform).toBe(before);
  await page.getByRole('button', { name: 'Expand upstream' }).click();
  await expect(book).toBeVisible();
  await page.getByRole('button', { name: 'Ontology', exact: true }).click();
  await expect(diagram.locator('.flow-card')).toHaveCount(5);
  await expect(visual).toHaveCount(0);
  await card('Product · Ontology Entity').click();
  await expect(panel).toContainText('Close Control · Summary · Dimensional detail');
  await page.getByRole('button', { name: 'Lineage', exact: true }).click();
  await expect(diagram).not.toContainText('Draft entities');
  await expect(visual).toBeVisible();
  await page.getByRole('button', { name: 'Combined', exact: true }).click();
  await expect(diagram.locator('.flow-card')).toHaveCount(20);
});

test('2D fits a narrow screen and a drag on a field pans without changing selection', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(path + '&up=1&down=1');
  const graph = page.locator('.flow-viewport');
  const transform = () =>
    graph.locator('.flow-sheet').evaluate((e) => (e as HTMLElement).style.transform);
  const center = graph.getByRole('button', { name: 'Net Revenue · Observed Measure', exact: true });
  await expect(center).toBeInViewport();
  const initial = await transform();
  const pos = await center.boundingBox();
  if (!pos) throw new Error('Missing measure');
  const x = pos.x + pos.width / 2,
    y = pos.y + pos.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 72, y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(transform).not.toBe(initial);
  await expect(center).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Fit graph' }).click();
  const box = () =>
    graph.evaluate((el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return Array.from(el.querySelectorAll('button')).every((card) => {
        const r = card.getBoundingClientRect();
        return r.left >= left && r.right <= right && r.top >= top && r.bottom <= bottom;
      });
    });
  await expect.poll(box).toBe(true);
  await graph.press('Home');
  await expect.poll(transform).toBe(initial);
  await page
    .getByLabel('Find node', { exact: true })
    .selectOption({ label: 'Revenue register · Book of record' });
  await expect(graph.getByRole('button', { name: /Revenue register/ })).toBeInViewport();
  await graph.press('Escape');
  await expect(page.getByRole('button', { name: 'Reset view' })).toBeVisible();
  for (let i = 0; i < 10; i++) await graph.press('+');
  await expect(page.locator('.zoom-value')).toHaveText('800%');
  await page.getByRole('button', { name: 'Collapse upstream' }).click();
  await expect(page.locator('.zoom-value')).toHaveText('800%');
  await expect
    .poll(() =>
      center.evaluate((el) => {
        const card = el.getBoundingClientRect();
        const box = el.closest('.flow-viewport')!.getBoundingClientRect();
        return Math.hypot(
          card.left + card.width / 2 - (box.left + box.width / 2),
          card.top + card.height / 2 - (box.top + box.height / 2),
        );
      }),
    )
    .toBeLessThan(1);
  await graph.press('Home');
  await expect(center).toBeInViewport({ ratio: 1 });
  await page
    .getByLabel('Find node', { exact: true })
    .selectOption({ label: 'Sales · Ontology Entity' });
  await page.getByRole('button', { name: 'Ontology', exact: true }).click();
  await expect(graph.getByRole('button', { name: 'Sales · Ontology Entity' })).toBeInViewport({
    ratio: 1,
  });
  await page.getByRole('button', { name: 'Lineage', exact: true }).click();
  await expect(center).toBeInViewport({ ratio: 1 });
});

test('drills both ways on the cards, keeps shared inputs, and restores paths with history', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(path);
  const graph = page.locator('.flow-viewport');
  const toggle = (label: string) =>
    graph.getByRole('button', { name: new RegExp('^' + label + ' ·') });
  const finder = page.getByLabel('Find node', { exact: true });
  const center = graph.locator('.flow-card.center');
  await expect(center).toHaveAttribute('aria-pressed', 'true');
  await expect(graph.locator('.flow-card')).toHaveCount(8);
  const position = await center.boundingBox();
  await expect(finder).toContainText('Primary KPI');
  await expect(finder).not.toContainText('Sales table');
  await expect(finder).not.toContainText('Region');
  await expect(finder).not.toContainText('Performance trend');
  await toggle('Expand Gross Sales').press('Enter');
  await expect(toggle('Collapse Gross Sales')).toBeFocused();
  await expect(finder).not.toContainText('Prepare sales');
  await toggle('Expand Sales table').click();
  await expect(finder).not.toContainText('Sales ledger');
  await toggle('Expand Prepare sales').click();
  await expect(finder).not.toContainText('Revenue register');
  await toggle('Expand Sales ledger').click();
  await expect(finder).toContainText('Revenue register');
  await expect(graph.getByRole('button', { name: /Expand Revenue register/ })).toHaveCount(0);
  await expect(center).toHaveAttribute('aria-pressed', 'true');
  await toggle('Expand Net Revenue YTD').click();
  await expect(finder).toContainText('Performance trend');
  await expect(finder).not.toContainText('Dimensional detail');
  await expect(finder).not.toContainText('Region');
  await toggle('Expand Performance trend').click();
  await expect(finder).toContainText('Region');
  await toggle('Expand Returns').click();
  await toggle('Expand Returns').click();
  await toggle('Collapse Gross Sales').click();
  await expect(finder).toContainText('Revenue register');
  await graph.getByRole('button', { name: 'Collapse Returns · Observed Measure' }).click();
  await expect(finder).not.toContainText('Sales table');
  await expect(finder).toContainText('Performance trend');
  await expect(finder).toContainText('Region');
  expect(await center.boundingBox()).toEqual(position);
  await page.goBack();
  await expect(finder).toContainText('Revenue register');
  await page.goForward();
  await expect(finder).not.toContainText('Revenue register');
  await page.reload();
  await expect(finder).toContainText('Performance trend');
  await toggle('Expand Gross Sales').click();
  await expect(finder).not.toContainText('Prepare sales');
  await toggle('Collapse Net Revenue YTD').click();
  await expect(finder).not.toContainText('Region');
  await expect(finder).toContainText('Sales table');
  await toggle('Collapse Net Revenue').click();
  await expect(graph.locator('.flow-card')).toHaveCount(1);
  await toggle('Expand Net Revenue').click();
  await expect(graph.locator('.flow-card')).toHaveCount(8);
});

test('3D and 2D drill the same nodes and changing the center resets the path', async ({ page }) => {
  await page.goto(path);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const finder = page.getByLabel('Find node', { exact: true });
  await button('Expand Net Revenue MTD · Observed Measure').click();
  await expect(finder).toContainText('Dimensional detail');
  await button('3D').click();
  await button('Expand Net Revenue YTD · Observed Measure').click();
  await expect(finder).toContainText('Performance trend');
  await button('Collapse Net Revenue MTD · Observed Measure').click();
  await expect(finder).not.toContainText('Dimensional detail');
  await button('2D').click();
  await expect(button('Collapse Net Revenue YTD · Observed Measure')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await button('Expand Sales · Ontology Entity').click();
  await expect(finder).toContainText('Region');
  await button('Lineage').click();
  await expect(finder).not.toContainText('Region');
  await expect(finder).toContainText('Performance trend');
  await button('Combined').click();
  await expect(finder).toContainText('Region');
  await page.getByLabel('Center measure').selectOption('measure-returns');
  await expect(page).not.toHaveURL(/open=/);
  await expect(finder).not.toContainText('Performance trend');
  await page.getByLabel('Center measure').selectOption('measure-net-revenue');
  await expect(page.locator('.flow-card')).toHaveCount(8);
});

test('a narrow screen reveals a new card without moving the page or zooming', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 875 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(path);
  const graph = page.locator('.flow-viewport');
  await page
    .getByLabel('Find node', { exact: true })
    .selectOption({ label: 'Returns · Observed Measure' });
  await graph.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const y = await page.evaluate(() => scrollY);
  for (const next of [
    'Returns · Observed Measure',
    'Returns · Model Column',
    'Sales table · Model Table',
    'Prepare sales · Source Asset',
    'Sales ledger · erp.example · Source Asset',
  ]) {
    const expand = graph.getByRole('button', { name: 'Expand ' + next, exact: true });
    await expect(expand).toBeInViewport({ ratio: 0.98 });
    await expand.click();
  }
  await expect(
    graph.getByRole('button', { name: 'Revenue register · Book of record' }),
  ).toBeInViewport({ ratio: 0.98 });
  expect(await page.evaluate(() => scrollY)).toBe(y);
  await expect(page.locator('.zoom-value')).toHaveText('100%');
});
