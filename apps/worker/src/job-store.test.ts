import { PGlite } from '@electric-sql/pglite';
import type { ScanJob } from '@metricgraph/contracts';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import type { FabricProviderSet } from '@metricgraph/fabric-connector';
import { ScanWorker } from './worker.js';
import { PostgresScanJobStore } from './job-store.js';

const workspaceId = '11111111-1111-4111-8111-111111111111';
const externalWorkspaceId = '22222222-2222-4222-8222-222222222222';

async function migration(): Promise<string> {
  const paths = [
    '../../../db/migrations/0001_initial.sql',
    '../../../db/migrations/0002_enterprise_evidence.sql',
    '../../../db/migrations/0003_enterprise_identity_capabilities.sql',
    '../../../db/migrations/0004_scoped_graph.sql',
  ];
  return (
    await Promise.all(
      paths.map((path) => readFile(fileURLToPath(new URL(path, import.meta.url)), 'utf8')),
    )
  ).join('\n');
}

function poolAdapter(database: PGlite): Pool {
  const query = database.query.bind(database) as Pool['query'];
  return {
    query,
    connect: async () => ({ query, release: () => undefined }),
  } as unknown as Pool;
}

describe('Postgres scan job persistence', () => {
  it('claims, resumes, and idempotently persists normalized scanner metadata', async () => {
    const database = new PGlite();
    try {
      await database.exec(await migration());
      const timestamp = '2026-08-04T05:00:00.000Z';
      await database.query(
        `INSERT INTO workspace_scopes
           (id, tenant_id, name, revision, status, external_dependency_policy,
            created_by, created_at, updated_at)
         VALUES ('scope-1', 'tenant-1', 'Test scope', 1, 'ACTIVE', 'EVIDENCE_ONLY',
                 'tester', $1, $1)`,
        [timestamp],
      );
      await database.query(
        `INSERT INTO workspace_scope_entries
           (id, scope_id, workspace_id, input_name, display_name_at_selection,
            current_display_name, state, selected_by, created_at, updated_at)
         VALUES ('entry-1', 'scope-1', $1::uuid, 'Finance', 'Finance', 'Finance',
                 'ACTIVE', 'tester', $2, $2)`,
        [workspaceId, timestamp],
      );
      await database.query(
        `INSERT INTO scan_jobs
           (id, scope_id, type, status, stage, progress, attempt, max_attempts,
            started_by, created_at, updated_at)
         VALUES ('scan-1', 'scope-1', 'INITIAL', 'QUEUED', 'RESOLVING_SCOPE', 0, 0, 5,
                 'tester', $1, $1)`,
        [timestamp],
      );

      const store = new PostgresScanJobStore(poolAdapter(database));
      expect(await store.listScopeWorkspaceIds('scope-1')).toEqual([workspaceId]);
      const claimed = await store.claim('worker-1', 90);
      expect(claimed).toMatchObject({ id: 'scan-1', status: 'RUNNING', leaseOwner: 'worker-1' });
      await store.renewLease('scan-1', 'worker-1', 90);

      const batch = await store.createBatch('scan-1', [workspaceId], 'worker-1');
      await store.updateBatch(
        batch.id,
        { providerScanId: 'provider-scan-1', status: 'RUNNING' },
        'worker-1',
      );
      expect(await store.listBatches('scan-1')).toEqual([
        expect.objectContaining({ providerScanId: 'provider-scan-1', status: 'RUNNING' }),
      ]);

      const result = {
        scanId: 'provider-scan-1',
        datasources: [{ id: 'sql', connector: 'Sql', server: 'server', database: 'ledger' }],
        coverage: 'PARTIAL' as const,
        errors: [],
        workspaces: [
          {
            id: workspaceId,
            name: 'Finance renamed',
            state: 'Active',
            datasets: [
              {
                id: 'dataset-1',
                name: 'Finance model',
                datasourceUsages: [{ datasourceInstanceId: 'sql' }],
                tables: [
                  {
                    name: 'Measures',
                    isHidden: true,
                    source: [{ expression: 'Sql.Database("server","ledger")' }],
                    measures: [
                      {
                        name: 'Net revenue',
                        expression: 'SUM ( Measures[NetAmount] )',
                        formatString: '$#,0',
                      },
                    ],
                    columns: [{ name: 'NetAmount', dataType: 'Double' }],
                  },
                ],
              },
            ],
            reports: [
              { id: 'report-1', name: 'Board report', semanticModelId: 'dataset-1' },
              {
                id: 'report-thin',
                name: 'Thin report',
                datasetId: 'external-model',
                datasetWorkspaceId: externalWorkspaceId,
              },
            ],
          },
          {
            id: externalWorkspaceId,
            name: 'Shared models',
            datasets: [{ id: 'external-model', name: 'Shared finance model', tables: [] }],
            reports: [],
          },
        ],
      };
      const reportEvidence = [
        {
          workspaceId,
          reportId: 'report-1',
          coverage: 'COMPLETE' as const,
          limitation: null,
          observations: [
            {
              path: 'definition/pages/Summary/visuals/card/visual.json.query.0',
              entity: 'Measures',
              field: 'Net revenue',
              fieldKind: 'MEASURE' as const,
              measure: 'Net revenue',
              role: 'Values',
              pageSourceId: 'Summary',
              visualSourceId: 'card',
            },
            {
              path: 'definition/pages/Summary/visuals/card/visual.json.query.1',
              entity: 'Measures',
              field: 'NetAmount',
              fieldKind: 'DIMENSION' as const,
              column: 'NetAmount',
              role: 'Category',
              pageSourceId: 'Summary',
              visualSourceId: 'card',
            },
          ],
        },
      ];
      await store.persistScanResult(claimed as ScanJob, result, reportEvidence);
      await store.persistScanResult(claimed as ScanJob, result, reportEvidence);

      const counts = await database.query<{
        workspaces: number;
        models: number;
        measures: number;
        dimensions: number;
        reports: number;
        linkedReports: number;
        usages: number;
        dimensionUsages: number;
        dependencies: number;
        classifications: number;
        graphNodes: number;
        graphEdges: number;
        boundaries: number;
        snapshots: number;
        coverage: number;
      }>(`SELECT
          (SELECT count(*)::int FROM fabric_workspaces) AS workspaces,
          (SELECT count(*)::int FROM semantic_models) AS models,
          (SELECT count(*)::int FROM observed_measures) AS measures,
          (SELECT count(*)::int FROM observed_dimensions) AS dimensions,
          (SELECT count(*)::int FROM reports) AS reports,
          (SELECT count(*)::int FROM reports WHERE semantic_model_id IS NOT NULL) AS "linkedReports",
          (SELECT count(*)::int FROM usage_observations) AS usages,
          (SELECT count(*)::int FROM dimension_usage_observations) AS "dimensionUsages",
          (SELECT count(*)::int FROM dependency_observations) AS dependencies,
          (SELECT count(*)::int FROM classification_results) AS classifications,
          (SELECT count(*)::int FROM graph_nodes) AS "graphNodes",
          (SELECT count(*)::int FROM graph_edges) AS "graphEdges",
          (SELECT count(*)::int FROM external_evidence_boundaries) AS boundaries,
          (SELECT count(*)::int FROM scan_snapshots) AS snapshots,
          (SELECT count(*)::int FROM coverage_observations) AS coverage`);
      expect(counts.rows[0]).toEqual({
        workspaces: 1,
        models: 1,
        measures: 1,
        dimensions: 1,
        reports: 2,
        linkedReports: 1,
        usages: 1,
        dimensionUsages: 1,
        dependencies: 1,
        classifications: 1,
        graphNodes: 10,
        graphEdges: 15,
        boundaries: 1,
        snapshots: 2,
        coverage: 1,
      });
      const hidden = await database.query(
        'SELECT hidden FROM observed_measures UNION ALL SELECT hidden FROM observed_dimensions',
      );
      expect(hidden.rows).toEqual([{ hidden: true }, { hidden: true }]);
      const snapshots = await database.query('SELECT normalized_payload FROM scan_snapshots');
      expect(JSON.stringify(snapshots.rows)).not.toContain('Shared finance model');
      await expect(
        store.persistScanResult(claimed as ScanJob, {
          ...result,
          workspaces: [result.workspaces[1]!],
        }),
      ).rejects.toThrow('active scope');
    } finally {
      await database.close();
    }
  });
});

