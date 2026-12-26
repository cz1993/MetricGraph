import { AxeBuilder } from '@axe-core/playwright';
import type { PbirArtifactResponse } from '@metricgraph/contracts';
import { expect, test } from '@playwright/test';
import type { MeasureView, Paginated } from '../../apps/studio/src/api.js';

test('catalog and KPI record keep business meaning primary', async ({ page }) => {
  await page.goto('/catalog');
  await expect(
    page
      .getByRole('navigation', { name: 'Workspace' })
      .getByRole('link', { name: 'KPI Catalog', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'KPI Catalog' })).toBeVisible();
  await expect(page.locator('a[href="/catalog/kpi-net-revenue"]')).toContainText(/approved/i);
  await page.locator('a[href="/catalog/kpi-net-revenue"]').click();
  await expect(page.getByRole('heading', { name: 'Net Revenue', level: 1 })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'MetricGraph workspace' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'KPI ownership and health' })).toBeVisible();
  await expect(page.getByText('Approved business definition')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('Synthetic data · Local demo', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('tab', { name: 'Technical' }).click();
  await expect(page.getByText(/temporal contract and audit model/)).toBeVisible();
  await page.keyboard.press('ArrowRight');
  const implementations = page.getByRole('tab', { name: 'Implementations' });
  await expect(implementations).toBeFocused();
  await expect(implementations).toHaveAttribute('aria-selected', 'true');
});

