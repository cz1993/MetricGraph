import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

const path =
  '/graph?lens=LINEAGE&scopeId=scope-enterprise-demo&modelId=model-finance&measureId=measure-net-revenue';
test('Graph Explorer expands each direction around Net Revenue without resetting its camera', async ({
  page,
}) => {
  await page.goto('/graph');
  await page.getByRole('tab', { name: 'Lineage & ontology' }).click();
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
  await page.getByRole('button', { name: 'Ontology', exact: true }).click();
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
    .selectOption({ index: 1 });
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
  await page.getByRole('button', { name: 'Expand upstream' }).click();
  await expect(page.getByLabel('Find node')).toContainText('Sales ledger');
});
