import { defineConfig, devices } from '@playwright/test';

// Run against a compiled Studio and a private fixture API. Tests that approve
// changes or revoke grants must never reuse a developer's running demo.
const studio = 'http://127.0.0.1:4321';
const apiPort = '4320';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: studio,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
    },
  ],
  webServer: [
    {
      command: 'tsx apps/api/src/index.ts',
      env: {
        NODE_ENV: 'test',
        METRICGRAPH_API_PORT: apiPort,
        METRICGRAPH_STUDIO_ORIGIN: studio,
        METRICGRAPH_DEMO_MODE: 'true',
        METRICGRAPH_AUTH_MODE: 'development',
        METRICGRAPH_FABRIC_PROVIDER: 'synthetic',
        METRICGRAPH_AI_ENABLED: 'false',
      },
      url: 'http://127.0.0.1:' + apiPort + '/healthz',
      timeout: 120_000,
    },
    {
      command:
        'npm run build -w @metricgraph/studio -- --outDir dist/e2e && ' +
        'npm run preview -w @metricgraph/studio -- --outDir dist/e2e --port 4321 --strictPort',
      env: { METRICGRAPH_API_PORT: apiPort },
      url: studio,
      timeout: 120_000,
    },
  ],
});
