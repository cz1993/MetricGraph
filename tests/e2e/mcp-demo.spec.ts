import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
const route = '/connections?method=mcp';
const preview = '/api/v1/connections/mcp/preview';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const consent = (page: Page) => page.getByRole('checkbox', { name: /Allow my simulated AI/ });
const history = (page: Page) => page.getByRole('list', { name: 'Demo access history' });
const answer = (page: Page) => page.getByRole('region', { name: 'Simulated AI answer' });
async function grant(page: Page) {
  await expect(button(page, 'Grant demo access')).toBeDisabled();
  await expect(button(page, 'Ask my AI')).toHaveCount(0);
  await consent(page).check();
  await button(page, 'Grant demo access').click();
  await expect(history(page)).toContainText('Access granted');
  await expect(button(page, 'Ask my AI')).toBeFocused();
}

test('MCP walkthrough uses only three WWI previews, shows evidence, revokes and blocks another question', async ({
  page,
}) => {
  const sent: string[] = [];
  const requests: unknown[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol === 'https:' || (req.method() !== 'GET' && req.method() !== 'HEAD'))
      sent.push(url.pathname);
    if (url.pathname === preview) requests.push(req.postDataJSON());
  });
  await page.goto(route);
  await expect(page.getByText('Browser simulation', { exact: true })).toBeVisible();
  await expect(page.getByText('Which Power BI visuals depend on Net Revenue?')).toBeVisible();
  await grant(page);
  expect(sent).toEqual([]);
  await expect(page.getByText(/0 successful reads · 0 blocked/)).toBeVisible();
  await button(page, 'Ask my AI').click();
  const reply = answer(page);
  await expect(reply).toContainText('4 Power BI visuals depend on Net Revenue');
  await expect(reply).toContainText('2 direct · 2 through dependent measures');
  await expect(reply).toContainText('Revenue review');
  await expect(reply).toContainText('Revenue page');
  await expect(reply.getByRole('listitem')).toHaveCount(4);
  for (const label of ['Net revenue KPI', 'Revenue by territory'])
    await expect(reply.getByRole('listitem').filter({ hasText: label })).toContainText('Direct');
  await expect(reply.getByRole('listitem').filter({ hasText: 'Cumulative revenue' })).toContainText(
    'Net Revenue YTD',
  );
  await expect(reply.getByRole('listitem').filter({ hasText: 'Monthly results' })).toContainText(
    'Net Revenue MTD · Revenue YoY %',
  );
  await expect(reply.getByRole('link', { name: 'Verify in Graph Explorer' })).toHaveAttribute(
    'href',
    /modelId=wwi-finance&measureId=wwi-finance-net-revenue.*down=1/,
  );
  await button(page, 'Review activity').click();
  await expect(page.getByRole('region', { name: 'Access activity' })).toBeFocused();
  const tools = ['list_measures', 'trace_measure', 'report_usage'];
  expect(requests).toEqual(
    tools.map((tool) => ({ modelId: 'wwi-finance', scopeId: 'scope-enterprise-demo', tool })),
  );
  await expect(history(page).getByRole('listitem')).toHaveCount(4);
  for (const tool of tools)
    await expect(history(page).getByText(tool, { exact: true })).toBeVisible();
  await history(page).getByText('Matched 4 Power BI visuals.').click();
  const raw = page.getByRole('region', { name: 'report_usage sample response' });
  await expect(raw).toContainText('Revenue by territory');
  await expect(raw).not.toContainText(/"expression"|"accessToken"|"secret"|"connectionString"/);
  await button(page, 'Revoke access').click();
  await expect(history(page)).toContainText('Access revoked');
  await expect(button(page, 'Ask my AI')).toHaveCount(0);
  await button(page, 'Try asking again').click();
  await expect(page.getByText(/Request blocked · No new metadata/)).toBeVisible();
  await expect(page.getByText(/3 successful reads · 1 blocked/)).toBeVisible();
  await expect(reply).toContainText('Cumulative revenue');
  await expect(history(page).getByText('Request blocked', { exact: true })).toBeVisible();
  await button(page, 'Reset demo').click();
  await expect(consent(page)).not.toBeChecked();
  await expect(button(page, 'Grant demo access')).toBeDisabled();
  await expect(history(page)).toHaveCount(0);
  await expect(reply).toHaveCount(0);
  expect(sent).toEqual([preview, preview, preview]);
});