async function scanFixture(size: number) {
  const database = new PGlite();
  await database.exec(await migration());
  await database.exec(`INSERT INTO workspace_scopes VALUES ('scope','tenant','Scope',1,'ACTIVE','STRICT','tester',now(),now());
    INSERT INTO workspace_scope_entries
    SELECT lpad(n::text,3,'0'),'scope',('11111111-1111-4111-8111-'||lpad(n::text,12,'0'))::uuid,'Input','Old','Old','ACTIVE','tester',now(),now()
    FROM generate_series(1,${size}) AS n;
    INSERT INTO scan_jobs(id,scope_id,type,status,stage,started_by,created_at,updated_at)
    VALUES ('old','scope','INITIAL','QUEUED','RESOLVING_SCOPE','tester',now(),now())`);
  const store = new PostgresScanJobStore(poolAdapter(database));
  const ids = await store.listScopeWorkspaceIds('scope');
  const job = (await store.claim('initial'))!;
  await store.persistScanResult(job, {
    scanId: 'previous',
    coverage: 'COMPLETE',
    errors: [],
    workspaces: ids.map((id) => ({ id, name: 'Old' })),
  });
  await database.exec(`UPDATE scan_jobs SET status='COMPLETED' WHERE id='old';
    INSERT INTO scan_jobs(id,scope_id,type,status,stage,started_by,created_at,updated_at)
    VALUES ('new','scope','INITIAL','QUEUED','RESOLVING_SCOPE','tester',now(),now())`);
  const snapshot = async () =>
    (
      await database.query(`SELECT scan_job_id, stale, cardinality(workspace_ids) as size,
    (SELECT count(*)::int FROM fabric_workspaces WHERE display_name='Old') AS old,
    (SELECT count(*)::int FROM usage_observations) AS observations,
    (SELECT status FROM scan_jobs WHERE id='new') as status
    FROM graph_scope_snapshots WHERE scope_id='scope'`)
    ).rows[0];
  return { database, store, ids, snapshot };
}

