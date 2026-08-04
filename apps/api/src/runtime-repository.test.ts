import { PGlite } from '@electric-sql/pglite';
import type { ScanJob } from '@metricgraph/contracts';
import { readMigration } from '../../../tools/migrate.js';
import { PostgresScanJobStore } from '../../worker/src/job-store.js';
import type { Pool } from 'pg';
import { PostgresRuntimeRepository } from './runtime-repository.js';

const workspaceId = '11111111-1111-4111-8111-111111111111';
const observedAt = '2026-08-04T05:00:00.000Z';

function poolAdapter(database: PGlite): Pool {
  const query = database.query.bind(database) as Pool['query'];
  return {
    query,
    connect: async () => ({ query, release: () => undefined }),
  } as unknown as Pool;
}

describe('Postgres enterprise runtime', () => {
  it('serves paginated measures, typed triage, matrix, search, and projected graph data', async () => {
    const database = new PGlite();
    try {
      await database.exec(await readMigration('up'));
      await database.query(
        `INSERT INTO workspace_scopes
           (id, tenant_id, name, revision, status, external_dependency_policy,
            created_by, created_at, updated_at)
         VALUES ('scope-1', 'tenant-1', 'Enterprise', 1, 'ACTIVE', 'EVIDENCE_ONLY',
                 'tester', $1, $1)`,
        [observedAt],
      );
      await database.query(
        `INSERT INTO workspace_scope_entries
           (id, scope_id, workspace_id, input_name, display_name_at_selection,
            current_display_name, state, selected_by, created_at, updated_at)
         VALUES ('entry-1', 'scope-1', $1::uuid, 'Finance', 'Finance', 'Finance',
                 'ACTIVE', 'tester', $2, $2)`,
        [workspaceId, observedAt],
      );
      await database.query(
        `INSERT INTO scan_jobs
           (id, scope_id, type, status, stage, progress, attempt, max_attempts,
            started_by, created_at, updated_at)
         VALUES ('scan-1', 'scope-1', 'INITIAL', 'RUNNING', 'INVENTORYING_ITEMS', 20, 0, 5,
                 'tester', $1, $1)`,
        [observedAt],
      );
      const job: ScanJob = {
        id: 'scan-1',
        scopeId: 'scope-1',
        type: 'INITIAL',
        status: 'RUNNING',
        stage: 'INVENTORYING_ITEMS',
        progress: 20,
        attempt: 0,
        maxAttempts: 5,
        nextAttemptAt: null,
        leaseOwner: 'worker',
        leaseExpiresAt: null,
        watermark: null,
        startedBy: 'tester',
        startedAt: observedAt,
        completedAt: null,
        lastError: null,
        createdAt: observedAt,
        updatedAt: observedAt,
      };
      const pool = poolAdapter(database);
      const store = new PostgresScanJobStore(pool);
      await store.persistScanResult(
        job,
        {
          scanId: 'provider-scan-1',
          coverage: 'COMPLETE',
          errors: [],
          workspaces: [
            {
              id: workspaceId,
              name: 'Finance',
              datasets: [
                {
                  id: 'model-1',
                  name: 'Finance model',
                  tables: [
                    {
                      name: 'Finance',
                      columns: [{ name: 'Region', dataType: 'String' }],
                      measures: [
                        { name: 'Net revenue', expression: 'SUM(Finance[Amount])' },
                        { name: 'Coming soon', expression: '0' },
                      ],
                    },
                  ],
                },
                {
                  id: 'model-2',
                  name: 'Regional finance model',
                  tables: [
                    {
                      name: 'Finance',
                      measures: [
                        { name: 'Net revenue', expression: 'SUMX(Finance, Finance[Amount])' },
                      ],
                    },
                  ],
                },
              ],
              reports: [{ id: 'report-1', name: 'Board report', semanticModelId: 'model-1' }],
            },
          ],
        },
        [
          {
            workspaceId,
            reportId: 'report-1',
            coverage: 'COMPLETE',
            limitation: null,
            observations: [
              {
                path: 'definition/pages/Summary/visuals/card/visual.json.0',
                entity: 'Finance',
                field: 'Net revenue',
                fieldKind: 'MEASURE',
                measure: 'Net revenue',
                role: 'Values',
                pageSourceId: 'Summary',
                visualSourceId: 'card',
              },
              {
                path: 'definition/pages/Summary/visuals/card/visual.json.1',
                entity: 'Finance',
                field: 'Region',
                fieldKind: 'DIMENSION',
                column: 'Region',
                role: 'Category',
                pageSourceId: 'Summary',
                visualSourceId: 'card',
              },
            ],
          },
        ],
      );

      const runtime = new PostgresRuntimeRepository(pool);
      await expect(runtime.overview()).resolves.toMatchObject({
        estate: { measures: 3, dimensions: 1, reports: 1, orphanedReports: 0 },
        attention: { conflicts: 1, placeholders: 1 },
      });
      const firstPage = await runtime.listMeasures({ page: 1, pageSize: 2 });
      expect(firstPage).toMatchObject({ total: 3, page: 1, pageSize: 2, totalPages: 2 });
      expect(firstPage.items.every((item) => item.classification)).toBe(true);

      const conflicts = await runtime.listReviewCases({ triage: 'CONFLICTING' });
      expect(conflicts).toMatchObject({ total: 1 });
      const placeholders = await runtime.listReviewCases({ triage: 'PLACEHOLDER' });
      expect(placeholders.items[0]).toMatchObject({
        triageType: 'PLACEHOLDER',
        right: null,
        decision: 'PENDING',
      });
      expect(
        await runtime.decideReviewCase(
          placeholders.items[0]!.id,
          'EXACT_IMPLEMENTATION',
          'tester',
          'Known scaffold pending removal.',
        ),
      ).toBe(true);
      await expect(runtime.listReviewCases({ triage: 'PLACEHOLDER' })).resolves.toMatchObject({
        items: [expect.objectContaining({ decision: 'ACKNOWLEDGED' })],
      });

      await expect(runtime.matrix()).resolves.toMatchObject({
        coverageState: 'OBSERVED',
        cells: [expect.objectContaining({ dimensionName: 'Finance.Region' })],
      });
      await expect(runtime.search('Board')).resolves.toMatchObject({
        items: [expect.objectContaining({ kind: 'REPORT', label: 'Board report' })],
      });
      const observedMeasure = firstPage.items.find(({ name }) => name === 'Net revenue')!;
      const graph = await runtime.graph({
        focusNodeId: observedMeasure.id,
        lens: 'BUSINESS',
        depth: 3,
        direction: 'BOTH',
        limit: 120,
      });
      expect(graph?.nodes.map(({ kind }) => kind)).toEqual(
        expect.arrayContaining(['ObservedMeasure', 'SemanticModel', 'FabricWorkspace']),
      );
    } finally {
      await database.close();
    }
  }, 30_000);
});