test('revocation drops a pending response and cannot populate a new grant', async ({ page }) => {
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await page.route('**' + preview, async (r) => {
    calls++;
    if (calls !== 2) return r.continue();
    const result = await r.fetch();
    await hold;
    await r.fulfill({ response: result });
  });
  await page.goto(route);
  await grant(page);
  const pending = page.waitForRequest(
    (r) => r.url().endsWith(preview) && r.postData()?.includes('trace_measure') === true,
  );
  await button(page, 'Ask my AI').click();
  await pending;
  await expect(history(page)).toContainText('list_measures');
  await button(page, 'Revoke access').click();
  await expect(page.getByText(/1 successful read · 0 blocked/)).toBeVisible();
  await button(page, 'Reset demo').click();
  await grant(page);
  release();
  await expect(page.getByText(/0 successful reads · 0 blocked/)).toBeVisible();
  await expect(answer(page)).toHaveCount(0);
  await button(page, 'Ask my AI').click();
  await expect(answer(page)).toContainText('4 Power BI visuals');
  await expect(history(page).getByRole('listitem')).toHaveCount(4);
  expect(calls).toBe(5);
});

test('the demo expires locally and leaving the MCP view discards the temporary state', async ({
  page,
}) => {
  let reads = 0;
  page.on('request', (r) => {
    if (r.url().endsWith(preview)) reads++;
  });
  await page.clock.install();
  await page.goto(route);
  await grant(page);
  await page.clock.fastForward(15 * 60_000 + 1000);
  await expect(history(page)).toContainText('Access expired');
  await button(page, 'Try asking again').click();
  await expect(page.getByText(/0 successful reads · 1 blocked/)).toBeVisible();
  expect(reads).toBe(0);
  await button(page, 'Device code').click();
  await expect(page.getByText('How device login works')).toBeVisible();
  await button(page, 'Your AI · MCP').click();
  await expect(consent(page)).not.toBeChecked();
  await expect(history(page)).toHaveCount(0);
});

test('phone users can inspect the answer and revoke with the keyboard in dark mode', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(route);
  await button(page, 'Use dark theme').click();
  await grant(page);
  await page.keyboard.press('Enter');
  await expect(answer(page)).toContainText('4 Power BI visuals');
  await button(page, 'Review activity').click();
  await history(page).getByText('Matched 4 Power BI visuals.').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  const results = await new AxeBuilder({ page }).include('.mcp-sim').analyze();
  expect(
    results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => [v.id, v.nodes.map((n) => n.target)]),
  ).toEqual([]);
  await button(page, 'Revoke access').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Demo access revoked')).toBeInViewport();
});

const comparison = 'Why is Net Revenue different between Finance and Sales?';
const composer = (page: Page) =>
  page.getByRole('textbox', { name: /Ask about Net Revenue|Ask a follow-up/ });
async function ask(page: Page, text: string) {
  await composer(page).fill(text);
  await composer(page).press('Enter');
  await expect(page.getByRole('log').getByText(text, { exact: true }).last()).toBeVisible();
}

