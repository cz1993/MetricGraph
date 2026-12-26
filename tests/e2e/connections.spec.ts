import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const methods = ['Microsoft SSO', 'Device code', 'Fabric CLI', 'Power BI', 'Your AI · MCP'];

test('explains each trust boundary on mobile without starting a login or an AI request', async ({
  page,
}) => {
  const outbound: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.protocol === 'https:' || r.method() === 'POST') outbound.push(url.pathname);
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/connections');
  await button(page, 'Use dark theme').click();
  for (const name of methods) {
    await button(page, name).click();
    await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'What gets shared' })).toBeVisible();
    if (name === 'Device code') await expect(page.getByText(/Never use a code/)).toBeVisible();
    if (name === 'Power BI')
      await expect(page.getByText(/Connect-PowerBIServiceAccount/)).toBeVisible();
    await page.getByText('Inspect permissions and limits').click();
    await expect(page.getByText('Identity policy', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBe(360);
  }
  expect(outbound).toEqual([]);
  const results = await new AxeBuilder({ page }).include('.cx-grid').analyze();
  expect(
    results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => [v.id, v.nodes.map((n) => n.target)]),
  ).toEqual([]);
});

for (const method of ['fabric', 'powerbi']) {
  test(
    method +
      ' reviews workspace exports locally and sends only selected names before checking exact IDs',
    async ({ page }) => {
      const lookups: string[] = [];
      page.on('request', (r) => {
        if (r.url().endsWith('/fabric/resolve')) lookups.push(r.postData() ?? '');
      });
      await page.goto('/connections?method=' + method);
      const input = page.getByLabel('Workspace JSON');
      await input.fill('{"access_token":"example"}');
      await button(page, 'Review JSON locally').click();
      await expect(page.getByText(/Possible credential detected/)).toBeVisible();
      await expect(input).toHaveValue('');
      await button(page, 'Use sample JSON').click();
      const finance = page.getByRole('checkbox', { name: /Corporate Finance/ });
      await expect(finance).not.toBeChecked();
      await finance.check();
      expect(lookups).toHaveLength(0);
      await button(page, 'Check selected workspaces').click();
      await expect(page.getByRole('region', { name: 'Workspace resolutions' })).toContainText(
        '6e335e92-a2a2-4b5a-970a-bd6a89fbb765',
      );
      expect(lookups.map((v) => JSON.parse(v) as unknown)).toEqual([
        { names: ['Corporate Finance'] },
      ]);
      await button(page, 'Run capability preflight').click();
      await expect(page.getByText('Sample scan · 1 workspace', { exact: true })).toBeVisible();
      await finance.uncheck();
      await expect(button(page, 'Start initial scan')).toHaveCount(0);
      await button(page, 'Clear import').click();
      await expect(input).toHaveValue('');
    },
  );
}

test('changing an ambiguous workspace invalidates the preflight even when the count stays the same', async ({
  page,
}) => {
  await page.goto('/connections');
  await button(page, 'Resolve and check access').click();
  const choice = page.getByLabel('Select Regional Sales workspace');
  await choice.selectOption({ label: 'Regional Sales · …4441' });
  await button(page, 'Run capability preflight').click();
  await expect(button(page, 'Start initial scan')).toBeEnabled();
  await choice.selectOption({ label: 'Regional Sales · …4442' });
  await expect(button(page, 'Start initial scan')).toHaveCount(0);
  await expect(button(page, 'Run capability preflight')).toBeEnabled();
});

test('MCP preview contains WWI Net Revenue dependencies and a credential-free local configuration', async ({
  page,
}) => {
  await page.goto('/connections?method=mcp');
  await button(page, 'Preview tool response').click();
  const response = page.getByRole('region', { name: 'Example MCP response' });
  await expect(response).toContainText('Net Revenue');
  await expect(response).toContainText('UNTRUSTED_METADATA');
  await expect(response).not.toContainText(/expression|connectionString|invoiceRows|checksum/i);
  await page
    .getByRole('combobox', { name: 'Tool response', exact: true })
    .selectOption('mg_assess_change_impact');
  await expect(response).toContainText('"visuals"');
  await page
    .getByRole('combobox', { name: 'Tool response', exact: true })
    .selectOption('mg_resolve_metric');
  await expect(response).toContainText('"measures"');
  await expect(button(page, 'Create temporary grant')).toHaveCount(0);
  await page.getByLabel('Local MetricGraph folder').fill('/opt/MetricGraph');
  const config = page.locator('.cx-config pre');
  await expect(config).toContainText('/opt/MetricGraph');
  await expect(config).toContainText('mcp:demo');
  await expect(config).not.toContainText(/GRANT|accessToken|secret/i);
  await button(page, 'Close preview').click();
  await expect(response).toHaveCount(0);
});

