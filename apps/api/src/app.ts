import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify from 'fastify';
import {
  approvalInputSchema,
  createScopeSchema,
  graphQuerySchema,
  promoteSandboxSchema,
  workspaceNameListSchema,
} from '@metricgraph/contracts';
import { boundedNeighborhood, shortestExplanationPath } from '@metricgraph/graph';
import {
  PostgresRegistryRepository,
  promoteSandboxToDraft,
  resolveKpiForContext,
  sandboxState,
} from '@metricgraph/domain';
import { Pool } from 'pg';
import { registerAuthentication, requireRole } from './auth.js';
import { ApplicationState } from './state.js';
import { PostgresRuntimeRepository } from './runtime-repository.js';

const lensEdges: Record<string, string[]> = {
  BUSINESS: ['HAS_VERSION', 'VARIANT_OF', 'PROJECTS', 'SCOPED_TO', 'OWNED_BY'],
  DEPENDENCIES: ['IMPLEMENTS', 'DEPENDS_ON', 'CONFLICTS_WITH'],
  USAGE_IMPACT: ['IMPLEMENTS', 'DISPLAYS', 'CONSUMED_BY', 'CONFLICTS_WITH'],
  RECONCILIATION: ['IMPLEMENTS', 'SIMILAR_TO', 'CONFLICTS_WITH'],
  SANDBOX: ['DERIVED_FROM', 'PROMOTED_TO', 'SCOPED_TO'],
};

