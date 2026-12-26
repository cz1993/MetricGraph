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