test('Entra sign-in screen supports cancellation, verifies the device session and forgets it on sign-out', async ({
  page,
}) => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const scope = 'api://22222222-2222-4222-8222-222222222222/access_as_user';
  const clientId = '33333333-3333-4333-8333-333333333333';
  const expires = Date.now() + 60000;
  const marker = 'device-login-test-fixture';
  let cancelled = 0,
    sessionChecks = 0;
  await page.route('https://**', (r) => r.abort());
  await page.route('**/api/v1/auth/options', (r) =>
    r.fulfill({ json: { mode: 'entra', tenantId, clientId, scope, deviceLogin: true } }),
  );
  await page.route('**/api/v1/auth/device/start', (r) =>
    r.fulfill({
      json: {
        handle: 'fixture',
        userCode: 'EXAMPLE',
        expiresAt: new Date(expires),
        intervalSeconds: cancelled ? 0.1 : 10,
        verificationUri: 'https://microsoft.com/devicelogin',
      },
    }),
  );
  await page.route('**/api/v1/auth/device/cancel', (r) => {
    cancelled++;
    return r.fulfill({ json: { success: true } });
  });
  await page.route('**/api/v1/auth/device/poll', (r) =>
    r.fulfill({ json: { status: 'complete', accessToken: marker, expiresAt: new Date(expires) } }),
  );
  await page.route('**/api/v1/session', (r) => {
    if (r.request().headers().authorization !== 'Bearer ' + marker)
      return r.fulfill({ status: 401, json: {} });
    sessionChecks++;
    return r.fulfill({
      json: {
        actor: {
          mode: 'entra',
          accessExpiresAt: expires,
          tenantId,
          id: 'user',
          name: 'Test user',
          roles: ['Viewer'],
        },
      },
    });
  });
  await page.goto('/connections?method=device');
  await expect(button(page, 'Sign in with Microsoft SSO')).toBeEnabled();
  await button(page, 'Use device code').click();
  await expect(page.getByText('EXAMPLE', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Microsoft device login' })).toHaveAttribute(
    'href',
    'https://microsoft.com/devicelogin',
  );
  await button(page, 'Cancel device sign-in').click();
  await expect.poll(() => cancelled).toBe(1);
  await button(page, 'Use device code').click();
  await expect(page.getByText('Test user', { exact: true })).toBeVisible();
  await expect(page.getByText(/An administrator must select/)).toBeVisible();
  expect(sessionChecks).toBeGreaterThanOrEqual(2);
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie])),
  ).not.toContain(marker);
  // Signing out reloads the document to clear the previous user's state.
  const reload = page.waitForEvent('load');
  await button(page, 'Sign out').click();
  await reload;
  await expect(page.getByRole('heading', { name: 'Sign in to MetricGraph' })).toBeVisible();
  await expect(page.getByText('Test user', { exact: true })).toHaveCount(0);
});

