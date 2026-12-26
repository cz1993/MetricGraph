import { readFile } from 'node:fs/promises';
import { chromium, expect, type Locator } from '@playwright/test';
import { preview } from 'vite';

// Exercise the production bundle on the same subpath as GitHub Pages.
// Captures are opt-in so routine checks cannot replace the public screenshots.
const capture = process.argv.includes('--capture');
const server = await preview({
  root: 'apps/studio',
  base: '/MetricGraph/',
  preview: { host: '127.0.0.1', port: 4483, strictPort: true },
});
try {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1512, height: 1130 },
      deviceScaleFactor: capture ? 2 : 1,
      reducedMotion: 'reduce',
      timezoneId: 'UTC',
      locale: 'en-US',
    });
    const home = new URL(server.resolvedUrls!.local[0]!);
    const failures: string[] = [];
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('response', (response) => {
      if (response.status() >= 400) failures.push(String(response.status()) + ' ' + response.url());
    });
    await page.route('**/*', async (route) => {
      const request = route.request();
      if (request.method() === 'GET' && request.url().startsWith(home.href)) {
        await route.continue();
      } else {
        failures.push('Unexpected request outside the static demo');
        await route.abort();
      }
    });

    const snapshot = async (area: Locator, filename: string) => {
      if (!capture) return;
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await area.screenshot({ path: 'docs/assets/portfolio/' + filename + '.png' });
    };
    const tour = page.getByRole('navigation', { name: 'Demo tour' });
    const visit = (name: string) => tour.getByRole('link', { name, exact: true }).click();
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await page.goto(home.href);
    await expect(page.getByRole('region', { name: 'Revenue comparison' })).toContainText(
      '$848,514.50',
    );
    const image = await page.locator('meta[property="og:image"]').getAttribute('content');
    const card = await page.request.get(new URL(new URL(image!).pathname, home).href);
    expect(card.headers()['content-type']).toContain('image/png');
    const license = await page.request.get(new URL('demo-data/LICENSE-WWI.txt', home).href);
    expect(await license.text()).toBe(await readFile('tools/wwi/LICENSE-WWI.txt', 'utf8'));
    await snapshot(page.locator('.wwi'), 'revenue');

    await visit('Trace lineage');
    await click('Expand upstream');
    await click('Expand downstream');
    const finder = page.getByLabel('Find node', { exact: true });
    await expect(finder).toContainText('WWI invoice register');
    await expect(finder).toContainText('Cumulative revenue');
    await click('Fit graph');
    await snapshot(page.locator('.flow-sheet'), 'lineage');
    await click('Use dark theme');
    await snapshot(page.locator('.flow-sheet'), 'lineage-dark');
    await click('Use light theme');

    await visit('Ask with MCP');
    await page.reload();
    await page.getByRole('checkbox', { name: /MetricGraph MCP/ }).check();
    await page.getByRole('checkbox', { name: /Microsoft Fabric IQ MCP/ }).check();
    await click('Grant demo access');
    await click('Ask my AI');
    await click('Allow Sales metadata');
    await expect(page.getByRole('region', { name: 'Simulated AI answer' })).toContainText(
      'Finance reports $848,514.50 less than Sales',
    );
    await snapshot(page.locator('.mcp-sim'), 'mcp');
    await click('Revoke access');
    await click('Try asking again');
    await expect(page.getByText('6 successful reads · 1 blocked')).toBeVisible();

    await page.setViewportSize({ width: 360, height: 812 });
    await visit('Net Revenue');
    await expect(page.getByRole('heading', { name: 'Net Revenue', exact: true })).toBeVisible();
    await expect(tour.getByRole('link', { name: 'Ask with MCP' })).toBeInViewport();
    expect(failures).toEqual([]);
    console.log('Pages tour passed at /MetricGraph/ with local sample files only.');
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
