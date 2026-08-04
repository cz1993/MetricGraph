import type { FastifyInstance } from 'fastify';
import { createApp } from './app.js';

let app: FastifyInstance;

beforeAll(async () => {
  process.env.LOG_LEVEL = 'fatal';
  process.env.METRICGRAPH_AUTH_MODE = 'development';
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

function json(response: { payload: string }): Record<string, unknown> {
  return JSON.parse(response.payload) as Record<string, unknown>;
}

describe('MetricGraph API', () => {
  it('serves health, session, overview, catalog, and KPI records', async () => {
    expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
    const session = json(await app.inject({ method: 'GET', url: '/api/v1/session' }));
    expect(session.actor).toEqual(expect.objectContaining({ mode: 'development' }));
    const overview = json(await app.inject({ method: 'GET', url: '/api/v1/overview' }));
    expect(overview.estate).toEqual(expect.objectContaining({ measures: 22, reports: 9 }));
    const catalog = json(await app.inject({ method: 'GET', url: '/api/v1/kpis' }));
    expect(catalog.items).toHaveLength(3);
    const record = json(await app.inject({ method: 'GET', url: '/api/v1/kpis/kpi-net-revenue' }));
    expect(record.concept).toEqual(expect.objectContaining({ name: 'Net Revenue' }));
    expect((await app.inject({ method: 'GET', url: '/api/v1/kpis/missing' })).statusCode).toBe(404);
  });

  it('exposes classified measures, reconciliation work, sandbox, and governance scores', async () => {
    const measures = json(await app.inject({ method: 'GET', url: '/api/v1/measures' }));
    expect(measures.items).toHaveLength(22);
    const reviews = json(await app.inject({ method: 'GET', url: '/api/v1/review-cases' }));
    expect((reviews.items as unknown[]).length).toBeGreaterThan(3);
    const sandbox = json(await app.inject({ method: 'GET', url: '/api/v1/sandbox' }));
    expect(sandbox.items).toHaveLength(2);
    const governance = json(await app.inject({ method: 'GET', url: '/api/v1/governance-health' }));
    expect(governance.scores).toHaveLength(5);
  });

  it('enforces roles and validates governed review decisions', async () => {
    const reviews = json(await app.inject({ method: 'GET', url: '/api/v1/review-cases' }));
    const first = (reviews.items as Array<{ id: string }>)[0];
    expect(first).toBeDefined();
    const forbidden = await app.inject({
      method: 'POST',
      url: `/api/v1/review-cases/${first!.id}/decision`,
      headers: { 'x-metricgraph-role': 'Viewer' },
      payload: {
        subjectType: 'RECONCILIATION_CASE',
        subjectId: first!.id,
        decision: 'APPROVED',
        reason: 'Evidence supports this exact implementation mapping.',
        evidenceLinks: [],
      },
    });
    expect(forbidden.statusCode).toBe(403);
    const invalid = await app.inject({
      method: 'POST',
      url: `/api/v1/review-cases/${first!.id}/decision`,
      payload: { decision: 'APPROVED' },
    });
    expect(invalid.statusCode).toBe(400);
    const accepted = await app.inject({
      method: 'POST',
      url: `/api/v1/review-cases/${first!.id}/decision`,
      payload: {
        subjectType: 'RECONCILIATION_CASE',
        subjectId: first!.id,
        decision: 'APPROVED',
        reason: 'Evidence supports this exact implementation mapping.',
        evidenceLinks: [],
      },
    });
    expect(accepted.statusCode).toBe(200);
    expect(json(accepted).item).toEqual(
      expect.objectContaining({ decision: 'EXACT_IMPLEMENTATION' }),
    );
  });

  it('keeps approval and sandbox promotion governed', async () => {
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/approvals',
          headers: { 'x-metricgraph-role': 'Viewer' },
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
    const approval = await app.inject({
      method: 'POST',
      url: '/api/v1/approvals',
      payload: {
        subjectType: 'KPI_CONTRACT_VERSION',
        subjectId: 'contract-net-revenue-v1',
        decision: 'APPROVED',
        reason: 'The definition and attached validation evidence are complete.',
        evidenceLinks: ['evidence:fixture'],
      },
    });
    expect(approval.statusCode).toBe(201);
    const promotion = await app.inject({
      method: 'POST',
      url: '/api/v1/sandbox/promote',
      payload: {
        sandboxMetricId: 'sandbox-rebate-simulation',
        proposedName: 'Rebate timing proposal',
        rationale: 'The experiment met its business decision usefulness criteria.',
      },
    });
    expect(promotion.statusCode).toBe(201);
    expect(json(promotion).draft).toEqual(
      expect.objectContaining({ lifecycle: 'DRAFT', inheritedEndorsement: false }),
    );
    const archived = await app.inject({
      method: 'POST',
      url: '/api/v1/sandbox/sandbox-retention-ab/archive',
      payload: { reason: 'The experiment has concluded and its evidence must be retained.' },
    });
    expect(archived.statusCode).toBe(200);
    expect(json(archived).item).toEqual(expect.objectContaining({ lifecycle: 'ARCHIVED' }));
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/sandbox/sandbox-retention-ab/dispose',
          payload: { reason: 'Dispose the obsolete implementation under its recorded rule.' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/sandbox/promote',
          payload: {
            sandboxMetricId: 'missing',
            proposedName: 'Missing proposal',
            rationale: 'A valid rationale that is long enough to pass schema validation.',
          },
        })
      ).statusCode,
    ).toBe(404);
  });

  it('resolves workspace ambiguity, preflights access, and completes an asynchronous scan', async () => {
    const resolution = json(
      await app.inject({
        method: 'POST',
        url: '/api/v1/connections/fabric/resolve',
        payload: { names: ['Corporate Finance', 'Regional Sales', 'Missing'] },
      }),
    );
    expect(resolution.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ inputName: 'Corporate Finance', status: 'MATCHED' }),
        expect.objectContaining({ inputName: 'Regional Sales', status: 'AMBIGUOUS' }),
        expect.objectContaining({ inputName: 'Missing', status: 'NOT_FOUND' }),
      ]),
    );
    const workspaceIds = [
      '6e335e92-a2a2-4b5a-970a-bd6a89fbb765',
      'cfafbeb1-8037-4d0c-896e-a46fb27ff229',
    ];
    const preflight = json(
      await app.inject({
        method: 'POST',
        url: '/api/v1/connections/fabric/preflight',
        payload: { workspaceIds },
      }),
    );
    expect(preflight.counts).toEqual(expect.objectContaining({ workspaces: 2 }));
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/connections/fabric/preflight',
          payload: { workspaceIds: 'bad' },
        })
      ).statusCode,
    ).toBe(400);
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/scopes',
      payload: {
        name: 'API test scope',
        tenantId: 'synthetic-tenant',
        workspaceIds,
        inputNames: ['Corporate Finance', 'Executive Analytics'],
        externalDependencyPolicy: 'PROMPT_TO_EXPAND',
      },
    });
    expect(created.statusCode).toBe(201);
    const scopeId = (json(created).item as { id: string }).id;
    const started = await app.inject({ method: 'POST', url: `/api/v1/scopes/${scopeId}/scans` });
    expect(started.statusCode).toBe(202);
    const jobId = (json(started).item as { id: string }).id;
    let status = '';
    for (let poll = 0; poll < 9; poll += 1) {
      const progress = json(await app.inject({ method: 'GET', url: `/api/v1/scans/${jobId}` }));
      status = (progress.item as { status: string }).status;
    }
    expect(status).toBe('COMPLETED_WITH_GAPS');
    expect(
      (await app.inject({ method: 'POST', url: `/api/v1/scans/${jobId}/cancel` })).statusCode,
    ).toBe(409);
  });

  it('returns bounded lens-specific graphs and rejects invalid queries', async () => {
    const graph = json(
      await app.inject({
        method: 'GET',
        url: '/api/v1/graph/graph-kpi-net-revenue?lens=USAGE_IMPACT&depth=3&limit=120',
      }),
    );
    expect((graph.nodes as unknown[]).length).toBeGreaterThan(1);
    expect(graph.coverage).toEqual(expect.objectContaining({ capped: false }));
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/graph/graph-kpi-net-revenue?lens=INVALID&depth=9',
        })
      ).statusCode,
    ).toBe(400);
  });
});