test('live MCP setup requires a preview and consent, keeps the grant out of client JSON and supports revocation', async ({
  page,
}) => {
  const base = '**/api/v1/connections/mcp';
  const model = {
    scopeId: 'approved',
    modelId: 'ledger',
    scopeName: 'Granted scope',
    workspaceName: 'Finance',
    name: 'Ledger',
    stale: false,
    synthetic: false,
  };
  const grant = {
    id: 'temporary',
    scopeId: model.scopeId,
    modelId: model.modelId,
    expiresAt: Date.now() + 300000,
    reads: 0,
    lastTool: null,
    lastReadAt: null,
  };
  let active = false;
  const sample = 'illustrative-test-value';
  await page.route('**/api/v1/lineage', (r) =>
    r.fulfill({ json: { items: [model, { ...model, modelId: 'stale', stale: true }] } }),
  );
  await page.route(base, (r) =>
    r.fulfill({ json: { mode: 'live', minutes: 15, grants: active ? [grant] : [] } }),
  );
  await page.route(base + '/preview', (r) =>
    r.fulfill({
      json: {
        measure: 'Net Revenue',
        reviewId: 'reviewed',
        tool: 'mg_trace_business_lineage',
        observedAt: new Date(),
        result: { model: 'Ledger' },
      },
    }),
  );
  await page.route(base + '/grants', (r) => {
    expect(r.request().postDataJSON()).toEqual({
      modelId: model.modelId,
      scopeId: model.scopeId,
      reviewId: 'reviewed',
      confirmed: true,
    });
    active = true;
    return r.fulfill({ status: 201, json: { grant, secret: sample } });
  });
  await page.route(base + '/grants/temporary', (r) => {
    expect(r.request().method()).toBe('DELETE');
    active = false;
    return r.fulfill({ status: 204 });
  });
  await page.goto('/connections?method=mcp');
  const select = page.getByLabel('Model to share');
  await expect(select.locator('option')).toHaveCount(2);
  await select.selectOption({ index: 1 });
  const issue = button(page, 'Create temporary grant');
  await expect(issue).toHaveCount(0);
  await button(page, 'Preview tool response').click();
  await expect(issue).toBeDisabled();
  await page.getByRole('checkbox', { name: /I approve sharing/ }).check();
  await issue.click();
  await expect(page.getByLabel('Temporary grant', { exact: true })).toHaveValue(sample);
  await expect(page.locator('.cx-config pre')).not.toContainText(/GRANT|illustrative-test-value/);
  await expect(page.getByText(/Signing out leaves grants active/)).toBeVisible();
  await button(page, 'Revoke').click();
  await expect(button(page, 'Copy grant')).toHaveCount(0);
  await expect(button(page, 'Revoke')).toHaveCount(0);
  expect(active).toBe(false);
});

test('paired access only offers current models in the same scope and requires a fresh preview on changes', async ({
  page,
}) => {
  const base = '**/api/v1/connections/mcp';
  const model = {
    scopeId: 's1',
    modelId: 'f',
    scopeName: 'Shared',
    workspaceName: 'Finance',
    name: 'Finance model',
    stale: false,
    synthetic: false,
  };
  const peer = { ...model, workspaceName: 'Sales', name: 'Sales model', modelId: 's' };
  const items = [
    model,
    peer,
    { ...peer, modelId: 'other', scopeId: 's2' },
    { ...peer, modelId: 'old', stale: true },
  ];
  await page.route('**/api/v1/lineage', (r) => r.fulfill({ json: { items } }));
  await page.route(base, (r) => r.fulfill({ json: { mode: 'live', minutes: 15, grants: [] } }));
  await page.route(base + '/preview', (r) => {
    const body = r.request().postDataJSON() as { tool: string; comparisonModelId?: string };
    const observedAt = new Date().toISOString();
    return r.fulfill({
      json: {
        measure: 'Net Revenue',
        reviewId: body.comparisonModelId ? 'paired' : 'single',
        tool: body.tool,
        observedAt,
        result: {},
        ...(body.comparisonModelId ? { comparison: { modelId: 's', observedAt } } : {}),
      },
    });
  });
  await page.goto('/connections?method=mcp');
  await page.getByLabel('Model to share').selectOption({ index: 1 });
  const select = page.getByLabel('Comparison model (optional)');
  await expect(select.locator('option')).toHaveCount(2);
  await button(page, 'Preview tool response').click();
  const approval = page.getByRole('checkbox', { name: /I approve sharing/ });
  await approval.check();
  await select.selectOption('s');
  await expect(approval).toHaveCount(0);
  await button(page, 'Preview tool response').click();
  await expect(approval).not.toBeChecked();
  await expect(page.getByText(/Comparison with Sales model/)).toBeVisible();
  await page
    .getByRole('combobox', { name: 'Tool response', exact: true })
    .selectOption('mg_explain_variance');
  await expect(approval).toHaveAccessibleName(/both models/);
  await approval.check();
  const submitted = page.waitForRequest('**/api/v1/connections/mcp/grants');
  await page.route(base + '/grants', (r) =>
    r.fulfill({ status: 409, json: { message: 'The reviewed model changed or is unavailable.' } }),
  );
  await button(page, 'Create temporary grant').click();
  expect((await submitted).postDataJSON()).toEqual({
    scopeId: 's1',
    modelId: 'f',
    comparisonModelId: 's',
    confirmed: true,
    reviewId: 'paired',
  });
  await expect(page.getByRole('alert')).toContainText('reviewed model changed');
  await expect(page.getByLabel('Temporary grant', { exact: true })).toHaveCount(0);
});
