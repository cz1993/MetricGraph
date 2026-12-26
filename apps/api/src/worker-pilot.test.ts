import { PGlite } from '@electric-sql/pglite';
import { PostgresRegistryRepository } from '@metricgraph/domain';
import type { ScanJob } from '@metricgraph/contracts';
import type { Pool } from 'pg';
import { readMigration } from '../../../tools/migrate.js';
import { PostgresScanJobStore } from '../../worker/src/job-store.js';
import { createApp } from './app.js';
import { ApplicationState } from './state.js';
import { PostgresRuntimeRepository } from './runtime-repository.js';

it('limits review decisions and draft evidence to eligible classifications in the granted scope', async () => {
  const db = new PGlite();
  const query = db.query.bind(db) as Pool['query'];
  const pool = {
    query,
    connect: async () => ({ query, release: () => undefined }),
  } as unknown as Pool;
  const workspace = '11111111-1111-4111-8111-111111111111';
  const restricted = '22222222-2222-4222-8222-222222222222';
  await db.exec(await readMigration('up'));
  const runtime = new PostgresRuntimeRepository(pool);
  const store = new PostgresScanJobStore(pool);
  const app = await createApp(
    new ApplicationState(new PostgresRegistryRepository(pool), 'worker', runtime),
  );
  try {
    await db.exec(`INSERT INTO workspace_scopes VALUES
        ('shared','synthetic-tenant','Shared',1,'ACTIVE','STRICT','scanner',now(),now()),
        ('both','synthetic-tenant','Both',1,'ACTIVE','STRICT','scanner',now(),now());
      INSERT INTO workspace_scope_entries VALUES
        ('a','shared','${workspace}','Shared','Shared','Shared','ACTIVE','scanner',now(),now()),
        ('b','both','${workspace}','Shared','Shared','Shared','ACTIVE','scanner',now(),now()),
        ('c','both','${restricted}','Private','Private','Private','ACTIVE','scanner',now(),now());
      INSERT INTO metadata_scope_grants VALUES ('shared','synthetic-tenant','development-user');
      INSERT INTO scan_jobs(id,scope_id,type,status,stage,started_by,created_at,updated_at)
        VALUES ('scan','shared','INITIAL','QUEUED','RESOLVING_SCOPE','scanner',now(),now()),
               ('scan-b','both','INITIAL','RUNNING','INVENTORYING_ITEMS','scanner',now(),now());
      INSERT INTO kpi_concepts VALUES
        ('unbound','Invoiced','[]','Private question','Restricted domain','owner','steward','APPROVED','HIGH',now(),now())`);
    expect((await app.inject('/api/v1/scopes')).json()).toMatchObject({
      items: [{ id: 'shared' }],
    });
    const job = (await store.claim('worker')) as ScanJob;
    const source = {
      id: workspace,
      name: 'Shared',
      datasets: [
        {
          id: 'ledger',
          name: 'Ledger',
          tables: [
            { name: 'Fact', measures: [{ name: 'Invoiced', expression: 'SUM(Fact[Amount])' }] },
          ],
        },
      ],
      reports: [],
    };
    const scan = {
      scanId: 'offline',
      coverage: 'COMPLETE' as const,
      errors: [],
      workspaces: [source],
    };
    const actor = { id: 'development-user', tenantId: 'synthetic-tenant' };
    await store.persistScanResult(job, scan, []);
    expect((await runtime.listMeasures({ actor })).items[0]!.classification?.classification).toBe(
      'UNRESOLVED_MEASURE',
    );
    await store.persistScanResult(
      { ...job, id: 'scan-b', scopeId: 'both' },
      {
        ...scan,
        workspaces: [
          source,
          {
            id: restricted,
            name: 'Private',
            datasets: [],
            reports: [
              { id: 'report', name: 'Private', datasetId: 'ledger', datasetWorkspaceId: workspace },
            ],
          },
        ],
      },
      [
        {
          workspaceId: restricted,
          reportId: 'report',
          coverage: 'COMPLETE',
          limitation: null,
          observations: [
            {
              path: 'test',
              role: 'Values',
              fieldKind: 'MEASURE',
              entity: 'Fact',
              field: 'Invoiced',
              measure: 'Invoiced',
              pageSourceId: 'Page',
              visualSourceId: 'Card',
            },
          ],
        },
      ],
    );
    const item = (await runtime.listMeasures({ actor })).items[0]!;
    // The shared workspace changed. Only a new scan in this scope can classify it again.
    expect(item.classification).toBeNull();
    expect((await runtime.listReviewCases({ actor })).items).toEqual([]);
    const candidate = 'candidate:' + item.id;
    const reason = 'Check the source with its steward.';
    const post = (id: string, action: 'decision' | 'promote-draft', scopeId?: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/review-cases/' + encodeURIComponent(id) + '/' + action,
        query: scopeId ? { scopeId } : {},
        payload:
          action === 'decision'
            ? { subjectType: 'REVIEW_CASE', subjectId: id, decision: 'APPROVED', reason }
            : { rationale: reason },
      });
    expect((await post(candidate, 'promote-draft')).statusCode).toBe(404);
    expect((await post(candidate, 'decision')).statusCode).toBe(404);
    expect((await post('placeholder:' + item.id, 'decision')).statusCode).toBe(404);
    expect((await post(candidate, 'promote-draft', 'both')).statusCode).toBe(404);
    await db.exec(
      "INSERT INTO metadata_scope_grants VALUES ('both','synthetic-tenant','development-user')",
    );
    expect((await post(candidate, 'promote-draft', 'shared')).statusCode).toBe(404);
    expect((await post(candidate, 'decision', 'shared')).statusCode).toBe(404);
    expect(
      (
        await db.query(`SELECT id FROM candidate_review_decisions UNION ALL
      SELECT id FROM placeholder_triage_decisions UNION ALL
      SELECT id FROM kpi_concepts WHERE lifecycle='DRAFT' UNION ALL
      SELECT id FROM audit_events WHERE action='CANDIDATE_PROMOTED_TO_DRAFT'`)
      ).rows,
    ).toEqual([]);
    expect((await post(candidate, 'decision', 'both')).statusCode).toBe(200);
    const draft = await post(candidate, 'promote-draft', 'both');
    expect(draft.statusCode).toBe(201);
    expect(draft.json()).toMatchObject({
      draft: { concept: { domain: 'Unassigned', criticality: 'MEDIUM', lifecycle: 'DRAFT' } },
    });
  } finally {
    await app.close();
    await db.close();
  }
}, 30000);