it('keeps the last graph across a failed second batch and resumes the thin report with its later model', async () => {
  const { database, store, ids, snapshot } = await scanFixture(101);
  try {
    const scans: string[][] = [];
    const scanner = {
      startScan: async ({ workspaceIds }: { workspaceIds: string[] }) => ({
        scanId: String(scans.push(workspaceIds)),
      }),
      getScanStatus: async (scanId: string) => ({
        status: scanId === '2' ? 'Failed' : 'Succeeded',
      }),
      getScanResult: async (scanId: string) => ({
        scanId,
        coverage: 'COMPLETE',
        errors: [],
        workspaces: scans[Number(scanId) - 1]!.map((id) => ({
          id,
          name: 'New',
          reports:
            id === ids[0]
              ? [{ id: 'thin', name: 'Thin', datasetId: 'shared', datasetWorkspaceId: ids[100] }]
              : [],
          datasets:
            id === ids[100]
              ? [
                  {
                    id: 'shared',
                    name: 'Shared',
                    tables: [
                      {
                        name: 'Finance',
                        measures: [{ name: 'Sales', expression: 'SUM(Finance[Amount])' }],
                      },
                    ],
                  },
                ]
              : [],
        })),
      }),
    };
    const getReportDefinition = vi.fn().mockResolvedValue({
      format: 'PBIR',
      coverage: 'COMPLETE',
      limitation: null,
      parts: [
        {
          path: 'definition/pages/Summary/visuals/card/visual.json',
          payloadType: 'InlineBase64',
          payload: Buffer.from(
            JSON.stringify({
              projections: [
                {
                  role: 'Values',
                  Measure: { Expression: { SourceRef: { Entity: 'Finance' } }, Property: 'Sales' },
                },
              ],
            }),
          ).toString('base64'),
        },
      ],
    });
    const providers = {
      mode: 'synthetic',
      metadataScanner: scanner,
      capabilities: { get: () => ({}), isAvailable: () => true },
      reportDefinitions: { getReportDefinition },
    } as unknown as FabricProviderSet;
    const worker = new ScanWorker(store, providers, 'worker');
    await worker.runOnce();
    expect(await snapshot()).toEqual({
      scan_job_id: 'old',
      stale: true,
      size: 101,
      old: 101,
      observations: 0,
      status: 'RETRY_SCHEDULED',
    });
    expect(scans.map((s) => s.length)).toEqual([100, 1]);
    // Simulate a delayed retry independently of the test runner's clock precision.
    await database.exec(
      "UPDATE scan_snapshots SET retrieved_at=retrieved_at-interval '1 hour' WHERE source_type='SCAN_BATCH_V1'",
    );
    const firstReceipt = (
      await database.query<{ retrieved_at: Date }>(
        "SELECT retrieved_at FROM scan_snapshots WHERE source_type='SCAN_BATCH_V1' AND scan_job_id='new'",
      )
    ).rows[0]!.retrieved_at.toISOString();
    await database.exec("UPDATE scan_jobs SET next_attempt_at=NULL WHERE id='new'");
    await worker.runOnce();
    expect(scans.map((s) => s.length)).toEqual([100, 1, 1]);
    expect(getReportDefinition).toHaveBeenCalledTimes(1);
    expect(await snapshot()).toEqual({
      scan_job_id: 'new',
      stale: false,
      size: 101,
      old: 0,
      observations: 1,
      status: 'COMPLETED_WITH_GAPS',
    });
    const retained = (
      await database.query<{
        report_at: string;
        usage_at: string;
        coverage_at: Date;
        published_at: Date;
      }>(
        `SELECT r.provenance->>'lastObservedAt' AS report_at, u.provenance->>'lastObservedAt' AS usage_at,
        c.observed_at AS coverage_at, r.updated_at AS published_at
       FROM reports r JOIN usage_observations u ON u.report_id=r.id
       JOIN coverage_observations c ON c.subject_id=r.workspace_id::text AND c.updated_at=r.updated_at
       WHERE r.source_id='thin' AND c.scan_job_id='new'`,
      )
    ).rows[0]!;
    expect(retained).toMatchObject({
      report_at: firstReceipt,
      usage_at: firstReceipt,
      coverage_at: new Date(firstReceipt),
    });
    expect(retained.published_at).not.toEqual(new Date(firstReceipt));
    expect(await worker.runOnce()).toBe(false);
  } finally {
    await database.close();
  }
}, 30000);

