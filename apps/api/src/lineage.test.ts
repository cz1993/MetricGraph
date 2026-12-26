import { PGlite } from '@electric-sql/pglite';
import type { Pool } from 'pg';
import type { ModelLineage } from '@metricgraph/contracts';
import { PostgresRegistryRepository } from '@metricgraph/domain';
import {
  MicrosoftApiClient,
  PowerBiAdminScannerProvider,
  type FabricProviderSet,
} from '@metricgraph/fabric-connector';
import { traceMeasure, visualPairs, sourceImpact } from '@metricgraph/graph';
import { readMigration } from '../../../tools/migrate.js';
import { PostgresScanJobStore } from '../../worker/src/job-store.js';
import { ScanWorker } from '../../worker/src/worker.js';
import { createApp } from './app.js';
import { PostgresRuntimeRepository } from './runtime-repository.js';
import { ApplicationState } from './state.js';

const workspace = '11111111-1111-4111-8111-111111111111';
const hidden = '22222222-2222-4222-8222-222222222222';
const part = (path: string, value: string) => ({
  path,
  payload: Buffer.from(value).toString('base64'),
  payloadType: 'InlineBase64',
});
function visual(name: string, role: string, kind: string, field: string, entity = 'Sales') {
  return part(
    'definition/pages/summary/visuals/' + name + '/visual.json',
    JSON.stringify({
      visual: {
        visualType: 'matrix',
        query: {
          queryState: {
            [role]: {
              projections: [
                {
                  field: {
                    [kind]: { Property: field, Expression: { SourceRef: { Entity: entity } } },
                  },
                },
              ],
            },
          },
        },
      },
    }),
  );
}