test('typed comparisons require consent, keep slice and evidence across turns, and open real Graph Explorer nodes', async ({
  page,
}) => {
  const requests: string[] = [];
  const bodies: unknown[] = [];
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (path === preview || path === '/api/v1/demo/wwi') requests.push(path);
    if (r.method() === 'POST') bodies.push(r.postDataJSON());
  });
  await page.goto(route);
  await grant(page);
  await button(page, 'Ask my AI').click();
  await expect(answer(page)).toContainText('4 Power BI visuals');
  await ask(page, comparison);
  await expect(button(page, 'Allow comparison')).toBeFocused();
  expect(requests).toEqual([preview, preview, preview]);
  await button(page, 'Allow comparison').click();
  const latest = answer(page).last();
  await expect(latest).toContainText('Finance reports $848,514.50 less than Sales');
  await expect(latest).toContainText('$167,537,735.10');
  await expect(latest).toContainText('$168,386,249.60');
  await expect(history(page)).toContainText('Comparison allowed');
  await expect(history(page)).toContainText('Studio totals');
  expect(requests.slice(3)).toEqual([preview, preview, '/api/v1/demo/wwi']);
  expect(bodies.slice(3)).toEqual(
    ['wwi-finance', 'wwi-sales'].map((modelId) => ({
      scopeId: 'scope-enterprise-demo',
      modelId,
      tool: 'trace_measure',
    })),
  );
  await ask(page, 'And May 2016?');
  await expect(latest).toContainText('$24,359.40');
  await ask(page, 'What about Southwest?');
  await expect(latest).toContainText('May 2016 · Southwest');
  await expect(latest).toContainText('$2,478.28');
  await expect(answer(page)).toHaveCount(4);
  const calls = requests.length;
  await ask(page, 'Show me the supporting evidence in Graph Explorer');
  await expect(latest.getByRole('link')).toHaveCount(3);
  expect(requests).toHaveLength(calls);
  const popup = page.waitForEvent('popup');
  await latest.getByRole('link', { name: 'Finance definition in Graph Explorer' }).click();
  const graph = await popup;
  const evidence = graph.getByRole('region', { name: 'Net Revenue comparison' });
  const center = graph.locator('.flow-card.center');
  const finder = graph.getByLabel('Find node', { exact: true });
  await expect(evidence).toContainText('May 2016 · Southwest');
  await expect(evidence.getByRole('link', { name: /WWI Finance/ })).toContainText(' - [Rebates]');
  await expect(evidence.getByRole('link', { name: /WWI Sales/ })).not.toContainText('[Rebates]');
  for (const label of ['Reconcile Net Revenue', 'Wide World Importers · Reconcile revenue']) {
    await expect(graph.getByRole('link', { name: label, exact: true })).toHaveAttribute(
      'href',
      '/revenue?period=2016-05&territory=Southwest',
    );
  }
  await expect(center).toContainText('$632,889.00');
  await expect(finder).toHaveValue('ObservedMeasure:wwi-finance-net-revenue');
  await expect(finder).toContainText('Rebates');
  await button(graph, 'Expand downstream').click();
  await expect(finder).toContainText('Cumulative revenue');
  await expect(evidence).toContainText('May 2016 · Southwest');
  await evidence.getByRole('link', { name: /WWI Sales/ }).click();
  await expect(finder).toHaveValue('ObservedMeasure:wwi-sales-net-revenue');
  await expect(center).toContainText('$635,367.28');
  await expect(finder).not.toContainText('Rebates · Observed Measure');
  await evidence.getByRole('link', { name: /^Rebates/ }).click();
  await expect(center).toContainText('$2,478.28');
  await expect(finder).toHaveValue('ObservedMeasure:wwi-finance-rebates');
  await expect(finder).toContainText('Demo allowances');
  await evidence.getByRole('link', { name: /Reconcile totals/ }).click();
  await expect(graph).toHaveURL(/revenue\?period=2016-05&territory=Southwest/);
  await graph.close();
  await ask(page, 'Which visuals are affected?');
  await expect(latest).toContainText('Revenue review');
  await expect(latest).toContainText('Sales performance');
  await ask(page, 'Which Finance visuals are indirect?');
  await expect(latest.getByRole('listitem')).toHaveCount(2);
  await expect(latest).not.toContainText('Net revenue KPI');
  await button(page, 'Revoke access').click();
  const count = requests.length;
  await expect(composer(page)).toHaveCount(0);
  await button(page, 'Try asking again').click();
  await expect(history(page)).toContainText('Request blocked');
  expect(requests).toHaveLength(count);
  await expect(answer(page).first()).toContainText('Net revenue KPI');
});