it('requires matching receipts, active membership and the current lease for publication', async () => {
  const { database, store, ids, snapshot } = await scanFixture(1);
  try {
    const job = (await store.claim('first'))!;
    const nextBatch = async (scanId: string) => {
      const batch = await store.createBatch(job.id, ids, 'first');
      await store.updateBatch(batch.id, { status: 'RUNNING', providerScanId: scanId }, 'first');
      return batch;
    };
    const batch = await nextBatch('incomplete');
    await expect(
      store.stageBatch(
        job,
        batch,
        { scanId: 'incomplete', coverage: 'PARTIAL', errors: [], workspaces: [] },
        [],
      ),
    ).rejects.toThrow('each assigned workspace');
    expect(
      (await database.query('SELECT error_code FROM scan_batches WHERE id=$1', [batch.id])).rows,
    ).toEqual([{ error_code: 'WORKSPACE_GAP' }]);
    // A legacy completion without the matching parser output is not resumable.
    await database.exec("UPDATE scan_batches SET status='COMPLETED'");
    expect(await store.listBatches(job.id)).toEqual([]);
    const valid = await nextBatch('current');
    const scan = {
      scanId: 'current',
      coverage: 'COMPLETE' as const,
      errors: [],
      workspaces: [
        { id: ids[0], name: 'New' },
        { id: externalWorkspaceId, name: 'Outside' },
      ],
    };
    await store.stageBatch(job, valid, scan, []);
    const complete: ScanJob = { ...job, status: 'COMPLETED', stage: 'COMPLETE', progress: 100 };
    const publish = () => store.publishBatches(complete, 'first', [valid.id]);
    const receipt = await database.query<{ content_hash: string; normalized_payload: string }>(
      "SELECT * FROM scan_snapshots WHERE source_type='SCAN_BATCH_V1'",
    );
    expect(receipt.rows).toHaveLength(1);
    expect(receipt.rows[0]!.normalized_payload).not.toContain('Outside');
    await database.exec(
      "UPDATE scan_snapshots SET content_hash='invalid' WHERE source_type='SCAN_BATCH_V1'",
    );
    expect(await store.listBatches(job.id)).toEqual([]);
    await expect(publish()).rejects.toThrow('Missing or inconsistent');
    await database.query(
      "UPDATE scan_snapshots SET content_hash=$1 WHERE source_type='SCAN_BATCH_V1'",
      [receipt.rows[0]!.content_hash],
    );
    await database.exec("UPDATE workspace_scope_entries SET state='REMOVED'");
    await expect(publish()).rejects.toThrow('membership changed');
    await database.exec("UPDATE workspace_scope_entries SET state='ACTIVE'");
    await database.exec(`CREATE FUNCTION fail_completion() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN IF NEW.status='COMPLETED' THEN RAISE EXCEPTION 'Completion interrupted'; END IF; RETURN NEW; END $$;
       CREATE TRIGGER interrupt BEFORE UPDATE ON scan_jobs FOR EACH ROW EXECUTE FUNCTION fail_completion()`);
    await expect(publish()).rejects.toThrow('Completion interrupted');
    expect(await snapshot()).toMatchObject({ scan_job_id: 'old', old: 1, status: 'RUNNING' });
    await database.exec(
      "DROP TRIGGER interrupt ON scan_jobs; UPDATE scan_jobs SET lease_expires_at=now()-interval '1 second' WHERE id='new'",
    );
    await expect(store.renewLease(job.id, 'first')).rejects.toThrow('no longer owned');
    expect((await store.claim('second'))?.id).toBe(job.id);
    await expect(publish()).rejects.toThrow('lease lost');
    await store.update({ ...job, status: 'FAILED' }, 'first');
    expect(await snapshot()).toMatchObject({ scan_job_id: 'old', old: 1, status: 'RUNNING' });
    await database.exec("UPDATE scan_jobs SET status='CANCELLED' WHERE id='new'");
    await expect(store.publishBatches(complete, 'second', [valid.id])).rejects.toThrow(
      'lease lost',
    );
    await store.update({ ...job, status: 'RETRY_SCHEDULED' }, 'second');
    expect(await snapshot()).toMatchObject({ scan_job_id: 'old', old: 1, status: 'CANCELLED' });
  } finally {
    await database.close();
  }
}, 30000);