test('workspace names resolve to stable IDs and complete an asynchronous scan', async ({
  page,
}) => {
  await page.goto('/connections');
  await expect(
    page.getByRole('complementary', { name: 'Microsoft Fabric capabilities' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Resolve and check access' }).click();
  await expect(page.getByText('Confirm resolved workspace IDs')).toBeVisible();
  await page
    .getByLabel('Select Regional Sales workspace')
    .selectOption({ label: 'Regional Sales · …4441' });
  await page.getByRole('button', { name: 'Run capability preflight' }).click();
  await expect(page.getByText('Review expected scan coverage')).toBeVisible();
  await expect(page.getByText(/with visual usage/)).toBeVisible();
  await page.getByRole('button', { name: 'Start initial scan' }).click();
  await expect(page.getByText('Asynchronous scan · safe to leave')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'complete' })).toBeVisible({ timeout: 12_000 });
  await expect(page.getByText('100%')).toBeVisible();
});

test('review decisions and sandbox promotion remain explicit human actions', async ({ page }) => {
  await page.goto('/reviews');
  await expect(page.getByRole('tab', { name: 'candidate' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('tablist', { name: 'Review stages' }).getByRole('tab')).toHaveCount(
    5,
  );
  await expect(
    page.getByText('Next step · steward validation and business-owner review'),
  ).toBeVisible();
  await page.getByText('Preview cases', { exact: true }).click();
  await expect(
    page
      .getByLabel('KPI candidates case preview')
      .getByText(/Net Revenue/)
      .first(),
  ).toBeVisible();
  await page.getByText('Preview cases', { exact: true }).click();
  const proposedDefinition = page.getByText(/Proposed KPI candidate definition/);
  const promotedCandidate = page.locator('.workbench .status-badge', {
    hasText: 'PROMOTED_TO_DRAFT',
  });
  await expect(proposedDefinition.or(promotedCandidate).first()).toBeVisible();
  if (await proposedDefinition.isVisible()) {
    await expect(page.getByText('Fabric endorsement boundary')).toBeVisible();
    await expect(page.getByText('Proposed value')).toBeVisible();
  }
  await expect(page.getByText('Workspace impact analysis')).toBeVisible();
  await expect(page.getByText('Notify contacts draft')).toBeVisible();
  await expect(page.getByText(/Potential downstream impact was observed/)).toBeVisible();
  const startReview = page.getByRole('button', { name: 'Start endorsement review' });
  if (await startReview.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await startReview.click();
    await expect(
      page.getByText('Decision recorded with actor, rationale, and audit timestamp.'),
    ).toBeVisible();
  }
  await expect(
    page
      .locator('.workbench-head .status-badge')
      .filter({ hasText: /ENDORSEMENT_REVIEW_STARTED|PROMOTED_TO_DRAFT/ }),
  ).toBeVisible();
  const createDraft = page.getByRole('button', { name: 'Create governed draft' });
  const draftCreated = page.locator('.workbench .status-badge', { hasText: 'PROMOTED_TO_DRAFT' });
  await expect(createDraft.or(draftCreated).first()).toBeVisible();
  if (await createDraft.isVisible()) {
    await createDraft.click();
    await expect(
      page.getByText(
        'Governed draft created from review packet. Approval and Fabric endorsement were not inherited.',
      ),
    ).toBeVisible();
  }
  await expect(draftCreated).toBeVisible();
  await page.getByRole('tab', { name: 'governed' }).click();
  await expect(page.getByText(/governed cases/)).toBeVisible();
  await expect(page.getByText('Governed KPI context')).toBeVisible();
  await expect(page.getByText('Conformance', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open impact graph' })).toHaveAttribute(
    'href',
    /lens=USAGE_IMPACT/,
  );
  await expect(page.getByRole('link', { name: 'Open governed KPI' })).toHaveAttribute(
    'href',
    /\/catalog\//,
  );
  await expect(page.getByRole('button', { name: 'Governed record' })).toBeDisabled();
  await page.getByRole('tab', { name: 'duplicate' }).click();
  const decision = page.getByRole('button', { name: 'Confirm exact implementation' });
  const exactImplementation = page.locator('.workbench .status-badge', {
    hasText: 'EXACT_IMPLEMENTATION',
  });
  await expect(decision.or(exactImplementation).first()).toBeVisible();
  if (await decision.isVisible()) {
    await decision.click();
    await expect(
      page.getByText('Decision recorded with actor, rationale, and audit timestamp.'),
    ).toBeVisible();
  }
  await expect(exactImplementation).toBeVisible();

  await page.goto('/sandbox');
  await expect(page.getByText('Sandbox trust boundary')).toBeVisible();
  const firstCard = page.locator('.sandbox-card').first();
  await firstCard.getByRole('button', { name: 'Promote to draft' }).click();
  await expect(
    firstCard.getByText('Governed draft created. Approval was not inherited.'),
  ).toBeVisible();
});

test('Draft & Simulate accepts direct DAX and routes provider setup to Connections', async ({
  page,
}) => {
  await page.goto('/agent');
  await expect(page.getByRole('heading', { name: 'Draft & Simulate', level: 1 })).toBeVisible();
  await expect(
    page
      .getByRole('navigation', { name: 'Workspace' })
      .getByRole('link', { name: 'Draft & Simulate', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByText(/Paste DAX remains available while AI connectivity is disabled or incomplete/),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Manage AI connection' })).toHaveAttribute(
    'href',
    '/connections',
  );
  await expect(page.getByPlaceholder(/Create a conservative Net Revenue scenario/)).toBeVisible();

  await page.getByRole('button', { name: 'Paste DAX' }).click();
  const measureSelect = page.getByLabel('Source KPI / measure');
  const netRevenueOption = measureSelect
    .locator('option')
    .filter({ hasText: 'Net Revenue' })
    .first();
  await measureSelect.selectOption(await netRevenueOption.getAttribute('value'));
  await page.getByPlaceholder('Example: [Net Revenue] * 1.05').fill('[Net Revenue] * 1.05');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Validate and preview' }).click();
  await expect(page.getByText('Validation passed')).toBeVisible();
  await expect(page.getByText('Illustrative preview')).toBeVisible();
  await expect(
    page.getByText('No production semantic model or report was modified.'),
  ).toBeVisible();
  await expect(page.getByText(/DEFINE/).first()).toBeVisible();

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(
    accessibility.violations.filter(({ impact }) => impact === 'critical' || impact === 'serious'),
  ).toEqual([]);
  await page.screenshot({
    path: test.info().outputPath('ai-agent-dax-preview.png'),
    fullPage: true,
  });

  await page.getByLabel('Effective date', { exact: true }).fill('2026-09-15');
  await expect(page.getByText('Validation passed')).toHaveCount(0);
  await page.goto('/connections');
  await expect(page.getByRole('heading', { name: 'AI model', level: 2 })).toBeVisible();
  await expect(page.getByText('Microsoft Foundry + Entra ID')).toBeVisible();
  await expect(page.getByText(/never into this browser/i)).toBeVisible();
  await expect(
    page.getByText('Manual DAX remains available without a provider or API key.'),
  ).toBeVisible();
});

test('measure evidence, matrix coverage, typed triage, and global search are operable', async ({
  page,
}) => {
  await page.goto('/measures');
  await expect(page.getByRole('heading', { name: 'Measures', level: 1 })).toBeVisible();
  await expect(
    page
      .getByRole('navigation', { name: 'Workspace' })
      .getByRole('link', { name: 'Measures', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('cell', { name: /CANONICAL KPI CANDIDATE/ }).first()).toBeVisible();
  await page.getByPlaceholder('Search measure, table, or semantic model').fill('Net Revenue');
  await page.getByPlaceholder('Search measure, table, or semantic model').press('Enter');
  await expect(page.getByRole('cell', { name: /Net Revenue/ }).first()).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(
    accessibility.violations.filter(({ impact }) => impact === 'critical' || impact === 'serious'),
  ).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('measures-inventory.png'), fullPage: true });
  await page.getByRole('button', { name: 'Usage matrix' }).click();
  await expect(page.getByRole('heading', { name: 'Measure × dimension matrix' })).toBeVisible();
  await expect(
    page.getByRole('cell', { name: /Date|Region|Product|Channel|Customer/ }).first(),
  ).toBeVisible();

  await page.goto('/reviews');
  await expect(page.getByRole('tab', { name: 'candidate' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByText(/candidate cases/)).toBeVisible();
  await expect(page.getByText(/Formula interpretation/)).toBeVisible();
  await page.getByRole('tab', { name: 'duplicate' }).click();
  await expect(page.getByText(/duplicate cases/)).toBeVisible();

  await page.getByLabel('Search MetricGraph').fill('Executive Scorecard');
  await page.getByLabel('Search MetricGraph').press('Enter');
  await expect(
    page.getByRole('heading', { name: /Results for “Executive Scorecard”/ }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Executive Scorecard/ })).toContainText('REPORT');
});

test('graph provides a focused, interactive 3D network explorer', async ({ page }) => {
  await page.goto('/graph?focus=measure-net-revenue&lens=USAGE_IMPACT&depth=3&direction=UPSTREAM');
  await expect(page.getByRole('tab', { name: 'USAGE IMPACT' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('img', { name: /Interactive 2D MetricGraph/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '2D' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByRole('img', { name: /Interactive 3D MetricGraph/ })).toBeVisible();
  const nodeFinder = page.getByLabel('Find node');
  const workspaceOption = nodeFinder.locator('option').filter({ hasText: 'Workspace' }).first();
  await nodeFinder.selectOption(await workspaceOption.getAttribute('value'));
  await expect(page.getByText('Selected · Workspace container')).toBeVisible();
  await expect(page.getByText('Governance audit signals')).toBeVisible();
  await expect(
    page.getByText(/certified · .* promoted|No Power BI report endorsement captured/),
  ).toBeVisible();
  await nodeFinder.selectOption({ label: 'Finance.[Net Revenue] · Observed Measure' });
  await expect(page.getByRole('heading', { name: 'Finance.[Net Revenue]' })).toBeVisible();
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
  await page.screenshot({ path: test.info().outputPath('graph-3d-force.png'), fullPage: true });
  await page.getByRole('button', { name: 'Reset view' }).click();
});

test('primary shell is accessible, keyboard reachable, reduced-motion aware, and responsive', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/governance');
  await expect(page.getByText('Fabric governance maturity 100 · Initial')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Priority action plan' })).toBeVisible();
  await expect(page.getByText('Map observed measures to governed KPI contracts')).toBeVisible();
  await page.goto('/overview');
  await expect(page.getByRole('heading', { name: 'Governance health' })).toBeVisible();
  await expect(page.getByText('Fabric governance maturity 100 · Initial')).toBeVisible();
  await expect(page.getByLabel('Coverage risk summary')).toBeVisible();
  await expect(
    page.getByText('Only summary-page report definition could be inspected.'),
  ).toBeVisible();
  const results = await new AxeBuilder({ page }).exclude('canvas').analyze();
  expect(
    results.violations.filter(({ impact }) => impact === 'critical' || impact === 'serious'),
  ).toEqual([]);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Overview' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Work Queue', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'KPI Catalog' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Graph Explorer' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('overview-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.locator('.coverage-dial')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('Report Designer explains regional support and blocks unrelated exports', async ({ page }) => {
  await page.goto('/report-designer');
  const description = page.getByLabel('Describe the dashboard or report');
  const generate = page.getByRole('button', { name: 'Generate report blueprint' });
  const download = page.getByRole('button', { name: 'Download validated PBIP project' });
  await page.getByLabel('I confirm this semantic model').check();
  await description.fill('Show advertising spend by campaign.');
  await generate.click();
  const evidence = page.getByRole('region', { name: 'Implementation evidence' });
  await expect(evidence).toContainText('WITHHOLD');
  await expect(download).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Download blueprint JSON' })).toBeDisabled();
  await description.fill('Show Gross Sales by region.');
  await generate.click();
  await expect(evidence).toContainText('CLARIFY');
  await page
    .getByRole('combobox', { name: 'Breakdown', exact: true })
    .selectOption('SHIPMENT_DESTINATION');
  await generate.click();
  await expect(evidence).toContainText('RECOMMEND');
  await expect(evidence).toContainText('shipment-region');
  await expect(download).toBeEnabled();
  await evidence.getByText('Usage and source evidence').focus();
  await page.keyboard.press('Enter');
  await expect(evidence.getByText(/synthetic-review-shipment-region/)).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Breakdown', exact: true })
    .selectOption('CUSTOMER_REGION');
  await generate.click();
  await expect(evidence).toContainText('dimension-model-finance-region');
  await expect(evidence).not.toContainText('shipment-region');
  const date = page.getByLabel('Effective date', { exact: true });
  await expect(date).toHaveCount(1);
  await expect(download).toBeEnabled();
  const [archive, response] = await Promise.all([
    page.waitForEvent('download'),
    page.waitForResponse((result) => result.url().endsWith('/api/v1/agent/report/pbir')),
    download.click(),
  ]);
  const artifact = (await response.json()) as PbirArtifactResponse;
  expect(artifact.validation.structural).toBe('PASSED');
  expect(artifact.publication).toMatchObject({
    state: 'DRAFT_ONLY',
    semanticModelWritePerformed: false,
    reportPublishPerformed: false,
  });
  expect(archive.suggestedFilename()).toBe(artifact.fileName);
  expect(await archive.failure()).toBeNull();
  const confirmation = page.getByText(/PBIP structure validated/);
  // A reused development API can have performed the optional online schema check.
  const messages = {
    PASSED: 'Official schema validation passed.',
    NOT_RUN: 'Official schema validation was not run.',
  };
  await expect(confirmation).toContainText(messages[artifact.validation.officialSchemas]);
  await expect(confirmation).toContainText(artifact.sha256.slice(0, 12));
  await expect(confirmation).toContainText(
    'MetricGraph did not change the model or publish the report.',
  );
  await date.fill('2026-10-01');
  await expect(confirmation).toHaveCount(0);
  await expect(download).toHaveCount(0);
  await expect(evidence).toHaveCount(0);
  await generate.click();
  await expect(evidence).toContainText('2026-10-01');
  await expect(confirmation).toHaveCount(0);
});

test('Overview links to conflict evidence and queue routes retain stage, page and case', async ({
  page,
}) => {
  await page.goto('/overview');
  await page.getByRole('link', { name: /Conflicting implementations/ }).click();
  const conflicts = page.getByRole('tab', { name: 'conflicting' });
  await expect(conflicts).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/conflicting cases/)).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText(/Page 2 of/)).toBeVisible();
  await page.locator('.review-case').nth(1).click();
  await page.reload();
  await expect(page.locator('.review-case').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/Page 2 of/)).toBeVisible();
  await conflicts.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'duplicate' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByText(/Page 1 of/)).toBeVisible();
  await page.goBack();
  await expect(conflicts).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(/Page 2 of/)).toBeVisible();
  await page.goto('/reviews?triage=invalid&page=-1');
  await expect(page.getByRole('tab', { name: 'candidate' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByText(/Page 1 of/)).toBeVisible();
});

test('search, help, themes and owner filtering work from the keyboard', async ({ page }) => {
  await page.goto('/catalog');
  const input = page.getByLabel('Filter KPI catalog');
  const search = page.getByLabel('Search MetricGraph');
  await input.fill('owner-kpi-2');
  await expect(page.locator('.kpi-card').first()).toContainText('Win Rate');
  await expect(page.locator('.kpi-card').first()).not.toContainText(
    'Customers retained from the eligible starting cohort.',
  );
  await expect(search).toHaveValue('');
  for (const chord of ['Control+k', 'Meta+k']) {
    await input.focus();
    await page.keyboard.press(chord);
    await expect(search).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(input).toBeFocused();
  }
  await page.getByRole('button', { name: 'Workspace help' }).click();
  await expect(page.getByRole('dialog')).toContainText('Confirm the model');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Use light theme' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filter' }).click();
  await expect(input).toHaveValue('');
});

test('a failed overview read can be retried without leaving the page', async ({ page }) => {
  await page.route('**/api/v1/overview', (route) =>
    route.fulfill({ status: 503, json: { message: 'Temporary interruption' } }),
  );
  await page.goto('/overview');
  await expect(page.getByRole('alert')).toContainText('Temporary interruption');
  await page.unroute('**/api/v1/overview');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible();
});

test('measure evidence distinguishes missing counts from measured zero', async ({ page }) => {
  await page.route('**/api/v1/measures?*', async (route) => {
    const response = await route.fetch();
    const data = (await response.json()) as Paginated<MeasureView>;
    const [first, second] = data.items;
    if (!first || !second) throw new Error('Expected two synthetic measure records');
    delete first.usageCount;
    delete first.reportCount;
    delete first.inboundDependencyCount;
    second.usageCount = 0;
    second.reportCount = 1;
    await route.fulfill({ response, json: data });
  });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/measures');
  const rows = page.getByRole('row');
  await expect(rows.nth(1)).toContainText('Visual count unknown');
  await expect(rows.nth(1)).toContainText('Report count unknown');
  await expect(rows.nth(1).getByRole('cell').nth(3)).toHaveText('Unknown');
  await expect(rows.nth(2)).toContainText('0 visuals');
  await expect(rows.nth(2)).toContainText('1 report');
  await expect(rows.nth(2)).not.toContainText('1 reports');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