it('serves only granted registry evidence and rechecks a changed scan on worker export', async () => {
  const db = new PGlite();
  const query = db.query.bind(db) as Pool['query'];
  const pool = {
    query,
    connect: async () => ({ query, release: () => undefined }),
  } as unknown as Pool;
  const workspace = '11111111-1111-4111-8111-111111111111';
  const actor = { id: 'development-user', tenantId: 'synthetic-tenant' };
  await db.exec(await readMigration('up'));
  const runtime = new PostgresRuntimeRepository(pool);
  const store = new PostgresScanJobStore(pool);
  const app = await createApp(
    new ApplicationState(new PostgresRegistryRepository(pool), 'worker', runtime),
  );
  try {
    await db.exec(`INSERT INTO workspace_scopes VALUES ('scope','synthetic-tenant','Finance',1,'ACTIVE','STRICT','scanner',now(),now());
      INSERT INTO workspace_scope_entries VALUES ('entry','scope','${workspace}','Finance','Finance','Finance','ACTIVE','scanner',now(),now());
      INSERT INTO scan_jobs(id,scope_id,type,status,stage,started_by,created_at,updated_at)
        VALUES ('scan','scope','INITIAL','QUEUED','RESOLVING_SCOPE','scanner',now(),now())`);
    const job = (await store.claim('worker')) as ScanJob;
    const scan = {
      scanId: 'offline',
      coverage: 'COMPLETE' as const,
      errors: [],
      workspaces: [
        {
          id: workspace,
          name: 'Finance',
          datasets: [
            {
              id: 'dataset',
              name: 'Ledger',
              tables: [
                {
                  name: 'Fact',
                  measures: [
                    {
                      name: 'Invoice Sales',
                      expression: 'SUM(Fact[Amount])',
                      formatString: '$#,0',
                    },
                  ],
                  columns: [{ name: 'Region', dataType: 'string' }],
                },
              ],
            },
          ],
          reports: [{ id: 'report', name: 'Board', semanticModelId: 'dataset' }],
        },
      ],
    };
    const report = [
      {
        workspaceId: workspace,
        reportId: 'report',
        coverage: 'COMPLETE' as const,
        limitation: null,
        observations: [
          {
            path: 'test',
            role: 'Values',
            fieldKind: 'MEASURE' as const,
            entity: 'Fact',
            field: 'Invoice Sales',
            measure: 'Invoice Sales',
            pageSourceId: 'Page',
            visualSourceId: 'Card',
          },
        ],
      },
    ];
    await store.persistScanResult(job, scan, report);
    expect((await runtime.listMeasures({ actor })).items).toEqual([]);
    await db.exec(
      "INSERT INTO metadata_scope_grants VALUES('scope','synthetic-tenant','development-user')",
    );
    const item = (await runtime.listMeasures({ actor })).items[0]!;
    const data = (await runtime.modelEvidence(actor, item.semanticModelId))!;
    const dimension = data.dimensions[0]!;
    const model = data.model;
    await db.exec(`INSERT INTO kpi_concepts VALUES ('sales','Invoice Sales','["Invoiced"]','How much was invoiced?','Finance','owner','steward','APPROVED','HIGH',now(),now());
      INSERT INTO kpi_contract_versions(id,kpi_concept_id,version,definition,grain,time_basis,unit,format,approver_id,lifecycle,immutable,valid_from,system_from,created_at,updated_at)
        VALUES ('version','sales',1,'Invoice sales','Invoice','Invoice date','USD','$#,0','steward','APPROVED',true,'2026-01-01',now(),now(),now());
      INSERT INTO implementation_bindings VALUES ('binding','version',null,null,'${item.id}','EXACT','PASSED',now(),now());
      INSERT INTO approval_decisions VALUES ('decision','IMPLEMENTATION_BINDING','binding','APPROVED','steward','Synthetic test decision',now(),'[]',now(),now()),
      ('path-decision','REGION_PATH','customer-path','APPROVED','steward','Synthetic path decision',now(),'[]',now(),now());`);
    const common = {
      semanticModelId: model.id,
      sourceId: model.sourceId,
      sourceChecksum: model.metadataChecksum,
      measureId: item.id,
      validFrom: '2026-01-01',
      validTo: null,
    };
    await db.query("INSERT INTO kpi_binding_reviews VALUES ('binding','decision',$1::jsonb)", [
      JSON.stringify({
        ...common,
        contractVersionId: 'version',
        variantId: null,
        projectionId: null,
        expressionHash: item.expressionHash,
        conformance: 'EXACT',
        grain: 'Invoice',
        timeBasis: 'Invoice date',
        unit: 'USD',
        format: '$#,0',
      }),
    ]);
    await db.query(
      "INSERT INTO region_path_reviews VALUES ('customer-path','binding',$1,'path-decision',$2::jsonb)",
      [
        dimension.id,
        JSON.stringify({
          ...common,
          dimensionSourceId: dimension.sourceId,
          role: 'CUSTOMER_REGION',
          active: true,
          cardinality: 'ONE_TO_MANY',
          direction: 'DIMENSION_TO_FACT',
        }),
      ],
    );
    await store.persistScanResult(job, scan, report);
    const payload = {
      description: 'Show Invoiced by customer region.',
      effectiveDate: '2026-08-04',
      confirmedModel: true,
      semanticModelId: model.id,
    };
    const request = (path: string, body: object) =>
      app.inject({ method: 'POST', url: '/api/v1/agent/' + path, payload: body });
    const preview = await request('report/preview', payload);
    expect(preview.statusCode).toBe(200);
    const plan = preview.json<{ previewRevision: string }>();
    expect(plan).toMatchObject({
      decision: {
        state: 'RECOMMEND',
        measureId: item.id,
        dimensionId: dimension.id,
        usage: [{ kind: 'DIRECT' }],
      },
    });
    const catalog = await app.inject({ url: '/api/v1/kpis/sales?effectiveDate=2026-08-04' });
    expect(catalog.json()).toMatchObject({
      activeResolution: { state: 'RECOMMEND', contractVersionId: 'version' },
    });
    expect(
      (
        await runtime.graph({
          actor,
          focusNodeId: 'sales',
          lens: 'BUSINESS',
          direction: 'BOTH',
          depth: 2,
          limit: 20,
        })
      )?.edges.map((e) => e.type),
    ).toContain('IMPLEMENTS');
    const exportInput = { ...payload, previewRevision: plan.previewRevision };
    expect((await request('report/pbir', exportInput)).statusCode).toBe(200);
    const daxInput = {
      ...payload,
      sourceMeasureId: item.id,
      inputMode: 'DAX',
      input: '[Invoice Sales] * 1.1',
    };
    const dax = await request('dax/preview', daxInput);
    expect(dax.json()).toMatchObject({
      execution: { state: 'NOT_EXECUTED' },
      decision: { state: 'RECOMMEND' },
    });
    await store.persistScanResult(job, scan, [
      {
        ...report[0]!,
        coverage: 'UNAVAILABLE',
        limitation: 'No visual definition.',
        observations: [],
      },
    ]);
    for (const response of [
      await request('report/preview', payload),
      await request('dax/preview', daxInput),
    ]) {
      expect(response.json()).toMatchObject({
        decision: {
          state: 'RECOMMEND',
          coverage: 'PARTIAL',
          usage: [],
          gaps: expect.arrayContaining([expect.stringContaining('visual')]),
        },
      });
    }
    expect((await request('report/pbir', exportInput)).statusCode).toBe(409);
    await store.persistScanResult(job, scan, report);
    // Only the other scope can see the restricted thin report on this shared model.
    const restricted = '22222222-2222-4222-8222-222222222222';
    await db.exec(`INSERT INTO workspace_scopes VALUES ('other','synthetic-tenant','Other',1,'ACTIVE','STRICT','scanner',now(),now());
      INSERT INTO workspace_scope_entries VALUES ('shared','other','${workspace}','Finance','Finance','Finance','ACTIVE','scanner',now(),now()),
        ('restricted','other','${restricted}','Restricted','Restricted','Restricted','ACTIVE','scanner',now(),now());
      INSERT INTO scan_jobs(id,scope_id,type,status,stage,started_by,created_at,updated_at)
        VALUES ('scan-other','other','INITIAL','RUNNING','INVENTORYING_ITEMS','scanner',now(),now())`);
    const extra = {
      id: restricted,
      name: 'Restricted',
      datasets: [],
      reports: [
        {
          id: 'secret-report',
          name: 'Hidden report',
          datasetId: 'dataset',
          datasetWorkspaceId: workspace,
        },
      ],
    };
    await store.persistScanResult(
      { ...job, id: 'scan-other', scopeId: 'other' },
      { ...scan, workspaces: [...scan.workspaces, extra] },
      [...report, { ...report[0]!, workspaceId: restricted, reportId: 'secret-report' }],
    );
    const privateId = (
      await db.query<{ id: string }>("SELECT id FROM reports WHERE source_id='secret-report'")
    ).rows[0]!.id;
    const allowed = await app.inject({ url: '/api/v1/measures' });
    expect(allowed.json()).toMatchObject({ total: 1, items: [{ usageCount: 1, reportCount: 1 }] });
    expect(allowed.payload).not.toContain(privateId);
    expect((await app.inject({ url: '/api/v1/search?q=Hidden' })).json()).toEqual({ items: [] });
    expect((await app.inject({ url: '/api/v1/overview' })).json()).toMatchObject({
      estate: { reports: 1, workspaces: 1 },
    });
    expect((await app.inject({ url: '/api/v1/review-cases' })).payload).not.toContain(
      'Hidden report',
    );
    expect((await runtime.modelEvidence(actor, model.id))?.usage).toHaveLength(1);
    expect(await runtime.modelEvidence({ ...actor, tenantId: 'another' }, model.id)).toBeNull();
    expect((await app.inject({ url: '/api/v1/graph/' + privateId })).statusCode).toBe(404);
    const earlier = await store.createBatch(job.id, [workspace], 'worker');
    await store.updateBatch(
      earlier.id,
      { providerScanId: scan.scanId, status: 'RUNNING' },
      'worker',
    );
    await store.stageBatch(job, earlier, scan, report);
    scan.workspaces[0]!.datasets[0]!.tables[0]!.measures[0]!.expression = 'SUM(Fact[Revised])';
    await store.persistScanResult(
      { ...job, id: 'scan-other', scopeId: 'other' },
      { ...scan, workspaces: [...scan.workspaces, extra] },
      [...report, { ...report[0]!, workspaceId: restricted, reportId: 'secret-report' }],
    );
    await expect(
      store.publishBatches({ ...job, status: 'COMPLETED' }, 'worker', [earlier.id]),
    ).rejects.toThrow('superseded');
    expect((await request('report/pbir', exportInput)).statusCode).toBe(409);
    expect((await request('report/preview', payload)).json()).toMatchObject({
      decision: { state: 'WITHHOLD', reason: 'STALE_REVIEW' },
    });
    await store.persistScanResult(job, scan, report);
    expect((await request('report/preview', payload)).json()).toMatchObject({
      decision: { state: 'WITHHOLD', reason: 'STALE_REVIEW' },
    });
    await db.exec('DELETE FROM metadata_scope_grants');
    expect((await app.inject('/api/v1/scopes')).json()).toEqual({ items: [] });
    expect((await request('report/preview', payload)).statusCode).toBe(404);
    expect((await request('report/pbir', exportInput)).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/v1/kpis' })).json()).toEqual({ items: [] });
    expect((await app.inject({ url: '/api/v1/overview' })).json()).toMatchObject({
      estate: { reports: 0, measures: 0, kpis: 0 },
    });
    expect((await app.inject({ url: '/api/v1/measures' })).json()).toMatchObject({
      items: [],
      total: 0,
    });
    expect((await app.inject({ url: '/api/v1/kpis/sales' })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/v1/graph/sales' })).statusCode).toBe(404);
  } finally {
    await app.close();
    await db.close();
  }
}, 30000);