it('refetches an older batch if another scope has published a newer version of a shared workspace', async () => {
  const { database, store, ids } = await scanFixture(1);
  try {
    const job = (await store.claim('retry'))!;
    const snapshot = (scanId: string, name: string) => ({
      scanId,
      coverage: 'COMPLETE' as const,
      errors: [],
      workspaces: [{ id: ids[0]!, name: 'Shared', datasets: [{ id: 'shared', name }] }],
    });
    const batch = await store.createBatch(job.id, ids, 'retry');
    await store.updateBatch(batch.id, { providerScanId: 'older', status: 'RUNNING' }, 'retry');
    await store.stageBatch(job, batch, snapshot('older', 'Original'), []);
    expect(await store.listBatches(job.id)).toHaveLength(1);

    await database.exec(`INSERT INTO workspace_scopes VALUES ('overlap','tenant','Overlapping',1,'ACTIVE','STRICT','tester',now(),now());
      INSERT INTO workspace_scope_entries VALUES ('overlap-id','overlap','${ids[0]}','Shared','Shared','Shared','ACTIVE','tester',now(),now());
      INSERT INTO scan_jobs(id,scope_id,type,status,stage,started_by,created_at,updated_at)
      VALUES ('concurrent','overlap','INITIAL','RUNNING','INVENTORYING_ITEMS','tester',now(),now())`);
    await store.persistScanResult(
      { ...job, id: 'concurrent', scopeId: 'overlap' },
      snapshot('newer', 'Revised'),
    );
    const registry = async () =>
      (await database.query('SELECT name, metadata_checksum FROM semantic_models')).rows;
    const revised = await registry();
    expect(revised).toMatchObject([{ name: 'Revised', metadata_checksum: expect.any(String) }]);
    await expect(
      store.publishBatches({ ...job, status: 'COMPLETED' }, 'retry', [batch.id]),
    ).rejects.toThrow('superseded');
    expect(await registry()).toEqual(revised);
    expect(await store.listBatches(job.id)).toEqual([]);

    // A receipt started 100 microseconds into the same publication millisecond
    // cannot be ordered safely against the registry's JS Date precision.
    await database.query(
      `UPDATE scan_batches SET created_at=(
      SELECT updated_at + interval '100 microseconds' FROM fabric_workspaces WHERE workspace_id=$1
    ) WHERE id=$2`,
      [ids[0], batch.id],
    );
    expect(await store.listBatches(job.id)).toEqual([]);
    await expect(
      store.publishBatches({ ...job, status: 'COMPLETED' }, 'retry', [batch.id]),
    ).rejects.toThrow('superseded');

    await database.exec(
      "UPDATE scan_jobs SET status='RETRY_SCHEDULED',next_attempt_at=NULL WHERE id='new'",
    );
    const startScan = vi.fn().mockResolvedValue({ scanId: 'fresh' });
    const providers = {
      mode: 'synthetic',
      metadataScanner: {
        startScan,
        getScanStatus: async () => ({ status: 'Succeeded' }),
        getScanResult: async () => snapshot('fresh', 'Revised'),
      },
    } as unknown as FabricProviderSet;
    await new ScanWorker(store, providers, 'retry').runOnce();
    expect(startScan).toHaveBeenCalledTimes(1);
    expect(await registry()).toEqual(revised);
    expect((await database.query("SELECT status FROM scan_jobs WHERE id='new'")).rows).toEqual([
      { status: 'COMPLETED_WITH_GAPS' },
    ]);
  } finally {
    await database.close();
  }
}, 30000);
