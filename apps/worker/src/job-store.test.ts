import { PGlite } from '@electric-sql/pglite';
import type { ScanJob } from '@metricgraph/contracts';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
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

      const batch = await store.createBatch('scan-1', [workspaceId]);
      await store.updateBatch(batch.id, { providerScanId: 'provider-scan-1', status: 'RUNNING' });
      expect(await store.listBatches('scan-1')).toEqual([
        expect.objectContaining({ providerScanId: 'provider-scan-1', status: 'RUNNING' }),
      ]);

      const result = {
        scanId: 'provider-scan-1',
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
                tables: [
                  {
                    name: 'Measures',
                    measures: [
                      {
                        name: 'Net revenue',
                        expression: 'SUM ( Sales[NetAmount] )',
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
        graphNodes: 6,
        graphEdges: 7,
        boundaries: 1,
        snapshots: 1,
        coverage: 1,
      });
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