it('traces an authorized scan from a source through nested measures to specific PBIR visuals and fails closed on scope changes', async () => {
  const database = new PGlite();
  const query = database.query.bind(database) as Pool['query'];
  const pool = {
    query,
    connect: async () => ({ query, release: () => undefined }),
  } as unknown as Pool;
  await database.exec(await readMigration('up'));
  const runtime = new PostgresRuntimeRepository(pool);
  const store = new PostgresScanJobStore(pool);
  const app = await createApp(
    new ApplicationState(new PostgresRegistryRepository(pool), 'worker', runtime),
  );
  try {
    await database.exec(`INSERT INTO workspace_scopes VALUES ('shared','synthetic-tenant','Shared',1,'ACTIVE','STRICT','scanner',now(),now());
      INSERT INTO workspace_scope_entries VALUES ('e','shared','${workspace}','Finance','Finance','Finance','ACTIVE','scanner',now(),now());
      INSERT INTO scan_jobs(id,scope_id,type,status,stage,started_by,created_at,updated_at)
        VALUES ('one','shared','INITIAL','QUEUED','RESOLVING_SCOPE','scanner',now(),now())`);
    const dataset = {
      id: 'ledger',
      name: 'Sales ledger',
      datasourceUsages: [{ datasourceInstanceId: 'one' }],
      upstreamDataflows: [
        { groupId: workspace, targetDataflowId: 'local' },
        { groupId: hidden, targetDataflowId: 'unknown' },
      ],
      expressions: [{ expression: 'unwanted parameter' }],
      tables: [
        {
          name: 'Sales',
          source: [{ expression: 'let Source = Sql.Database("server","erp") in Source' }],
          columns: [
            { name: 'Amount', dataType: 'decimal' },
            { name: 'Region', dataType: 'string' },
          ],
          measures: [
            { name: 'Total', expression: 'SUM(Sales[Amount])' },
            { name: 'Adjusted', expression: '[Total]*1.1' },
            { name: 'Row count', expression: 'COUNTROWS(Sales)' },
          ],
        },
        {
          name: 'Other',
          source: [
            {
              expression: `let Source = PowerPlatform.Dataflows(null), WS = Source{[workspaceId="${workspace}"]}[Data], Flow = WS{[dataflowId="local"]}[Data] in Flow`,
            },
          ],
          columns: [{ name: 'Region' }],
          measures: [{ name: 'Regions', expression: 'COUNTROWS(ALL(Other))' }],
        },
      ],
    };
    const scannerBody = {
      datasourceInstances: [
        {
          datasourceType: 'Sql',
          datasourceId: 'one',
          connectionDetails: { server: 'server', database: 'erp', url: 'private-url' },
          connectionString: 'excluded',
        },
        {
          datasourceType: 'Cloud',
          datasourceId: 'two',
          connectionDetails: { database: 'upstream' },
        },
        { datasourceId: 'unused', connectionDetails: { database: 'unrelated' } },
      ],
      workspaces: [
        {
          id: workspace,
          name: 'Finance',
          datasets: [dataset],
          reports: [{ id: 'report', name: 'Board', datasetId: 'ledger' }],
          dataflows: [
            {
              objectId: 'local',
              name: 'Sales preparation',
              datasourceUsages: [{ datasourceInstanceId: 'two' }],
            },
          ],
        },
        {
          id: hidden,
          name: 'Unrelated workspace',
          dataflows: [{ objectId: 'unknown', name: 'Forbidden' }],
        },
      ],
    };
    const fetchMock = vi.fn(async (url: string) =>
      Response.json(
        url.includes('getInfo')
          ? { id: 'provider' }
          : url.includes('scanStatus')
            ? { status: 'Succeeded' }
            : scannerBody,
      ),
    );
    const scanner = new PowerBiAdminScannerProvider(
      new MicrosoftApiClient(
        { getToken: async () => 'test' },
        'metadata',
        fetchMock as typeof fetch,
      ),
    );
    const providers = {
      mode: 'fabric',
      metadataScanner: scanner,
      capabilities: { isAvailable: () => true, get: () => ({}) },
      semanticModelDefinitions: {
        getSemanticModelDefinition: async () => ({
          coverage: 'COMPLETE',
          parts: [
            part(
              'definition/relationships.tmdl',
              "relationship 'Sales region'\n\tfromColumn: Sales.Region\n\ttoColumn: Other.Region\n\tisActive: false",
            ),
          ],
        }),
      },
      reportDefinitions: {
        getReportDefinition: async () => ({
          coverage: 'COMPLETE',
          parts: [
            part(
              'definition/pages/summary/page.json',
              JSON.stringify({ displayName: 'Executive summary' }),
            ),
            visual('card', 'Values', 'Measure', 'Adjusted'),
            visual('trend', 'Series', 'Column', 'Region'),
            visual('invalid', 'Series', 'Column', 'Region', 'Wrong'),
          ],
        }),
      },
    } as unknown as FabricProviderSet;
    await new ScanWorker(store, providers, 'worker').runOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toContain('datasourceDetails=true');
    expect((await database.query('SELECT status,last_error FROM scan_jobs')).rows).toEqual([
      { status: 'COMPLETED_WITH_GAPS', last_error: null },
    ]);
    const snapshots = JSON.stringify(
      (await database.query('SELECT normalized_payload FROM scan_snapshots')).rows,
    );
    expect(snapshots).not.toMatch(
      /private-url|excluded|unrelated|Forbidden|unwanted parameter|Sql\.Database/,
    );
    const list = async () =>
      (await app.inject('/api/v1/lineage')).json<{ items: ModelLineage[] }>();
    expect((await list()).items).toEqual([]);
    await database.exec(
      "INSERT INTO metadata_scope_grants VALUES ('shared','synthetic-tenant','development-user')",
    );
    const [index] = (await list()).items;
    expect(index).toMatchObject({
      scopeId: 'shared',
      workspaceId: workspace,
      name: 'Sales ledger',
      stale: false,
      synthetic: false,
    });
    expect(index).not.toHaveProperty('measures');
    const url = '/api/v1/lineage/' + index!.modelId;
    expect((await app.inject(url)).statusCode).toBe(400);
    expect((await app.inject(url + '?scopeId=other')).statusCode).toBe(404);
    const read = async () => app.inject(url + '?scopeId=shared');
    const model = (await read()).json<ModelLineage>();
    expect(model.assets.map((a) => a.name)).toEqual(
      expect.arrayContaining(['erp · server', 'upstream', 'Sales preparation']),
    );
    expect(model.inputs).toEqual(['source:one', 'flow:' + workspace + ':local']);
    expect(model.relationships).toMatchObject([
      { name: 'Sales region', active: false, fromTable: 'Sales', toTable: 'Other' },
    ]);
    expect(model.gaps.join(' ')).toContain('outside');
    const base = model.measures.find((m) => m.name === 'Total')!;
    const trace = traceMeasure(model, base.id);
    expect(sourceImpact(model, 'source:one').measures.map((m) => m.name)).toContain('Row count');
    expect(sourceImpact(model, 'source:two').measures.map((m) => m.name)).toEqual(['Regions']);
    const rows = traceMeasure(model, model.measures.find((m) => m.name === 'Row count')!.id);
    expect(rows.dimensions).toHaveLength(0);
    expect([...rows.tables]).toEqual(['Sales']);
    expect([...rows.sources]).toEqual(['source:one']);
    expect([...trace.sources]).toEqual(['source:one']);
    expect(trace.dimensions.map((d) => d.columnName)).toEqual(['Amount']);
    expect(trace.uses).toMatchObject([
      {
        visual: { name: 'card', type: 'matrix', pageName: 'Executive summary' },
        measure: { role: 'Values' },
        dimensions: [],
      },
    ]);
    expect(visualPairs(model)).toHaveLength(1);
    expect(model.reports[0]!.visuals).toHaveLength(2);
    expect(model.reports[0]!.coverage).toBe('PARTIAL');
    expect((await database.query('SELECT provenance FROM usage_observations')).rows).toMatchObject([
      { provenance: { coverageState: 'PARTIAL', confidence: 0.65 } },
    ]);
    const actor = { id: 'development-user', tenantId: 'synthetic-tenant' };
    expect(await runtime.previousLineage(actor, model)).toBeNull();
    const graph = await runtime.graph({
      actor,
      scopeId: 'shared',
      focusNodeId: base.id,
      lens: 'DEPENDENCIES',
      depth: 5,
      direction: 'BOTH',
      limit: 100,
    });
    expect(graph?.nodes.map((n) => n.kind)).toEqual(
      expect.arrayContaining(['SourceAsset', 'ReportPage', 'ReportVisual', 'ModelTable']),
    );
    expect(graph?.edges.map((e) => e.type)).toEqual(
      expect.arrayContaining(['READS_FROM', 'BINDS_FIELD', 'HAS_PAGE', 'HAS_VISUAL', 'DEPENDS_ON']),
    );
    expect(
      await runtime.lineage({ ...actor, tenantId: 'wrong' }, 'shared', index!.modelId),
    ).toBeNull();
    const ingestion = async () =>
      (await database.query('SELECT metadata_checksum FROM semantic_models')).rows;
    const initial = await ingestion();
    await database.exec(`INSERT INTO scan_jobs(id,scope_id,type,status,stage,started_by,created_at,updated_at)
      VALUES ('two','shared','INITIAL','QUEUED','RESOLVING_SCOPE','scanner',now(),now())`);
    scannerBody.datasourceInstances[0]!.connectionDetails.database = 'replacement';
    await new ScanWorker(store, providers, 'worker').runOnce();
    const replacement = (await read()).json<ModelLineage>();
    expect(replacement.checksum).not.toEqual(model.checksum);
    expect((await runtime.previousLineage(actor, replacement))?.checksum).toBe(model.checksum);
    expect(await runtime.previousLineage({ ...actor, tenantId: 'wrong' }, replacement)).toBeNull();
    expect(await runtime.previousLineage(actor, model)).toBeNull();
    expect(replacement.tables.find((t) => t.name === 'Sales')!.sourceIds).toEqual([]);
    expect(await ingestion()).toEqual(initial);
    await database.exec(`INSERT INTO scan_jobs(id,scope_id,type,status,stage,started_by,created_at,updated_at)
      VALUES ('three','shared','INITIAL','QUEUED','RESOLVING_SCOPE','scanner',now(),now())`);
    providers.semanticModelDefinitions.getSemanticModelDefinition = async () => ({
      coverage: 'UNAVAILABLE',
      limitation: 'Disabled',
      format: null,
      parts: [],
    });
    await new ScanWorker(store, providers, 'worker').runOnce();
    expect((await read()).json<ModelLineage>().checksum).not.toEqual(replacement.checksum);
    expect(await ingestion()).toEqual(initial);
    await database.exec('UPDATE graph_scope_snapshots SET stale=true');
    expect((await read()).json()).toMatchObject({ stale: true });
    await database.exec('UPDATE workspace_scopes SET revision=2');
    expect((await read()).statusCode).toBe(404);
    expect((await list()).items).toEqual([]);
  } finally {
    await app.close();
    await database.close();
  }
}, 30000);
