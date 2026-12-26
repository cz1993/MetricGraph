import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { mcpRequiresPair } from '@metricgraph/contracts';
import { toolNames } from './mcp/read.js';

process.env.LOG_LEVEL = 'fatal';
process.env.METRICGRAPH_DEMO_MODE = 'true';
process.env.METRICGRAPH_FABRIC_PROVIDER = 'synthetic';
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
const wwi = await request({ url: '/api/v1/demo/wwi' });
const overview = await request({ url: '/api/v1/overview' });
const kpis = await request<{ items: Array<{ id: string }> }>({ url: '/api/v1/kpis' });
const sandbox = await request({ url: '/api/v1/sandbox' });
const governance = await request({ url: '/api/v1/governance-health' });
const capabilities = await request({ url: '/api/v1/connections/capabilities' });
const agentConfiguration = await request({ url: '/api/v1/agent/configuration' });
const scopes = await request<{ items: Array<{ id: string }> }>({ url: '/api/v1/scopes' });
const lineage = await request<{ items: { modelId: string; scopeId: string }[] }>({
  url: '/api/v1/lineage',
});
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
const countsById = Object.fromEntries(
  await Promise.all(
    syntheticEstate.workspaces.map(
      async (w) =>
        [
          w.workspaceId,
          (
            await request<{ counts: unknown }>({
              method: 'POST',
              url: '/api/v1/connections/fabric/preflight',
              payload: { workspaceIds: [w.workspaceId] },
            })
          ).counts,
        ] as const,
    ),
  ),
);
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

// The estate endpoint returns the same bounded snapshot for every lens.
// Ship it once and traverse only the relationships present in the snapshot.
const graph = await request({
  url: '/api/v1/graph/graph-enterprise-estate?lens=BUSINESS&depth=2&direction=BOTH&limit=120',
});

// Keep full local WWI neighborhoods for all graph lenses in the offline build.
const wwiNodes = syntheticEstate.graphNodes.filter((n) => /^(kpi-)?wwi-/.test(n.sourceRecordId));
const wwiIds = new Set(wwiNodes.map((n) => n.id));
const wwiEdges = syntheticEstate.graphEdges.filter(
  (e) => wwiIds.has(e.sourceNodeId) && wwiIds.has(e.targetNodeId),
);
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

// Preserve every measure's Trace link without loading the entire estate at once.
for (const [i, m] of lineage.items.entries()) {
  const model = await request({
    url: `/api/v1/lineage/${encodeURIComponent(m.modelId)}?scopeId=${encodeURIComponent(m.scopeId)}`,
  });
  await writeJson(`lineage-${i}.json`, model);
}

// Keep the Sales previews out of the initial Finance walkthrough.
for (const key of ['wwi-finance', 'wwi-sales', 'wwi-pair']) {
  const pair = key === 'wwi-pair';
  const modelId = pair ? 'wwi-finance' : key;
  const previews = Object.fromEntries(
    await Promise.all(
      toolNames
        .filter((tool) => mcpRequiresPair(tool) === pair)
        .map(
          async (tool) =>
            [
              tool,
              await request({
                method: 'POST',
                url: '/api/v1/connections/mcp/preview',
                payload: {
                  scopeId: 'scope-enterprise-demo',
                  modelId,
                  tool,
                  ...(pair ? { comparisonModelId: 'wwi-sales' } : {}),
                },
              }),
            ] as const,
        ),
    ),
  );
  await writeJson(`mcp-${key}.json`, previews);
}

await Promise.all([
  writeJson('lineage.json', lineage),
  copyFile(
    resolve('docs/assets/portfolio/metricgraph.png'),
    resolve(outputDirectory, 'metricgraph.png'),
  ),
  copyFile(resolve('tools/wwi/LICENSE-WWI.txt'), resolve(outputDirectory, 'LICENSE-WWI.txt')),
  writeJson('wwi.json', wwi),
  writeJson('wwi-graph.json', { nodes: wwiNodes, edges: wwiEdges }),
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
    countsById,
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
