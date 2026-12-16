import { PGlite } from '@electric-sql/pglite';
import type { ReportEvidence } from '../../worker/src/job-store.js';
import type { MetadataScanResult } from '@metricgraph/fabric-connector';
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
      const scan: MetadataScanResult = {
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
      };
      const evidence: ReportEvidence[] = [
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
      ];
      await store.persistScanResult(job, scan, evidence);

      const actor = { id: 'tester', tenantId: 'tenant-1' };
      await database.exec(
        "INSERT INTO metadata_scope_grants VALUES ('scope-1','tenant-1','tester')",
      );
      const runtime = new PostgresRuntimeRepository(pool);
      await expect(runtime.overview(actor)).resolves.toMatchObject({
        estate: { measures: 3, dimensions: 1, reports: 1, orphanedReports: 0 },
        attention: { pendingReviews: 3, conflicts: 1, placeholders: 1 },
        coverage: { limitations: [], limitationSummary: [] },
      });
      await expect(runtime.governance(actor)).resolves.toMatchObject({
        overallScore: expect.any(Number),
        maturity: expect.objectContaining({ level: expect.any(Number), label: expect.any(String) }),
        priorityActions: expect.any(Array),
      });
      const firstPage = await runtime.listMeasures({ actor, page: 1, pageSize: 2 });
      expect(firstPage).toMatchObject({ total: 3, page: 1, pageSize: 2, totalPages: 2 });
      expect(firstPage.items.every((item) => item.classification)).toBe(true);

      const conflicts = await runtime.listReviewCases({ actor, triage: 'CONFLICTING' });
      expect(conflicts).toMatchObject({ total: 1 });
      const candidates = await runtime.listReviewCases({ actor, triage: 'CANDIDATE' });
      expect(candidates.items[0]).toMatchObject({
        triageType: 'CANDIDATE',
        right: null,
        decision: 'PENDING',
        reviewPacket: expect.objectContaining({
          proposedBusinessDescription: expect.stringContaining('Proposed KPI candidate definition'),
          endorsementSteps: expect.arrayContaining([
            expect.stringContaining('Do not inherit Fabric/Power BI endorsement'),
          ]),
          impactSimulation: expect.objectContaining({
            reportCount: 1,
            visualCount: 1,
            viewerCount: expect.any(Number),
            viewCount: expect.any(Number),
          }),
          impactWorkspaces: [
            expect.objectContaining({
              workspaceName: 'Finance',
              reportCount: 1,
              reports: ['Board report'],
            }),
          ],
          notificationDraft: expect.stringContaining('Potential downstream impact'),
        }),
      });
      await store.persistScanResult(job, scan, [
        { ...evidence[0]!, observations: evidence[0]!.observations.slice(0, 1) },
      ]);
      expect((await runtime.matrix(actor)).cells).toEqual([]);
      const withoutReport = structuredClone(scan);
      (withoutReport.workspaces[0] as { reports: unknown[] }).reports = [
        { id: 'replacement', name: 'Replacement', semanticModelId: 'model-1' },
      ];
      await store.persistScanResult(job, withoutReport, [
        { ...evidence[0]!, reportId: 'replacement', observations: [] },
      ]);
      const refreshed = await runtime.listMeasures({ actor, page: 1, pageSize: 10 });
      expect(refreshed.items.every((m) => m.usageCount === 0)).toBe(true);
      expect((await runtime.listReviewCases({ actor, triage: 'CANDIDATE' })).total).toBe(0);
      const removed = refreshed.items.find((m) => 'candidate:' + m.id === candidates.items[0]!.id)!;
      expect(removed.classification?.classification).toBe('UNRESOLVED_MEASURE');
      expect(
        await runtime.promoteCandidateToDraft(candidates.items[0]!.id, actor, 'Removed report'),
      ).toBeNull();
      await store.persistScanResult(job, scan, evidence);
      expect(
        await runtime.decideReviewCase(
          candidates.items[0]!.id,
          'ENDORSEMENT_REVIEW_STARTED',
          actor,
          'Open KPI candidate review without granting endorsement.',
        ),
      ).toBe(true);
      await expect(runtime.listReviewCases({ actor, triage: 'CANDIDATE' })).resolves.toMatchObject({
        items: [
          expect.objectContaining({
            decision: 'ENDORSEMENT_REVIEW_STARTED',
            decidedBy: 'tester',
          }),
        ],
      });
      await expect(
        runtime.promoteCandidateToDraft(
          candidates.items[0]!.id,
          actor,
          'Create a governed draft for steward and business-owner review.',
        ),
      ).resolves.toMatchObject({
        inheritedEndorsement: false,
        sourceReviewCaseId: candidates.items[0]!.id,
        concept: expect.objectContaining({
          lifecycle: 'DRAFT',
          stewardId: 'tester',
        }),
        contractVersion: expect.objectContaining({
          lifecycle: 'DRAFT',
          immutable: false,
        }),
      });
      await expect(runtime.listReviewCases({ actor, triage: 'CANDIDATE' })).resolves.toMatchObject({
        items: [
          expect.objectContaining({
            decision: 'PROMOTED_TO_DRAFT',
            decidedBy: 'tester',
          }),
        ],
      });
      const placeholders = await runtime.listReviewCases({ actor, triage: 'PLACEHOLDER' });
      expect(placeholders.items[0]).toMatchObject({
        triageType: 'PLACEHOLDER',
        right: null,
        decision: 'PENDING',
      });
      const ungranted = { ...actor, id: 'ungranted' };
      for (const review of [placeholders.items[0]!, conflicts.items[0]!]) {
        await expect(runtime.decideReviewCase(review.id, 'UNRELATED', ungranted)).resolves.toBe(
          false,
        );
      }
      expect(
        await runtime.decideReviewCase(
          placeholders.items[0]!.id,
          'EXACT_IMPLEMENTATION',
          actor,
          'Known scaffold pending removal.',
        ),
      ).toBe(true);
      await expect(
        runtime.listReviewCases({ actor, triage: 'PLACEHOLDER' }),
      ).resolves.toMatchObject({
        items: [expect.objectContaining({ decision: 'ACKNOWLEDGED' })],
      });

      await expect(runtime.matrix(actor)).resolves.toMatchObject({
        coverageState: 'OBSERVED',
        cells: [expect.objectContaining({ dimensionName: 'Finance.Region' })],
      });
      await expect(runtime.search(actor, 'Board')).resolves.toMatchObject({
        items: [expect.objectContaining({ kind: 'REPORT', label: 'Board report' })],
      });
      const observedMeasure = firstPage.items.find(({ name }) => name === 'Net revenue')!;
      const graph = await runtime.graph({
        actor,
        focusNodeId: observedMeasure.id,
        lens: 'BUSINESS',
        depth: 3,
        direction: 'BOTH',
        limit: 120,
      });
      expect(graph?.nodes.map(({ kind }) => kind)).toEqual(
        expect.arrayContaining(['ObservedMeasure', 'SemanticModel', 'FabricWorkspace']),
      );
      const read = {
        actor,
        focusNodeId: observedMeasure.id,
        lens: 'USAGE_IMPACT',
        depth: 2,
        direction: 'BOTH' as const,
        limit: 100,
      };
      expect(
        (await runtime.graph({ ...read, effectiveDate: '2025-01-01' }))?.coverage.limitations.join(
          ' ',
        ),
      ).toContain('Historical');
      expect((await runtime.graph({ ...read, limit: 1 }))?.coverage.capped).toBe(true);
      expect(await runtime.graph({ ...read, actor: { ...actor, id: 'ungranted' } })).toBeNull();
      expect(await runtime.graph({ ...read, actor: { ...actor, tenantId: 'other' } })).toBeNull();
      expect((await runtime.listMeasures({ actor: { ...actor, id: 'ungranted' } })).total).toBe(0);
      const modelEvidence = await runtime.modelEvidence(actor, observedMeasure.semanticModelId);
      expect(modelEvidence?.usage).toHaveLength(1);
      expect(
        await runtime.modelEvidence({ ...actor, id: 'ungranted' }, observedMeasure.semanticModelId),
      ).toBeNull();
      await database.exec(`INSERT INTO workspace_scopes SELECT 'scope-b',tenant_id,'other',revision,status,external_dependency_policy,created_by,created_at,updated_at FROM workspace_scopes;
        INSERT INTO workspace_scope_entries SELECT 'entry-b','scope-b',workspace_id,input_name,display_name_at_selection,current_display_name,state,selected_by,created_at,updated_at FROM workspace_scope_entries;
        INSERT INTO metadata_scope_grants VALUES ('scope-b','tenant-1','reader-b');
        INSERT INTO scan_jobs (id,scope_id,type,status,stage,progress,attempt,max_attempts,started_by,created_at,updated_at)
          VALUES ('scan-b','scope-b','INITIAL','RUNNING','INVENTORYING_ITEMS',20,0,5,'tester',now(),now())`);
      await store.persistScanResult({ ...job, id: 'scan-b', scopeId: 'scope-b' }, withoutReport, [
        { ...evidence[0]!, reportId: 'replacement', observations: [] },
      ]);
      const obsolete = (await runtime.listMeasures({ actor, pageSize: 10 })).items.find(
        (m) => 'candidate:' + m.id === candidates.items[0]!.id,
      )!;
      expect(obsolete.usageCount).toBe(0);
      expect(obsolete.classification).toBeNull();
      expect((await runtime.listReviewCases({ actor, triage: 'CANDIDATE' })).items).toEqual([]);
      expect(
        await runtime.decideReviewCase(
          candidates.items[0]!.id,
          'ENDORSEMENT_REVIEW_STARTED',
          actor,
        ),
      ).toBe(false);
      expect(
        await runtime.promoteCandidateToDraft(
          candidates.items[0]!.id,
          actor,
          'Superseded evidence',
        ),
      ).toBeNull();
      expect((await runtime.graph(read))?.coverage.limitations.join(' ')).toContain('Stale');
      await store.persistScanResult({ ...job, id: 'scan-b', scopeId: 'scope-b' }, scan, evidence);
      const snapshot = (scope: string) =>
        database
          .query('SELECT id,projection_checkpoint FROM graph_nodes WHERE scope_id=$1 ORDER BY id', [
            scope,
          ])
          .then((result) => result.rows);
      const other = await snapshot('scope-b');
      expect(other.length).toBeGreaterThan(0);
      expect(await runtime.graph({ ...read, scopeId: 'scope-b' })).toBeNull();
      expect(
        await runtime.decideReviewCase(
          conflicts.items[0]!.id,
          'CONFLICT',
          actor,
          'Reviewed formula conflict.',
        ),
      ).toBe(true);
      await store.persistScanResult(job, scan, evidence);
      await store.persistScanResult(job, scan, evidence);
      const reviewed = await runtime.graph({ ...read, lens: 'RECONCILIATION' });
      expect(reviewed?.edges.find((e) => e.type === 'CONFLICTS_WITH')).toMatchObject({
        properties: { decision: 'CONFLICT', decidedBy: 'tester' },
        provenance: { evidenceState: 'APPROVED' },
      });
      expect(await snapshot('scope-b')).toEqual(other);
      const beforeFailure = await snapshot(job.scopeId);
      await database.exec(`CREATE FUNCTION fail_refresh() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Injected refresh failure';END $$;
        CREATE TRIGGER fail_refresh BEFORE INSERT ON graph_nodes FOR EACH ROW EXECUTE FUNCTION fail_refresh()`);
      await expect(store.persistScanResult(job, scan, evidence)).rejects.toThrow(
        'Injected refresh failure',
      );
      expect(await snapshot(job.scopeId)).toEqual(beforeFailure);
      expect((await runtime.graph(read))?.coverage.limitations.join(' ')).toContain('Stale');
      await database.exec('DROP TRIGGER fail_refresh ON graph_nodes');
      const changed = JSON.parse(
        JSON.stringify(scan).replace('SUM(Finance[Amount])', 'SUM(Finance[Revised])'),
      ) as MetadataScanResult;
      await store.persistScanResult(job, changed, evidence);
      expect(
        (await runtime.graph({ ...read, lens: 'RECONCILIATION' }))?.edges.find(
          (e) => e.type === 'CONFLICTS_WITH',
        )?.properties.decision,
      ).toBe('PENDING');
      expect(
        (await database.query("SELECT * FROM audit_events WHERE action='REVALIDATION_REQUIRED'"))
          .rows,
      ).toHaveLength(1);
      await database.exec(
        "UPDATE workspace_scope_entries SET state='REMOVED' WHERE scope_id='scope-1'",
      );
      expect(await runtime.graph(read)).toBeNull();
      expect(await runtime.modelEvidence(actor, observedMeasure.semanticModelId)).toBeNull();
      expect(await snapshot('scope-b')).toEqual(other);
    } finally {
      await database.close();
    }
  }, 30_000);
});