export async function createApp(providedState?: ApplicationState) {
  const databasePool =
    !providedState && process.env.METRICGRAPH_DEMO_MODE !== 'true' && process.env.DATABASE_URL
      ? new Pool({ connectionString: process.env.DATABASE_URL, max: 10 })
      : null;
  const state =
    providedState ??
    new ApplicationState(
      databasePool ? new PostgresRegistryRepository(databasePool) : undefined,
      databasePool ? 'worker' : 'inline-demo',
      databasePool ? new PostgresRuntimeRepository(databasePool) : null,
    );
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          '*.accessToken',
          '*.clientSecret',
          '*.connectionString',
        ],
        censor: '[REDACTED]',
      },
    },
  });
  if (databasePool) {
    app.addHook('onClose', async () => {
      await databasePool.end();
    });
  }
  await state.seed();
  await app.register(cors, {
    origin: process.env.METRICGRAPH_STUDIO_ORIGIN ?? 'http://localhost:4311',
    credentials: false,
  });
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'MetricGraph API',
        version: '1.0.0',
        description: 'Registry, workflow, connector, and graph APIs for MetricGraph.',
      },
      tags: [
        { name: 'Catalog' },
        { name: 'Governance' },
        { name: 'Connections' },
        { name: 'Graph' },
      ],
    },
  });
  await app.register(swaggerUi, { routePrefix: '/documentation' });
  await registerAuthentication(app);

  app.setErrorHandler(async (error, request, reply) => {
    const apiError = error instanceof Error ? error : new Error('Unknown request error.');
    const candidate = apiError as Error & { statusCode?: number; code?: string };
    const statusCode = typeof candidate.statusCode === 'number' ? candidate.statusCode : 500;
    request.log.error(
      { error: { name: apiError.name, message: apiError.message } },
      'request failed',
    );
    await reply.code(statusCode).send({
      error: typeof candidate.code === 'string' ? candidate.code : 'REQUEST_FAILED',
      message: statusCode >= 500 ? 'MetricGraph could not complete the request.' : apiError.message,
    });
  });

  app.get('/healthz', async () => ({
    status: 'ok',
    service: 'metricgraph-api',
    provider: state.fabric.mode,
  }));

  app.get('/api/v1/session', async (request) => ({ actor: request.actor }));

  app.get('/api/v1/overview', async () => {
    if (state.runtime) return state.runtime.overview();
    const gaps = state.estate.coverageObservations.filter(
      ({ visualUsage }) => visualUsage !== 'COMPLETE',
    );
    return {
      estate: {
        workspaces: state.estate.workspaces.length,
        semanticModels: state.estate.semanticModels.length,
        reports: state.estate.reports.length,
        measures: state.estate.observedMeasures.length,
        dimensions: state.estate.observedDimensions.length,
        orphanedReports: state.estate.reports.filter(({ semanticModelId }) => !semanticModelId)
          .length,
        kpis: state.estate.kpiConcepts.length,
      },
      attention: {
        pendingReviews: state.reconciliationCases.filter(({ decision }) => decision === 'PENDING')
          .length,
        conflicts: state.reconciliationCases.filter(
          ({ type }) => type === 'SAME_NAME_DIFFERENT_FORMULA',
        ).length,
        placeholders: state.estate.observedMeasures.filter(({ expression }) =>
          ['0', 'BLANK()'].includes(expression.trim().toUpperCase()),
        ).length,
        expiringSandbox: state.estate.sandboxMetrics.filter((metric) =>
          ['EXPIRING', 'EXPIRED'].includes(sandboxState(metric, '2026-08-04T05:00:00.000Z')),
        ).length,
        coverageGaps: gaps.length,
      },
      coverage: {
        inventory: 1,
        semanticMetadata: 1,
        visualUsage:
          state.estate.reports.filter(({ provenance }) => provenance.coverageState === 'COMPLETE')
            .length / state.estate.reports.length,
        dependency:
          state.estate.coverageObservations.length > 0
            ? state.estate.coverageObservations.reduce(
                (sum, { dependency }) =>
                  sum + (dependency === 'COMPLETE' ? 1 : dependency === 'PARTIAL' ? 0.5 : 0),
                0,
              ) / state.estate.coverageObservations.length
            : 0,
        limitations: gaps.map(({ restrictionReason }) => restrictionReason).filter(Boolean),
      },
      recentActivity: (await state.repository.listAuditEvents()).slice(-6).reverse(),
    };
  });

  app.get('/api/v1/kpis', async () => ({
    items: state.runtime ? await state.runtime.listKpis() : state.estate.kpiConcepts,
  }));

  app.get<{ Params: { id: string } }>('/api/v1/kpis/:id', async (request, reply) => {
    if (state.runtime) {
      const record = await state.runtime.kpiRecord(request.params.id);
      if (!record) return reply.code(404).send({ error: 'NOT_FOUND', message: 'KPI not found.' });
      return record;
    }
    const concept = state.estate.kpiConcepts.find(({ id }) => id === request.params.id);
    if (!concept) return reply.code(404).send({ error: 'NOT_FOUND', message: 'KPI not found.' });
    const versions = state.estate.contractVersions.filter(
      ({ kpiConceptId }) => kpiConceptId === concept.id,
    );
    const variants = state.estate.variants.filter(
      ({ kpiConceptId }) => kpiConceptId === concept.id,
    );
    const projections = state.estate.projections.filter(
      ({ kpiConceptId }) => kpiConceptId === concept.id,
    );
    const contextSlices = state.estate.contextSlices.filter(
      ({ kpiConceptId }) => kpiConceptId === concept.id,
    );
    const implementationBindings = state.estate.implementationBindings.filter(
      ({ contractVersionId }) => versions.some(({ id }) => id === contractVersionId),
    );
    const relatedMeasures = state.estate.observedMeasures.filter(({ name }) =>
      concept.aliases
        .concat(concept.name)
        .some((alias) => name.toLowerCase().includes(alias.toLowerCase())),
    );
    let activeResolution: unknown = null;
    if (versions.length > 0) {
      try {
        activeResolution = resolveKpiForContext({
          versions,
          variants,
          date: '2026-08-04',
          context: {},
        });
      } catch (error) {
        activeResolution = { error: error instanceof Error ? error.message : 'Resolution failed.' };
      }
    }
    return {
      concept,
      versions,
      variants,
      projections,
      contextSlices,
      implementationBindings,
      relatedMeasures,
      activeResolution,
    };
  });

  app.get<{ Querystring: Record<string, string | undefined> }>(
    '/api/v1/measures',
    async (request) => {
      if (state.runtime) {
        return state.runtime.listMeasures({
          page: Number(request.query.page ?? 1),
          pageSize: Number(request.query.pageSize ?? 25),
          ...(request.query.q ? { q: request.query.q } : {}),
          ...(request.query.classification ? { classification: request.query.classification } : {}),
          ...(request.query.modelId ? { modelId: request.query.modelId } : {}),
        });
      }
      return {
        items: state.estate.observedMeasures.map((measure) => ({
          ...measure,
          classification:
            state.classifications.find(({ measureId }) => measureId === measure.id) ?? null,
          modelName:
            state.estate.semanticModels.find(({ id }) => id === measure.semanticModelId)?.name ??
            measure.semanticModelId,
          workspaceName: (() => {
            const model = state.estate.semanticModels.find(
              ({ id }) => id === measure.semanticModelId,
            );
            return (
              state.estate.workspaces.find(({ workspaceId }) => workspaceId === model?.workspaceId)
                ?.displayName ?? 'Unknown workspace'
            );
          })(),
          usageCount: state.estate.usageObservations.filter(
            ({ measureId }) => measureId === measure.id,
          ).length,
          reportCount: new Set(
            state.estate.usageObservations
              .filter(({ measureId }) => measureId === measure.id)
              .map(({ reportId }) => reportId),
          ).size,
        })),
        page: 1,
        pageSize: state.estate.observedMeasures.length,
        total: state.estate.observedMeasures.length,
        totalPages: 1,
      };
    },
  );

  app.get<{ Querystring: Record<string, string | undefined> }>(
    '/api/v1/review-cases',
    async (request) => {
      const triage = ['CONFLICTING', 'DUPLICATE', 'PLACEHOLDER'].includes(
        request.query.triage ?? '',
      )
        ? (request.query.triage as 'CONFLICTING' | 'DUPLICATE' | 'PLACEHOLDER')
        : undefined;
      if (state.runtime) {
        return state.runtime.listReviewCases({
          page: Number(request.query.page ?? 1),
          pageSize: Number(request.query.pageSize ?? 25),
          ...(triage ? { triage } : {}),
        });
      }
      const items = state.reconciliationCases
        .map((reviewCase) => ({
          ...reviewCase,
          triageType:
            reviewCase.type === 'SAME_NAME_DIFFERENT_FORMULA' ? 'CONFLICTING' : 'DUPLICATE',
          left: state.estate.observedMeasures.find(({ id }) => id === reviewCase.leftMeasureId),
          right: state.estate.observedMeasures.find(({ id }) => id === reviewCase.rightMeasureId),
        }))
        .filter(({ triageType }) => !triage || triageType === triage);
      return {
        items,
        page: 1,
        pageSize: items.length,
        total: items.length,
        totalPages: 1,
      };
    },
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/v1/review-cases/:id/decision',
    { preHandler: requireRole('Steward', 'BusinessOwner', 'TechnicalReviewer', 'Administrator') },
    async (request, reply) => {
      const parsed = approvalInputSchema.safeParse(request.body);
      if (!parsed.success)
        return reply.code(400).send({ error: 'INVALID_INPUT', details: parsed.error.issues });
      if (state.runtime) {
        const decision =
          parsed.data.decision === 'APPROVED'
            ? 'EXACT_IMPLEMENTATION'
            : parsed.data.decision === 'REJECTED'
              ? 'UNRELATED'
              : 'PENDING';
        const updated = await state.runtime.decideReviewCase(
          request.params.id,
          decision,
          request.actor.id,
          parsed.data.reason,
        );
        if (!updated)
          return reply.code(404).send({
            error: 'NOT_FOUND',
            message: 'Pending reconciliation case not found.',
          });
        return {
          item: {
            id: request.params.id,
            decision: request.params.id.startsWith('placeholder:') ? 'ACKNOWLEDGED' : decision,
          },
        };
      }
      const reviewCase = state.reconciliationCases.find(({ id }) => id === request.params.id);
      if (!reviewCase)
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Review case not found.' });
      reviewCase.decision =
        parsed.data.decision === 'APPROVED'
          ? 'EXACT_IMPLEMENTATION'
          : parsed.data.decision === 'REJECTED'
            ? 'UNRELATED'
            : 'PENDING';
      reviewCase.decidedBy = request.actor.id;
      reviewCase.decidedAt = new Date().toISOString();
      reviewCase.updatedAt = reviewCase.decidedAt;
      return { item: reviewCase };
    },
  );

  app.post<{ Body: unknown }>(
    '/api/v1/approvals',
    { preHandler: requireRole('Approver', 'Administrator') },
    async (request, reply) => {
      const parsed = approvalInputSchema.safeParse(request.body);
      if (!parsed.success)
        return reply.code(400).send({ error: 'INVALID_INPUT', details: parsed.error.issues });
      const timestamp = new Date().toISOString();
      const decision = {
        id: `approval-${crypto.randomUUID()}`,
        ...parsed.data,
        actorId: request.actor.id,
        decidedAt: timestamp,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await state.saveApproval(decision);
      return reply.code(201).send({ item: decision });
    },
  );

  app.get('/api/v1/sandbox', async () => ({
    items: (await state.repository.listSandboxMetrics()).map((metric) => ({
      ...metric,
      expiryState: sandboxState(metric, '2026-08-04T05:00:00.000Z'),
    })),
  }));

  app.post<{ Body: unknown }>(
    '/api/v1/sandbox/promote',
    { preHandler: requireRole('Steward', 'BusinessOwner', 'Administrator') },
    async (request, reply) => {
      const parsed = promoteSandboxSchema.safeParse(request.body);
      if (!parsed.success)
        return reply.code(400).send({ error: 'INVALID_INPUT', details: parsed.error.issues });
      const metric = (await state.repository.listSandboxMetrics()).find(
        ({ id }) => id === parsed.data.sandboxMetricId,
      );
      if (!metric)
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Sandbox metric not found.' });
      return reply
        .code(201)
        .send({ draft: promoteSandboxToDraft(metric), rationale: parsed.data.rationale });
    },
  );

  for (const lifecycle of ['archive', 'dispose'] as const) {
    app.post<{ Params: { id: string }; Body: { reason?: unknown } }>(
      `/api/v1/sandbox/:id/${lifecycle}`,
      { preHandler: requireRole('Steward', 'BusinessOwner', 'Administrator') },
      async (request, reply) => {
        if (typeof request.body?.reason !== 'string' || request.body.reason.trim().length < 10) {
          return reply
            .code(400)
            .send({ error: 'INVALID_INPUT', message: 'A lifecycle rationale is required.' });
        }
        const item = await state.closeSandboxMetric(
          request.params.id,
          lifecycle === 'archive' ? 'ARCHIVED' : 'DISPOSED',
          request.actor.id,
          request.body.reason,
        );
        if (!item)
          return reply.code(404).send({ error: 'NOT_FOUND', message: 'Sandbox metric not found.' });
        return { item };
      },
    );
  }

  app.get('/api/v1/governance-health', async () => {
    if (state.runtime) return state.runtime.governance();
    return {
      scores: [
        {
          key: 'definitionCompleteness',
          label: 'Definition completeness',
          numerator: 2,
          denominator: 3,
          score: 67,
        },
        {
          key: 'ownershipCoverage',
          label: 'Ownership coverage',
          numerator: 3,
          denominator: 3,
          score: 100,
        },
        {
          key: 'mappingCoverage',
          label: 'Approved mapping coverage',
          numerator: 15,
          denominator: 22,
          score: 68,
        },
        {
          key: 'visualEvidence',
          label: 'Visual evidence coverage',
          numerator: 8,
          denominator: 9,
          score: 89,
        },
        {
          key: 'sandboxCompliance',
          label: 'Sandbox expiry compliance',
          numerator: 1,
          denominator: 2,
          score: 50,
        },
      ],
    };
  });

  app.get('/api/v1/connections/capabilities', async () => ({
    provider: state.fabric.mode,
    capabilities: state.fabric.capabilities.list(),
    liveTenantValidated: false,
  }));

  app.post<{ Body: unknown }>(
    '/api/v1/connections/fabric/resolve',
    { preHandler: requireRole('Administrator') },
    async (request, reply) => {
      const parsed = workspaceNameListSchema.safeParse(request.body);
      if (!parsed.success)
        return reply.code(400).send({ error: 'INVALID_INPUT', details: parsed.error.issues });
      return { items: await state.fabric.workspaceDirectory.resolveNames(parsed.data.names) };
    },
  );

  app.post<{ Body: { workspaceIds?: unknown } }>(
    '/api/v1/connections/fabric/preflight',
    { preHandler: requireRole('Administrator') },
    async (request, reply) => {
      if (
        !Array.isArray(request.body?.workspaceIds) ||
        !request.body.workspaceIds.every((id) => typeof id === 'string')
      ) {
        return reply
          .code(400)
          .send({ error: 'INVALID_INPUT', message: 'workspaceIds must be a string array.' });
      }
      return state.fabric.workspaceDirectory.preflight(request.body.workspaceIds);
    },
  );

  app.get('/api/v1/scopes', async () => ({ items: await state.repository.listScopes() }));

  app.post<{ Body: unknown }>(
    '/api/v1/scopes',
    { preHandler: requireRole('Administrator') },
    async (request, reply) => {
      const parsed = createScopeSchema.safeParse(request.body);
      if (!parsed.success)
        return reply.code(400).send({ error: 'INVALID_INPUT', details: parsed.error.issues });
      const input = createScopeSchema.parse(request.body);
      const scope = await state.createScope({ ...input, actorId: request.actor.id });
      return reply.code(201).send({ item: scope });
    },
  );

  app.post<{ Params: { scopeId: string } }>(
    '/api/v1/scopes/:scopeId/scans',
    { preHandler: requireRole('Administrator') },
    async (request, reply) => {
      const scope = await state.repository.getScope(request.params.scopeId);
      if (!scope) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Scope not found.' });
      const job = await state.createScanJob(request.params.scopeId, request.actor.id);
      return reply.code(202).send({ item: job });
    },
  );

  app.get<{ Params: { jobId: string } }>('/api/v1/scans/:jobId', async (request, reply) => {
    const job = await state.progressScanJob(request.params.jobId);
    if (!job) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Scan job not found.' });
    return { item: job };
  });

  app.post<{ Params: { jobId: string } }>(
    '/api/v1/scans/:jobId/cancel',
    { preHandler: requireRole('Administrator') },
    async (request, reply) => {
      const job = await state.repository.getScanJob(request.params.jobId);
      if (!job) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Scan job not found.' });
      if (['COMPLETED', 'COMPLETED_WITH_GAPS', 'FAILED', 'CANCELLED'].includes(job.status)) {
        return reply
          .code(409)
          .send({ error: 'TERMINAL_JOB', message: 'This scan job can no longer be cancelled.' });
      }
      const updated = {
        ...job,
        status: 'CANCELLED' as const,
        completedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await state.repository.updateScanJob(updated);
      return { item: updated };
    },
  );

  app.get<{ Params: { focusNodeId: string }; Querystring: Record<string, string | undefined> }>(
    '/api/v1/graph/:focusNodeId',
    async (request, reply) => {
      const parsed = graphQuerySchema.safeParse({
        focusNodeId: request.params.focusNodeId,
        lens: request.query.lens ?? 'BUSINESS',
        depth: Number(request.query.depth ?? 1),
        direction: request.query.direction ?? 'BOTH',
        limit: Number(request.query.limit ?? 100),
        effectiveDate: request.query.effectiveDate,
      });
      if (!parsed.success)
        return reply.code(400).send({ error: 'INVALID_INPUT', details: parsed.error.issues });
      if (state.runtime) {
        const view = await state.runtime.graph({
          focusNodeId: parsed.data.focusNodeId,
          lens: parsed.data.lens,
          depth: parsed.data.depth,
          direction: parsed.data.direction,
          limit: parsed.data.limit,
        });
        if (!view)
          return reply.code(404).send({ error: 'NOT_FOUND', message: 'Graph node not found.' });
        return view;
      }
      const edgeTypes = lensEdges[parsed.data.lens];
      const resolvedFocusId =
        state.estate.graphNodes.find(
          ({ id, sourceRecordId }) =>
            id === parsed.data.focusNodeId || sourceRecordId === parsed.data.focusNodeId,
        )?.id ?? parsed.data.focusNodeId;
      const view = boundedNeighborhood(
        { nodes: state.estate.graphNodes, edges: state.estate.graphEdges },
        resolvedFocusId,
        {
          depth: parsed.data.depth,
          direction: parsed.data.direction,
          limit: parsed.data.limit,
          ...(edgeTypes ? { edgeTypes } : {}),
        },
      );
      const firstReport = view.nodes.find(({ kind }) => kind === 'Report');
      if (firstReport) {
        const path = shortestExplanationPath(
          { nodes: state.estate.graphNodes, edges: state.estate.graphEdges },
          resolvedFocusId,
          firstReport.id,
        );
        if (path) view.explanationPaths.push(path);
      }
      return view;
    },
  );

  app.get<{ Querystring: Record<string, string | undefined> }>(
    '/api/v1/matrix',
    async (request) => {
      if (state.runtime) return state.runtime.matrix(Number(request.query.limit ?? 250));
      return { cells: [], coverageState: 'SYNTHETIC_MATRIX_NOT_CONFIGURED' };
    },
  );

  app.get<{ Querystring: Record<string, string | undefined> }>(
    '/api/v1/search',
    async (request) => {
      const query = request.query.q ?? '';
      if (state.runtime) return state.runtime.search(query, Number(request.query.limit ?? 20));
      const normalized = query.trim().toLocaleLowerCase();
      return {
        items: normalized
          ? [
              ...state.estate.kpiConcepts.map((item) => ({
                id: item.id,
                label: item.name,
                kind: 'KPI',
                href: `/catalog/${item.id}`,
                context: item.domain,
              })),
              ...state.estate.observedMeasures.map((item) => ({
                id: item.id,
                label: item.name,
                kind: 'MEASURE',
                href: `/measures?focus=${item.id}`,
                context: item.tableName,
              })),
              ...state.estate.reports.map((item) => ({
                id: item.id,
                label: item.name,
                kind: 'REPORT',
                href: `/graph?focus=${item.id}`,
                context: item.format ?? 'Report',
              })),
            ]
              .filter(({ label, context }) =>
                `${label} ${context}`.toLocaleLowerCase().includes(normalized),
              )
              .slice(0, 20)
          : [],
      };
    },
  );

  return app;
}
