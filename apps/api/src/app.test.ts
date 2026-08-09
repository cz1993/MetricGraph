import type { FastifyInstance } from 'fastify';
import { enterpriseFixtureProfile, syntheticEstate } from '@metricgraph/test-fixtures';
import { createApp } from './app.js';

let app: FastifyInstance;

beforeAll(async () => {
  process.env.LOG_LEVEL = 'fatal';
  process.env.METRICGRAPH_AUTH_MODE = 'development';
  process.env.METRICGRAPH_AI_ENABLED = 'false';
  process.env.METRICGRAPH_AI_PROVIDER = 'DISABLED';
  process.env.METRICGRAPH_AI_API_KEY = 'not-returned-test-secret';
  app = await createApp();
  delete process.env.METRICGRAPH_AI_API_KEY;
});

afterAll(async () => {
  await app.close();
});

function json(response: { payload: string }): Record<string, unknown> {
  return JSON.parse(response.payload) as Record<string, unknown>;
}

describe('MetricGraph API', () => {
  it('supports provider-free DAX preview and keeps AI credentials server-side', async () => {
    const configurationResponse = await app.inject({
      method: 'GET',
      url: '/api/v1/agent/configuration',
    });
    expect(configurationResponse.statusCode).toBe(200);
    expect(configurationResponse.payload).not.toContain('not-returned-test-secret');
    const configuration = json(configurationResponse);
    expect(configuration).toEqual(
      expect.objectContaining({
        manualDaxAvailable: true,
        naturalLanguageAvailable: false,
        provider: expect.objectContaining({ state: 'DISABLED', credentialConfigured: false }),
        harness: expect.objectContaining({
          toolAllowlist: ['draft_dax_query'],
          excludedDataClasses: expect.arrayContaining(['API keys and access tokens']),
        }),
      }),
    );

    const source = syntheticEstate.observedMeasures[0]!;
    const manual = await app.inject({
      method: 'POST',
      url: '/api/v1/agent/dax/preview',
      payload: {
        inputMode: 'DAX',
        input: `[${source.name}] * 1.05`,
        sourceMeasureId: source.id,
        semanticModelId: source.semanticModelId,
        confirmedModel: true,
      },
    });
    expect(manual.statusCode).toBe(200);
    expect(json(manual)).toEqual(
      expect.objectContaining({
        generatedBy: 'USER',
        validation: expect.objectContaining({ state: 'PASSED' }),
        execution: expect.objectContaining({
          state: 'SYNTHETIC_PREVIEW',
          evidenceBoundary: 'SYNTHETIC',
          rows: expect.any(Array),
        }),
        provenance: expect.objectContaining({
          warnings: expect.arrayContaining([
            'No production semantic model or report was modified.',
          ]),
        }),
      }),
    );
    expect(manual.payload).toContain('DEFINE');

    const naturalLanguage = await app.inject({
      method: 'POST',
      url: '/api/v1/agent/dax/preview',
      payload: {
        inputMode: 'NATURAL_LANGUAGE',
        input: 'Apply a conservative five percent downside scenario.',
        sourceMeasureId: source.id,
        semanticModelId: source.semanticModelId,
        confirmedModel: true,
      },
    });
    expect(naturalLanguage.statusCode).toBe(409);
    expect(json(naturalLanguage)).toEqual(
      expect.objectContaining({ error: 'AI_PROVIDER_REQUIRED' }),
    );

    const outsideModel = await app.inject({
      method: 'POST',
      url: '/api/v1/agent/dax/preview',
      payload: {
        inputMode: 'DAX',
        input: '[Secret Measure] * 2',
        sourceMeasureId: source.id,
        semanticModelId: source.semanticModelId,
        confirmedModel: true,
      },
    });
    expect(outsideModel.statusCode).toBe(200);
    expect(json(outsideModel)).toEqual(
      expect.objectContaining({
        validation: expect.objectContaining({ state: 'FAILED' }),
        execution: expect.objectContaining({ state: 'NOT_EXECUTED' }),
      }),
    );
  });

  it('serves health, session, overview, catalog, and KPI records', async () => {
    expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
    const session = json(await app.inject({ method: 'GET', url: '/api/v1/session' }));
    expect(session.actor).toEqual(expect.objectContaining({ mode: 'development' }));
    const overview = json(await app.inject({ method: 'GET', url: '/api/v1/overview' }));
    expect(overview.estate).toEqual(
      expect.objectContaining({
        workspaces: enterpriseFixtureProfile.workspaces,
        reports: enterpriseFixtureProfile.reports,
        measures: enterpriseFixtureProfile.observedMeasures,
        kpis: enterpriseFixtureProfile.kpiConcepts,
      }),
    );
    expect(overview.coverage).toEqual(
      expect.objectContaining({
        limitations: [
          'Only summary-page report definition could be inspected.',
          'Encrypted sensitivity label or legacy export path blocked report-definition retrieval.',
        ],
        limitationSummary: [
          expect.objectContaining({
            reason: 'Only summary-page report definition could be inspected.',
            count: syntheticEstate.reports.filter(
              ({ provenance }) => provenance.coverageState === 'PARTIAL',
            ).length,
            severity: 'warning',
            affectedSubjects: expect.arrayContaining([expect.stringContaining('report-')]),
            recommendedAction: expect.stringContaining('Expand report-definition retrieval'),
          }),
          expect.objectContaining({
            reason:
              'Encrypted sensitivity label or legacy export path blocked report-definition retrieval.',
            count: syntheticEstate.reports.filter(
              ({ provenance }) => provenance.coverageState === 'UNAVAILABLE',
            ).length,
            severity: 'critical',
            recommendedAction: expect.stringContaining('service principal'),
          }),
        ],
      }),
    );
    const catalog = json(await app.inject({ method: 'GET', url: '/api/v1/kpis' }));
    expect(catalog.items).toHaveLength(enterpriseFixtureProfile.kpiConcepts);
    const record = json(await app.inject({ method: 'GET', url: '/api/v1/kpis/kpi-net-revenue' }));
    expect(record.concept).toEqual(expect.objectContaining({ name: 'Net Revenue' }));
    expect((await app.inject({ method: 'GET', url: '/api/v1/kpis/missing' })).statusCode).toBe(404);
    const graph = json(
      await app.inject({
        method: 'GET',
        url: '/api/v1/graph/graph-enterprise-estate?lens=USAGE_IMPACT&depth=3&direction=BOTH&limit=120',
      }),
    );
    const graphNodes = graph.nodes as Array<{
      kind: string;
      properties: { status?: string; classification?: string; candidateEvidence?: string };
    }>;
    const measureNodes = graphNodes.filter(({ kind }) => kind === 'ObservedMeasure');
    const measureStatuses = measureNodes.map(({ properties }) => properties.status);
    expect(graphNodes).toHaveLength(120);
    expect(graph.coverage).toEqual(expect.objectContaining({ capped: true, nodeCount: 120 }));
    expect(measureStatuses).toEqual(expect.arrayContaining(['GOVERNED_KPI']));
    expect(measureStatuses).toEqual(expect.arrayContaining(['KPI_CANDIDATE_MEASURE']));
    expect(measureStatuses).toEqual(expect.arrayContaining(['CONFLICTING_MEASURE']));
    expect(measureStatuses).toEqual(expect.arrayContaining(['REPLICATED_MEASURE']));
    expect(
      measureNodes.filter(({ properties }) =>
        ['CANONICAL_KPI_CANDIDATE', 'PRESENTED_METRIC_CANDIDATE'].includes(
          properties.classification ?? '',
        ),
      ).length,
    ).toBeGreaterThan(0);
    expect(measureNodes.map(({ properties }) => properties.candidateEvidence)).toEqual(
      expect.arrayContaining(['KPI candidate evidence present']),
    );
  });

  it('exposes classified measures, reconciliation work, sandbox, and governance scores', async () => {
    const measures = json(await app.inject({ method: 'GET', url: '/api/v1/measures' }));
    expect(measures).toEqual(
      expect.objectContaining({ total: enterpriseFixtureProfile.observedMeasures, pageSize: 25 }),
    );
    expect(measures.items).toHaveLength(25);
    const reviews = json(await app.inject({ method: 'GET', url: '/api/v1/review-cases' }));
    expect((reviews.items as unknown[]).length).toBeGreaterThan(3);
    const governed = json(
      await app.inject({ method: 'GET', url: '/api/v1/review-cases?triage=GOVERNED&pageSize=1' }),
    );
    expect(governed).toEqual(
      expect.objectContaining({ total: enterpriseFixtureProfile.kpiConcepts }),
    );
    expect(governed.items).toEqual([
      expect.objectContaining({
        triageType: 'GOVERNED',
        decision: 'APPROVED',
        governanceContext: expect.objectContaining({
          source: 'BINDING',
          kpiName: expect.any(String),
          conformance: expect.any(String),
          validationState: expect.any(String),
          reportEndorsements: expect.any(Array),
          variants: expect.any(Array),
          projections: expect.any(Array),
        }),
      }),
    ]);
    const candidates = json(
      await app.inject({ method: 'GET', url: '/api/v1/review-cases?triage=CANDIDATE&pageSize=1' }),
    );
    expect(candidates).toEqual(expect.objectContaining({ total: expect.any(Number) }));
    expect(candidates.items).toEqual([
      expect.objectContaining({
        triageType: 'CANDIDATE',
        right: null,
        governanceContext: expect.objectContaining({
          source: expect.stringMatching(/BINDING|NAME_MATCH|UNMAPPED/),
        }),
        reviewPacket: expect.objectContaining({
          proposedBusinessDescription: expect.stringContaining('Proposed KPI candidate definition'),
          proposedFormula: expect.any(String),
          approvalSteps: expect.arrayContaining([expect.stringContaining('Steward validates DAX')]),
          endorsementSteps: expect.arrayContaining([
            expect.stringContaining('Do not inherit Fabric/Power BI endorsement'),
          ]),
          impactSimulation: expect.objectContaining({
            baselineValue: expect.any(Number),
            proposedValue: expect.any(Number),
            confidence: expect.any(String),
          }),
          impactWorkspaces: expect.arrayContaining([
            expect.objectContaining({
              workspaceName: expect.any(String),
              reportCount: expect.any(Number),
              viewerCount: expect.any(Number),
              viewCount: expect.any(Number),
              reports: expect.any(Array),
            }),
          ]),
          notificationDraft: expect.stringContaining('Potential downstream impact'),
        }),
      }),
    ]);
    const firstCandidate = (candidates.items as Array<{ id: string }>)[0]!;
    const started = await app.inject({
      method: 'POST',
      url: `/api/v1/review-cases/${firstCandidate.id}/decision`,
      payload: {
        subjectType: 'REVIEW_CASE',
        subjectId: firstCandidate.id,
        decision: 'APPROVED',
        reason:
          'Open an internal KPI candidate review without implying Power BI certification or endorsement.',
        evidenceLinks: [],
      },
    });
    expect(started.statusCode).toBe(200);
    const refreshedCandidate = json(
      await app.inject({ method: 'GET', url: '/api/v1/review-cases?triage=CANDIDATE&pageSize=1' }),
    );
    expect(refreshedCandidate.items).toEqual([
      expect.objectContaining({
        id: firstCandidate.id,
        decision: 'ENDORSEMENT_REVIEW_STARTED',
        decidedBy: 'development-user',
        decidedAt: expect.any(String),
      }),
    ]);
    const draft = await app.inject({
      method: 'POST',
      url: `/api/v1/review-cases/${encodeURIComponent(firstCandidate.id)}/promote-draft`,
      payload: {
        rationale:
          'Create a governed draft for steward and business-owner review without inheriting endorsement.',
      },
    });
    expect(draft.statusCode).toBe(201);
    expect(json(draft).draft).toEqual(
      expect.objectContaining({
        inheritedEndorsement: false,
        sourceReviewCaseId: firstCandidate.id,
        concept: expect.objectContaining({
          lifecycle: 'DRAFT',
          name: expect.stringContaining('governed draft'),
        }),
        contractVersion: expect.objectContaining({
          lifecycle: 'DRAFT',
          immutable: false,
        }),
      }),
    );
    const promotedCandidate = json(
      await app.inject({ method: 'GET', url: '/api/v1/review-cases?triage=CANDIDATE&pageSize=1' }),
    );
    expect(promotedCandidate.items).toEqual([
      expect.objectContaining({
        id: firstCandidate.id,
        decision: 'PROMOTED_TO_DRAFT',
        decidedBy: 'development-user',
      }),
    ]);
    const sandbox = json(await app.inject({ method: 'GET', url: '/api/v1/sandbox' }));
    expect(sandbox.items).toHaveLength(enterpriseFixtureProfile.sandboxMetrics);
    const governance = json(await app.inject({ method: 'GET', url: '/api/v1/governance-health' }));
    expect(governance.scores).toHaveLength(5);
    expect(governance).toEqual(
      expect.objectContaining({
        overallScore: 43,
        maturity: expect.objectContaining({
          level: 100,
          label: 'Initial',
          narrative: expect.stringContaining('undocumented practice'),
        }),
        priorityActions: [
          expect.objectContaining({
            key: 'mappingCoverage',
            title: 'Map observed measures to governed KPI contracts',
            gap: enterpriseFixtureProfile.observedMeasures - enterpriseFixtureProfile.kpiConcepts,
            targetMaturityLevel: 200,
            route: '/reviews',
          }),
          expect.objectContaining({
            key: 'ownershipCoverage',
            title: 'Assign owners and stewards',
            gap: enterpriseFixtureProfile.kpiConcepts - 55,
            route: '/catalog',
          }),
          expect.objectContaining({
            key: 'visualEvidence',
            title: 'Expand visual usage evidence',
            gap: syntheticEstate.reports.filter(
              ({ provenance }) => provenance.coverageState !== 'COMPLETE',
            ).length,
            route: '/connections',
          }),
        ],
      }),
    );
  });

  it('enforces roles and validates governed review decisions', async () => {
    const reviews = json(
      await app.inject({ method: 'GET', url: '/api/v1/review-cases?triage=CONFLICTING' }),
    );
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
    const notCandidateDraft = await app.inject({
      method: 'POST',
      url: `/api/v1/review-cases/${encodeURIComponent(first!.id)}/promote-draft`,
      payload: {
        rationale: 'Attempting to create a draft from a non-candidate case must be rejected.',
      },
    });
    expect(notCandidateDraft.statusCode).toBe(409);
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
    const capabilityOverview = json(
      await app.inject({ method: 'GET', url: '/api/v1/connections/capabilities' }),
    );
    expect(capabilityOverview.identityPolicies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          trustPlane: 'SEMANTIC_QUERY',
          allowedIdentityClasses: ['INTERACTIVE_USER'],
          interactiveUserRequired: true,
        }),
      ]),
    );
    const boundedProbe = await app.inject({
      method: 'POST',
      url: '/api/v1/connections/microsoft/capabilities:probe',
      payload: {
        workspaceIds: ['6e335e92-a2a2-4b5a-970a-bd6a89fbb765'],
      },
    });
    expect(boundedProbe.statusCode).toBe(200);
    expect(json(boundedProbe)).toEqual(
      expect.objectContaining({
        providerProfile: 'SYNTHETIC_LOCAL',
        liveTenantValidated: false,
        evidenceBoundary: 'SYNTHETIC_OR_CONFIGURATION_ONLY',
        capabilities: expect.arrayContaining([
          expect.objectContaining({
            capability: 'POWER_BI_EXECUTE_QUERY_JSON',
            trustPlane: 'SEMANTIC_QUERY',
            identityClass: 'INTERACTIVE_USER',
          }),
        ]),
      }),
    );
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/connections/microsoft/capabilities:probe',
          payload: {
            workspaceIds: ['00000000-0000-4000-8000-000000000000'],
            semanticModelIds: [],
          },
        })
      ).statusCode,
    ).toBe(403);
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
        url: '/api/v1/graph/graph-kpi-net-revenue?lens=USAGE_IMPACT&depth=1&limit=120',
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
