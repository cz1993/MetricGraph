import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

process.env.LOG_LEVEL = 'fatal';
process.env.METRICGRAPH_DEMO_MODE = 'true';
process.env.METRICGRAPH_AUTH_MODE = 'development';
process.env.METRICGRAPH_AI_ENABLED = 'false';
process.env.METRICGRAPH_AI_PROVIDER = 'DISABLED';

const [{ createApp }, { syntheticEstate }] = await Promise.all([
  import('../apps/api/src/app.js'),
  import('@metricgraph/test-fixtures'),
]);

const app = await createApp();

async function request<T>(input: {
  method?: 'GET' | 'POST';
  url: string;
  payload?: unknown;
}): Promise<T> {
  const response = await app.inject(
    input.payload === undefined
      ? { method: input.method ?? 'GET', url: input.url }
      : {
          method: input.method ?? 'POST',
          url: input.url,
          payload: JSON.stringify(input.payload),
          headers: { 'content-type': 'application/json' },
        },
  );
  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new Error(`Demo snapshot request failed: ${input.url} (${response.statusCode}).`);
  }
  return response.json<T>();
}

const session = await request({ url: '/api/v1/session' });
const overview = await request({ url: '/api/v1/overview' });
const kpis = await request<{ items: Array<{ id: string }> }>({ url: '/api/v1/kpis' });
const sandbox = await request({ url: '/api/v1/sandbox' });
const governance = await request({ url: '/api/v1/governance-health' });
const capabilities = await request({ url: '/api/v1/connections/capabilities' });
const agentConfiguration = await request({ url: '/api/v1/agent/configuration' });
const scopes = await request<{ items: Array<{ id: string }> }>({ url: '/api/v1/scopes' });
const matrix = await request({ url: '/api/v1/matrix' });
const resolutionExamples = await request({
  method: 'POST',
  url: '/api/v1/connections/fabric/resolve',
  payload: {
    names: [...new Set(syntheticEstate.workspaces.map(({ displayName }) => displayName))].concat(
      'Workspace that does not exist',
    ),
  },
});
const preflight = await request({
  method: 'POST',
  url: '/api/v1/connections/fabric/preflight',
  payload: { workspaceIds: syntheticEstate.workspaces.map(({ workspaceId }) => workspaceId) },
});
const scan = await request({
  method: 'POST',
  url: `/api/v1/scopes/${scopes.items[0]!.id}/scans`,
});

const kpiRecords: Record<string, unknown> = {};
for (const kpi of kpis.items) {
  kpiRecords[kpi.id] = await request({ url: `/api/v1/kpis/${encodeURIComponent(kpi.id)}` });
}

const measures: unknown[] = [];
for (let page = 1; page <= 10; page += 1) {
  const response = await request<{ items: unknown[] }>({
    url: `/api/v1/measures?page=${page}&pageSize=100`,
  });
  measures.push(...response.items);
}

const reviews: unknown[] = [];
for (const triage of ['GOVERNED', 'CANDIDATE', 'CONFLICTING', 'DUPLICATE', 'PLACEHOLDER']) {
  const response = await request<{ items: unknown[] }>({
    url: `/api/v1/review-cases?page=1&pageSize=100&triage=${triage}`,
  });
  reviews.push(...response.items);
}

const graph: Record<string, unknown> = {};
for (const lens of ['BUSINESS', 'DEPENDENCIES', 'USAGE_IMPACT', 'RECONCILIATION', 'SANDBOX']) {
  for (const depth of [1, 2, 3]) {
    for (const direction of ['UPSTREAM', 'DOWNSTREAM', 'BOTH']) {
      graph[`${lens}:${depth}:${direction}`] = await request({
        url: `/api/v1/graph/graph-enterprise-estate?lens=${lens}&depth=${depth}&direction=${direction}&limit=120`,
      });
    }
  }
}

const searchIndex = [
  ...syntheticEstate.kpiConcepts.map((item) => ({
    id: item.id,
    label: item.name,
    kind: 'KPI',
    href: `/catalog/${item.id}`,
    context: `${item.domain} · ${item.lifecycle}`,
  })),
  ...syntheticEstate.observedMeasures.map((item) => ({
    id: item.id,
    label: item.name,
    kind: 'MEASURE',
    href: `/measures?q=${encodeURIComponent(item.name)}`,
    context: `${item.tableName} · ${item.semanticModelId}`,
  })),
  ...syntheticEstate.reports.map((item) => ({
    id: item.id,
    label: item.name,
    kind: 'REPORT',
    href: `/graph?focus=graph-report-${item.id}`,
    context: `${item.format} · ${item.workspaceId}`,
  })),
];

const outputDirectory = resolve('apps/studio/public/demo-data');
await mkdir(outputDirectory, { recursive: true });
const writeJson = (name: string, value: unknown) =>
  writeFile(resolve(outputDirectory, name), `${JSON.stringify(value)}\n`, 'utf8');

await Promise.all([
  writeJson('core.json', {
    session,
    overview,
    kpis,
    sandbox,
    governance,
    capabilities,
    agentConfiguration,
    scopes,
    matrix,
    resolutionExamples,
    preflight,
    scope: scopes.items[0],
    scan,
  }),
  writeJson('kpi-records.json', kpiRecords),
  writeJson('measures.json', { items: measures }),
  writeJson('reviews.json', { items: reviews }),
  writeJson('graph.json', graph),
  writeJson('search.json', { items: searchIndex }),
]);

await app.close();
