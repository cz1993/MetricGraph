import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('trace calculations and same-visual fields and review an ontology without publishing', async ({
  page,
}) => {
  await page.goto('/measures?q=Net%20Revenue');
  await page
    .getByRole('row')
    .filter({ hasText: 'Finance Model / Finance' })
    .first()
    .getByRole('link', { name: 'Trace' })
    .click();
  await expect(page.getByRole('heading', { name: 'Data lineage' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Source Sales ledger/ })).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Source system' })
    .selectOption({ label: 'Sales ledger · erp.example' });
  await expect(page.getByText(/Source impact/)).toBeVisible();
  await page.getByRole('button', { name: /Model fields/ }).press('Enter');
  await expect(page.getByText(/Sales\.Gross Sales/)).toBeVisible();
  await page.getByRole('button', { name: /Power BI Executive/ }).click();
  await expect(page.getByText('Executive Scorecard / Summary / Primary KPI')).toBeVisible();
  await expect(page.getByText(/Via Net Revenue YTD/).first()).toBeVisible();
  await page.getByRole('searchbox', { name: 'Filter visual bindings' }).fill('Executive Scorecard');
  await expect(page.getByRole('row').filter({ hasText: 'Date.Date' })).toHaveCount(1);
  await expect(page.getByRole('row').filter({ hasText: 'Region.Region' })).toHaveCount(0);
  await page.getByRole('button', { name: /Source Sales ledger/ }).click();
  await expect(page.getByText('Sql · Referenced by a measure input table')).toBeVisible();
  await page.getByRole('link', { name: 'Review ontology' }).click();
  const entities = page.getByRole('group', { name: 'Entity selection' });
  await expect(entities.getByRole('button', { name: /^Sales\b/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(
    page.getByText('Home table · Finance · Calculation uses Sales').first(),
  ).toBeVisible();
  await expect(page.getByText('Sales.Region → Region.Region · Active')).toBeVisible();
  await page.getByLabel('Entity name', { exact: true }).fill('Transactions');
  await page.getByLabel('Proposed key').selectOption({ label: 'Gross Sales' });
  await page.getByLabel('Proposed book of record').fill('ERP');
  await page.getByLabel('Evidence or steward reference').fill('Ledger owner review');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save draft' }).click();
  const file = await (await download).path();
  const data = JSON.parse(await readFile(file, 'utf8')) as { evidence: { status: string } };
  expect(data.evidence.status).toBe('DRAFT');
  await page.getByLabel('Entity name', { exact: true }).fill('Temporary');
  const input = page.getByLabel('Ontology JSON file');
  await input.setInputFiles(file);
  await expect(page.getByLabel('Entity name', { exact: true })).toHaveValue('Transactions');
  await page.getByText('Prepare a new, unbound Fabric schema').click();
  const output = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download schema' }).click();
  await input.setInputFiles(await (await output).path());
  await expect(page.getByText('Transactions · Sales · 0 property differences')).toBeVisible();
  await expect(page.getByLabel('Proposed book of record')).toHaveValue('ERP');
  await page.getByRole('link', { name: 'Trace lineage' }).click();
  await page.getByRole('button', { name: /Source Sales ledger/ }).click();
  await expect(page.getByText(/Proposed book of record · ERP/)).toBeVisible();
});

test('keyboard, mobile layout, coverage and inaccessible model recovery', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 360, height: 810 });
  await page.goto('/lineage?modelId=missing');
  await expect(page.getByText(/outside the available scan/)).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Semantic model' })
    .selectOption({ label: 'Finance Model · Corporate Finance' });
  await expect(page.getByRole('button', { name: /Source Sales ledger/ })).toBeVisible();
  await page
    .locator('main summary')
    .filter({ hasText: /coverage gaps/ })
    .click();
  await expect(page.getByText(/report visuals could not be inspected/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
  await page.getByRole('link', { name: 'Review ontology' }).click();
  await page.getByRole('searchbox', { name: 'Find entity' }).fill('Sales');
  await page.getByRole('group', { name: 'Entity selection' }).getByRole('button').press('Enter');
  await expect(page.getByLabel('Proposed key')).toBeEnabled();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
});