test('a declined extension, unsupported question and credential warning disclose no data and leave Finance usable', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith(preview) || r.url().endsWith('/api/v1/demo/wwi')) requests.push(r.url());
  });
  await page.goto(route);
  await grant(page);
  await ask(page, comparison);
  await button(page, 'Keep Finance only').click();
  await expect(history(page)).toContainText('Comparison declined');
  await ask(page, 'How many customers made a profit?');
  await expect(answer(page).last()).toContainText('I can trace Net Revenue');
  await ask(page, 'How big is the gap in London?');
  await expect(answer(page).last()).toContainText('Choose one WWI territory');
  await ask(page, 'Which visuals use Rebates?');
  await expect(answer(page).last()).toContainText('Net Revenue only');
  await expect(answer(page).last().getByRole('link')).toHaveCount(0);
  await composer(page).fill('password=example');
  await expect(page.getByRole('alert')).toContainText('Remove credentials');
  await expect(button(page, 'Ask my AI')).toBeDisabled();
  await composer(page).press('Enter');
  await expect(page.getByRole('log')).not.toContainText('password');
  expect(requests).toEqual([]);
  await ask(page, 'How is Finance Net Revenue calculated?');
  await expect(answer(page).last()).toContainText('Gross Sales, Returns, Discounts, and Rebates');
  expect(requests).toHaveLength(1);
  await button(page, 'Revoke access').click();
  await button(page, 'Reset demo').click();
  await expect(page.getByRole('log')).toHaveCount(0);
});

test('revocation discards a pending Studio comparison and the phone UI preserves keyboard access', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  let release!: () => void;
  const hold = new Promise<void>((r) => {
    release = r;
  });
  await page.route('**/api/v1/demo/wwi', async (route) => {
    const data = await route.fetch();
    await hold;
    await route.fulfill({ response: data });
  });
  await page.goto(route);
  await grant(page);
  await ask(page, comparison);
  await expect(button(page, 'Allow comparison')).toBeFocused();
  const pending = page.waitForRequest('**/api/v1/demo/wwi');
  await page.keyboard.press('Enter');
  await pending;
  await button(page, 'Revoke access').click();
  release();
  await expect(answer(page)).toContainText('Access ended');
  await expect(answer(page)).not.toContainText('$848,514.50');
  await expect(history(page)).not.toContainText('Studio totals');
  await expect(page.getByText(/2 successful reads · 0 blocked/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('Sales-only metadata questions never grant totals and a later comparison keeps the original expiry', async ({
  page,
}) => {
  let totals = 0;
  page.on('request', (r) => {
    if (r.url().endsWith('/api/v1/demo/wwi')) totals++;
  });
  await page.clock.install();
  await page.goto(route);
  await grant(page);
  await ask(page, 'Which visuals use Net Revenue in Sales?');
  await button(page, 'Allow Sales metadata').click();
  await expect(answer(page).last()).toContainText('Sales performance');
  await expect(history(page)).toContainText('Sales metadata allowed');
  await page.clock.fastForward(10 * 60_000);
  await ask(page, comparison);
  await expect(page.getByText('Include WWI sample totals?')).toBeVisible();
  await button(page, 'Keep metadata only').click();
  expect(totals).toBe(0);
  await ask(page, 'How big is the gap between Finance and Sales?');
  await button(page, 'Allow comparison').click();
  await expect(answer(page).last()).toContainText('$848,514.50');
  expect(totals).toBe(1);
  await page.clock.fastForward(5 * 60_000 + 1000);
  await expect(history(page)).toContainText('Access expired');
  await expect(composer(page)).toHaveCount(0);
});
