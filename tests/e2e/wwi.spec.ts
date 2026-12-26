import { expect, test } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

test('explains the WWI rebate variance, drills a period, and opens the actual conflict', async ({
  page,
}) => {
  await page.goto('/overview');
  await page.getByRole('link', { name: 'Revenue demo' }).click();
  const values = page.getByRole('region', { name: 'Revenue comparison' });
  for (const value of ['$167,537,735.10', '$168,386,249.60', '$848,514.50'])
    await expect(values).toContainText(value);
  await page.getByRole('button', { name: 'May 2016 $4,831,199.99' }).click();
  await expect(values).toContainText('$4,831,199.99');
  await page.getByLabel('Customer territory').selectOption('Southwest');
  await expect(values).toContainText('$632,889.00');
  await expect(values).toContainText('$2,478.28');
  await page.getByRole('button', { name: 'Apply rebates to Sales' }).click();
  await expect(values).toContainText('$0.00');
  await expect(values.getByText('$632,889.00')).toHaveCount(2);
  await page.reload();
  await expect(values).toContainText('Definitions aligned in preview');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.getByRole('link', { name: 'Review conflict' }).click();
  const review = page.getByRole('region', { name: 'Case evidence' });
  await expect(review).toContainText('Sales excludes post-invoice rebates');
  await expect(review).toContainText('167,537,735.1');
  await review.getByRole('link', { name: 'Explain the rebate difference' }).click();
  await page.getByRole('link', { name: 'KPI definition' }).click();
  await expect(page.getByRole('heading', { name: 'WWI · Net Revenue' })).toBeVisible();
  await expect(page.getByText('Invoice line', { exact: true }).first()).toBeVisible();
});

test('WWI Finance is the default combined graph, with traceable amounts and real PBIR bindings', async ({
  page,
}) => {
  await page.goto('/graph');
  await expect(page.getByRole('button', { name: '2D', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Combined' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const canvas = page.locator('.flow-viewport');
  const finder = page.getByLabel('Find node', { exact: true });
  await expect(finder).toHaveValue('ObservedMeasure:wwi-finance-net-revenue');
  await expect(canvas.locator('.flow-card.center')).toContainText('$167,537,735.10');
  await expect(finder).not.toContainText('Sales.Invoices');
  await expect(finder).toContainText('Net revenue KPI');
  await expect(finder).not.toContainText('Cumulative revenue');
  const drill = async (label: string) =>
    canvas.getByRole('button', { name: label, exact: true }).click();
  for (const node of [
    'Gross Sales · Observed Measure',
    'GrossAmount · Model Column',
    'Sales table · Model Table',
    'Gold · Sales · Source Asset',
    'Prepare invoices · Source Asset',
    'Sales.Invoices · Source Asset',
  ]) {
    await drill('Expand ' + node);
  }
  await expect(finder).toContainText('Sales.InvoiceLines');
  await expect(finder).toContainText('WWI invoice register');
  await drill('Expand Net Revenue YTD · Observed Measure');
  await expect(finder).toContainText('Cumulative revenue');
  await drill('Collapse Gross Sales · Observed Measure');
  await expect(finder).not.toContainText('Sales.Invoices');
  await expect(finder).toContainText('Cumulative revenue');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(finder).toContainText('Cumulative revenue');
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await finder.selectOption({ label: 'Cumulative revenue · Report Visual' });
  await page.getByRole('link', { name: 'Inspect report binding' }).click();
  await expect(page.locator('.wwi-selected')).toContainText('Calendar.Month');
  await page.locator('.wwi-selected').getByRole('link', { name: 'Net Revenue YTD' }).click();
  await expect(finder).toHaveValue('ObservedMeasure:wwi-finance-net-revenue-ytd');
});

test('WWI evidence, reports and source tables remain usable on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.goto('/revenue');
  const section = async (name: string) => page.getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Net Revenue', exact: true })).toBeVisible();
  for (const view of ['Revenue', 'Reconciliation', 'Data pipeline', 'Power BI visuals']) {
    await section(view);
    if (view === 'Reconciliation') await expect(page.getByText('28 of 28 passed')).toBeVisible();
    if (view === 'Data pipeline')
      await expect(
        page.locator('.wwi-source strong').filter({ hasText: 'silver · Invoices' }),
      ).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    const violations = (await new AxeBuilder({ page }).include('main').analyze()).violations;
    expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);
  }
  await page.getByLabel('Semantic model').selectOption('wwi-operations');
  await expect(page.getByText('Procurement · 5 visuals')).toBeVisible();
});
