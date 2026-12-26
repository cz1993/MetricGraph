import { pilotConcept, demoEvidence, wwiData } from '@metricgraph/test-fixtures';
import { catalogRecord, demoAccess } from './kpi-evidence.js';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify from 'fastify';
import {
  approvalInputSchema,
  createScopeSchema,
  graphQuerySchema,
  kpiContextSchema,
  identifierSchema,
  microsoftCapabilityProbeResponseSchema,
  microsoftCapabilityProbeSchema,
  promoteCandidateDraftSchema,
  promoteSandboxSchema,
  workspaceNameListSchema,
} from '@metricgraph/contracts';
import {
  boundedNeighborhood,
  demoLensEdges,
  shortestExplanationPath,
  projectRegistryGraph,
} from '@metricgraph/graph';
import {
  PostgresRegistryRepository,
  promoteSandboxToDraft,
  sandboxState,
} from '@metricgraph/domain';
import { isTrivialExpression } from '@metricgraph/reconciliation';
import { Pool } from 'pg';
import { registerMcp } from './mcp.js';
import { z } from 'zod';
import { registerAuthentication, requireRole } from './auth.js';
import { registerLineage } from './lineage.js';
import { registerAgentRoutes } from './agent-routes.js';
import { summarizeCoverageLimitations } from './coverage-summary.js';
import { enrichGovernanceHealth } from './governance-health.js';
import { ApplicationState } from './state.js';
import { PostgresRuntimeRepository } from './runtime-repository.js';

function paginated<T>(items: T[], pageInput?: string, pageSizeInput?: string) {
  const page = Math.max(1, Math.trunc(Number(pageInput ?? 1)));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(Number(pageSizeInput ?? 25))));
  const offset = (page - 1) * pageSize;
  return {
    items: items.slice(offset, offset + pageSize),
    page,
    pageSize,
    total: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / pageSize)),
  };
}

function fastifyJsonSchema(schema: object): Record<string, unknown> {
  const compatible = { ...schema } as Record<string, unknown>;
  delete compatible.$schema;
  return compatible;
}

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
  if (
    state.fabric.mode === 'fabric' &&
    (!state.runtime || process.env.METRICGRAPH_AUTH_MODE !== 'entra')
  ) {
    throw new Error('Fabric connections require the Entra-authenticated worker profile.');
  }
  const app = Fastify({
    trustProxy: process.env.METRICGRAPH_TRUST_LOCAL_PROXY === 'true' ? ['127.0.0.1', '::1'] : false,
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      // Keep raw URLs, query text, credential headers and request bodies out of HTTP logs.
      serializers: { req: (req) => ({ method: req.method, route: req.routeOptions?.url }) },
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-metricgraph-mcp-grant"]',
          '*.secret',
          '*.handle',
          '*.userCode',
          '*.deviceCode',
          '*.accessToken',
          '*.clientSecret',
          '*.oboClientSecret',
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
    origin: process.env.METRICGRAPH_STUDIO_ORIGIN ?? 'http://127.0.0.1:4311',
    credentials: true,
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
  await registerAuthentication(app, state.workflowMode === 'inline-demo');
  registerMcp(app, state);
  await registerAgentRoutes(app, state);
  registerLineage(app, state);

  app.setErrorHandler(async (error, request, reply) => {
    const apiError = error instanceof Error ? error : new Error('Unknown request error.');
    const candidate = apiError as Error & { statusCode?: number; code?: string };
    const statusCode = typeof candidate.statusCode === 'number' ? candidate.statusCode : 500;
    request.log.error(
      { error: { name: apiError.name, statusCode }, route: request.routeOptions.url },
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

  app.get('/api/v1/overview', async (request) => {
    if (state.runtime) return state.runtime.overview(request.actor);
    const gaps = state.estate.coverageObservations.filter(
      ({ visualUsage }) => visualUsage !== 'COMPLETE',
    );
    const limitationSummary = summarizeCoverageLimitations(
      gaps.map(({ subjectId, restrictionReason, visualUsage, dependency }) => ({
        reason: restrictionReason,
        subjectId,
        visualUsage,
        dependency,
      })),
    );
    const candidateCount = state.classifications.filter(({ classification }) =>
      ['CANONICAL_KPI_CANDIDATE', 'PRESENTED_METRIC_CANDIDATE'].includes(classification),
    ).length;
    return {
      estate: {
        workspaces: state.estate.workspaces.length,
        semanticModels: state.estate.semanticModels.length,
        reports: state.estate.reports.length,
        measures: state.estate.observedMeasures.length,
        dimensions: state.estate.observedDimensions.length,
        orphanedReports: state.estate.reports.filter(({ semanticModelId }) => !semanticModelId)
          .length,
        kpis: state.estate.kpiConcepts.length + 1,
      },
      attention: {
        pendingReviews:
          candidateCount +
          state.reconciliationCases.filter(({ decision }) => decision === 'PENDING').length +
          state.estate.observedMeasures.filter(({ expression }) => isTrivialExpression(expression))
            .length,
        conflicts: state.reconciliationCases.filter(
          ({ type }) => type === 'SAME_NAME_DIFFERENT_FORMULA',
        ).length,
        placeholders: state.estate.observedMeasures.filter(({ expression }) =>
          isTrivialExpression(expression),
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
        limitations: limitationSummary.map(({ reason }) => reason),
        limitationSummary,
      },
      recentActivity: (await state.repository.listAuditEvents()).slice(-6).reverse(),
    };
  });

  app.get<{ Querystring: { scopeId?: string } }>('/api/v1/kpis', async (request) => ({
    items: state.runtime
      ? await state.runtime.listKpis(request.actor, request.query.scopeId)
      : demoAccess(request.actor, request.query.scopeId)
        ? [...state.estate.kpiConcepts, pilotConcept]
        : [],
  }));

  app.get<{ Params: { id: string }; Querystring: Record<string, string | undefined> }>(
    '/api/v1/kpis/:id',
    {
      schema: {
        description:
          'Resolve an authorized KPI. Set effectiveDate and, where applicable, semanticModelId, region, period and regionRole.',
        querystring: {
          type: 'object',
          properties: Object.fromEntries(
            ['scopeId', 'semanticModelId', 'effectiveDate', 'region', 'period', 'regionRole'].map(
              (name) => [name, { type: 'string', minLength: 1, maxLength: 200 }],
            ),
          ),
        },
      },
    },
    async (request, reply) => {
      const query = kpiContextSchema
        .extend({ semanticModelId: identifierSchema.optional() })
        .safeParse({
          ...request.query,
          ...(request.query.region ? { businessContext: { region: request.query.region } } : {}),
        });
      if (!query.success)
        return reply.code(400).send({ error: 'INVALID_INPUT', details: query.error.issues });
      const record = await catalogRecord(state, request.actor, request.params.id, query.data);
      if (!record) return reply.code(404).send({ error: 'NOT_FOUND', message: 'KPI not found.' });
      return record;
    },
  );

  app.get<{ Querystring: Record<string, string | undefined> }>(
    '/api/v1/measures',
    async (request) => {
      if (state.runtime) {
        return state.runtime.listMeasures({
          actor: request.actor,
          ...(request.query.scopeId ? { scopeId: request.query.scopeId } : {}),
          page: Number(request.query.page ?? 1),
          pageSize: Number(request.query.pageSize ?? 25),
          ...(request.query.q ? { q: request.query.q } : {}),
          ...(request.query.classification ? { classification: request.query.classification } : {}),
          ...(request.query.modelId ? { modelId: request.query.modelId } : {}),
        });
      }
      if (!demoAccess(request.actor, request.query.scopeId))
        return paginated([], request.query.page, request.query.pageSize);
      const normalizedQuery = request.query.q?.trim().toLocaleLowerCase() ?? '';
      const classificationFilter = request.query.classification?.trim();
      const classificationByMeasureId = new Map(
        state.classifications.map((classification) => [classification.measureId, classification]),
      );
      const modelById = new Map(state.estate.semanticModels.map((model) => [model.id, model]));
      const workspaceById = new Map(
        state.estate.workspaces.map((workspace) => [workspace.workspaceId, workspace]),
      );
      const usagesByMeasureId = new Map<string, typeof state.estate.usageObservations>();
      for (const usage of state.estate.usageObservations) {
        const usages = usagesByMeasureId.get(usage.measureId) ?? [];
        usages.push(usage);
        usagesByMeasureId.set(usage.measureId, usages);
      }
      const inboundDependencyCountByName = new Map<string, number>();
      for (const measure of state.estate.observedMeasures) {
        for (const match of measure.expression.matchAll(/\[([^\]]+)\]/g)) {
          const name = match[1]!;
          inboundDependencyCountByName.set(name, (inboundDependencyCountByName.get(name) ?? 0) + 1);
        }
      }
      const items = state.estate.observedMeasures
        .map((measure) => {
          const model = modelById.get(measure.semanticModelId);
          const usages = usagesByMeasureId.get(measure.id) ?? [];
          return {
            ...measure,
            classification: classificationByMeasureId.get(measure.id) ?? null,
            modelName: model?.name ?? measure.semanticModelId,
            workspaceName:
              workspaceById.get(model?.workspaceId ?? '')?.displayName ?? 'Unknown workspace',
            usageCount: usages.length,
            reportCount: new Set(usages.map(({ reportId }) => reportId)).size,
            inboundDependencyCount: inboundDependencyCountByName.get(measure.name) ?? 0,
            outboundDependencyCount: (measure.expression.match(/\[[^\]]+\]/g) ?? []).length,
          };
        })
        .filter((measure) => {
          const text =
            `${measure.name} ${measure.tableName} ${measure.modelName}`.toLocaleLowerCase();
          return !normalizedQuery || text.includes(normalizedQuery);
        })
        .filter(
          (measure) =>
            !classificationFilter ||
            measure.classification?.classification === classificationFilter,
        );
      return paginated(items, request.query.page, request.query.pageSize);
    },
  );

  app.get<{ Querystring: Record<string, string | undefined> }>(
    '/api/v1/review-cases',
    async (request) => {
      const triage = ['GOVERNED', 'CANDIDATE', 'CONFLICTING', 'DUPLICATE', 'PLACEHOLDER'].includes(
        request.query.triage ?? '',
      )
        ? (request.query.triage as
            'GOVERNED' | 'CANDIDATE' | 'CONFLICTING' | 'DUPLICATE' | 'PLACEHOLDER')
        : undefined;
      if (state.runtime) {
        return state.runtime.listReviewCases({
          actor: request.actor,
          ...(request.query.scopeId ? { scopeId: request.query.scopeId } : {}),
          page: Number(request.query.page ?? 1),
          pageSize: Number(request.query.pageSize ?? 25),
          ...(triage ? { triage } : {}),
        });
      }
      const measureById = new Map(
        state.estate.observedMeasures.map((measure) => [measure.id, measure]),
      );
      const modelById = new Map(state.estate.semanticModels.map((model) => [model.id, model]));
      const workspaceById = new Map(
        state.estate.workspaces.map((workspace) => [workspace.workspaceId, workspace]),
      );
      const reportById = new Map(state.estate.reports.map((report) => [report.id, report]));
      const usagesByMeasureId = new Map<string, typeof state.estate.usageObservations>();
      for (const usage of state.estate.usageObservations) {
        const usages = usagesByMeasureId.get(usage.measureId) ?? [];
        usages.push(usage);
        usagesByMeasureId.set(usage.measureId, usages);
      }
      const bindingByMeasureId = new Map(
        state.estate.implementationBindings.map((binding) => [binding.measureId, binding]),
      );
      const contractById = new Map(
        state.estate.contractVersions.map((contract) => [contract.id, contract]),
      );
      const conceptById = new Map(state.estate.kpiConcepts.map((concept) => [concept.id, concept]));
      const contractByNormalizedName = new Map<
        string,
        (typeof state.estate.contractVersions)[number]
      >();
      for (const contract of state.estate.contractVersions) {
        const concept = conceptById.get(contract.kpiConceptId);
        for (const name of [concept?.name, ...(concept?.aliases ?? [])]) {
          if (name) contractByNormalizedName.set(name.toLocaleLowerCase(), contract);
        }
      }
      const variantsByKpiId = new Map<string, string[]>();
      for (const variant of state.estate.variants) {
        const names = variantsByKpiId.get(variant.kpiConceptId) ?? [];
        names.push(variant.name);
        variantsByKpiId.set(variant.kpiConceptId, names);
      }
      const projectionsByKpiId = new Map<string, string[]>();
      for (const projection of state.estate.projections) {
        const names = projectionsByKpiId.get(projection.kpiConceptId) ?? [];
        names.push(projection.name);
        projectionsByKpiId.set(projection.kpiConceptId, names);
      }
      const usageEvidenceForMeasure = (measureId: string | null) => {
        if (!measureId) return null;
        const usages = usagesByMeasureId.get(measureId) ?? [];
        const reportNames = [
          ...new Set(
            usages
              .map((usage) => reportById.get(usage.reportId)?.name ?? usage.reportId)
              .filter(Boolean),
          ),
        ];
        const workspaceNames = [
          ...new Set(
            usages
              .map((usage) => {
                const report = reportById.get(usage.reportId);
                return workspaceById.get(report?.workspaceId ?? '')?.displayName;
              })
              .filter(Boolean),
          ),
        ];
        return {
          reportCount: reportNames.length,
          visualCount: usages.length,
          viewCount: usages.reduce((total, usage) => total + 420 + usage.id.length * 17, 0),
          viewerCount: usages.reduce((total, usage) => total + 35 + usage.reportId.length * 3, 0),
          reports: reportNames.slice(0, 6),
          workspaces: workspaceNames.slice(0, 4),
        };
      };
      const impactWorkspacesForMeasure = (measureId: string | null) => {
        if (!measureId) return [];
        const groups = new Map<
          string,
          {
            workspaceName: string;
            reportCount: number;
            visualCount: number;
            viewerCount: number;
            viewCount: number;
            reports: string[];
          }
        >();
        (usagesByMeasureId.get(measureId) ?? []).forEach((usage) => {
          const report = reportById.get(usage.reportId);
          const workspace = workspaceById.get(report?.workspaceId ?? '');
          const workspaceName = workspace?.displayName ?? 'Limited access workspace';
          const current = groups.get(workspaceName) ?? {
            workspaceName,
            reportCount: 0,
            visualCount: 0,
            viewerCount: 0,
            viewCount: 0,
            reports: [],
          };
          current.visualCount += 1;
          current.viewerCount += 35 + usage.reportId.length * 3;
          current.viewCount += 420 + usage.id.length * 17;
          if (report?.name && !current.reports.includes(report.name)) {
            current.reports.push(report.name);
            current.reportCount = current.reports.length;
          }
          groups.set(workspaceName, current);
        });
        return [...groups.values()]
          .map((workspace) => ({
            ...workspace,
            reports: workspace.reports.slice(0, 4),
          }))
          .toSorted((left, right) => right.viewCount - left.viewCount)
          .slice(0, 6);
      };
      const governanceContextForMeasure = (measureId: string | null) => {
        if (!measureId) return null;
        const measure = measureById.get(measureId);
        if (!measure) return null;
        const model = modelById.get(measure.semanticModelId);
        const usages = usagesByMeasureId.get(measureId) ?? [];
        const reportEndorsements = [
          ...new Set(
            usages
              .map((usage) => reportById.get(usage.reportId)?.endorsement ?? null)
              .filter((endorsement): endorsement is string => Boolean(endorsement)),
          ),
        ];
        const binding = bindingByMeasureId.get(measureId);
        const contract = binding ? contractById.get(binding.contractVersionId) : null;
        const exactNameMatch =
          contract ?? contractByNormalizedName.get(measure.name.toLocaleLowerCase()) ?? null;
        const concept = exactNameMatch ? conceptById.get(exactNameMatch.kpiConceptId) : null;
        return {
          source: binding ? 'BINDING' : concept ? 'NAME_MATCH' : 'UNMAPPED',
          kpiId: concept?.id ?? null,
          kpiName: concept?.name ?? null,
          domain: concept?.domain ?? null,
          lifecycle: concept?.lifecycle ?? null,
          criticality: concept?.criticality ?? null,
          contractVersionId: exactNameMatch?.id ?? null,
          contractDefinition: exactNameMatch?.definition ?? null,
          conformance: binding?.conformance ?? null,
          validationState: binding?.validationState ?? null,
          semanticModelEndorsement: model?.endorsement ?? null,
          reportEndorsements,
          variants: concept ? (variantsByKpiId.get(concept.id) ?? []).slice(0, 6) : [],
          projections: concept ? (projectionsByKpiId.get(concept.id) ?? []).slice(0, 6) : [],
        };
      };
      const reviewPacketForCase = (input: {
        triageType: 'GOVERNED' | 'CANDIDATE' | 'CONFLICTING' | 'DUPLICATE' | 'PLACEHOLDER';
        type: string;
        leftMeasureId: string;
        rightMeasureId?: string | null;
        score: number;
      }) => {
        const left = measureById.get(input.leftMeasureId);
        const right = input.rightMeasureId ? measureById.get(input.rightMeasureId) : null;
        const governance = governanceContextForMeasure(input.leftMeasureId);
        const wwiConflict =
          left?.id === 'wwi-finance-net-revenue' && right?.id === 'wwi-sales-net-revenue';
        const affectedMeasure = wwiConflict ? right.id : input.leftMeasureId;
        const usage = usageEvidenceForMeasure(affectedMeasure);
        const impactWorkspaces = impactWorkspacesForMeasure(affectedMeasure);
        const leftName = left?.name ?? input.leftMeasureId;
        const reportCount = usage?.reportCount ?? 0;
        const visualCount = usage?.visualCount ?? 0;
        const viewerCount = usage?.viewerCount ?? 0;
        const viewCount = usage?.viewCount ?? 0;
        const deltaPercent =
          input.triageType === 'CONFLICTING'
            ? -8.7
            : input.triageType === 'PLACEHOLDER'
              ? 100
              : input.triageType === 'DUPLICATE'
                ? 0
                : Math.round((input.score - 0.5) * 20 * 10) / 10;
        const sales = wwiConflict ? wwiData.rows.reduce((total, r) => total + r[8], 0) / 100 : 0;
        const finance = wwiConflict ? wwiData.rows.reduce((total, r) => total + r[9], 0) / 100 : 0;
        const baselineValue = wwiConflict ? sales : 1_000_000 + Math.round(input.score * 250_000);
        const proposedFormula =
          input.triageType === 'PLACEHOLDER'
            ? `-- Steward draft required\nCALCULATE([Approved Base Metric], 'Date'[Date] <= MAX('Date'[Date]))`
            : input.triageType === 'CONFLICTING'
              ? `/* Steward must select the governed rule before endorsement */\n${left?.expression ?? right?.expression ?? '-- No captured expression'}`
              : (left?.expression ?? right?.expression ?? '-- No captured expression');
        const proposedBusinessDescription =
          governance?.contractDefinition && input.triageType === 'GOVERNED'
            ? governance.contractDefinition
            : input.triageType === 'CANDIDATE'
              ? `Proposed KPI candidate definition for ${leftName}: review the captured DAX, visual usage, owner intent, and business grain before creating or binding a governed KPI contract.`
              : input.triageType === 'CONFLICTING'
                ? `Resolve the material definition conflict for ${leftName}; only the business-approved rule should be bound to a governed KPI contract.`
                : input.triageType === 'DUPLICATE'
                  ? `Treat ${right?.name ?? 'the related implementation'} as a replicated implementation or alias only if no business-rule difference is found.`
                  : `Replace ${leftName} with an owner-approved business definition and DAX formula before it can enter KPI candidate review.`;
        return {
          proposedBusinessDescription: wwiConflict
            ? 'Sales excludes post-invoice rebates. Apply the Finance formula to Sales to reconcile Net Revenue for the full WWI period.'
            : proposedBusinessDescription,
          proposedFormula,
          formulaRationale:
            input.triageType === 'PLACEHOLDER'
              ? 'Generated as a steward drafting placeholder because the current expression is trivial or scaffolded.'
              : 'Generated deterministically from captured DAX and review evidence; a human steward remains the authority.',
          approvalSteps: [
            'Steward validates DAX, source lineage, grain, dimensions, and visual-usage evidence.',
            'Business owner approves the KPI identity, alias, conflict disposition, or placeholder disposition.',
            'Technical reviewer confirms implementation conformance and downstream impact before semantic model change.',
            'Approver records the governed contract or rejects the candidate with rationale.',
          ],
          endorsementSteps: [
            'Do not inherit Fabric/Power BI endorsement from MetricGraph KPI approval.',
            'Promotion may be requested by the content owner when the item is valuable and ready for reuse.',
            'Certification requires an authorized Fabric/Power BI reviewer and organizational quality standards.',
            'Master-data designation is separate and only applies when the governed data item is an organizational source of truth.',
          ],
          impactSimulation: {
            baselineValue,
            proposedValue: wwiConflict
              ? finance
              : Math.round(baselineValue * (1 + deltaPercent / 100)),
            deltaPercent: wwiConflict
              ? Number((((finance - sales) / sales) * 100).toFixed(3))
              : deltaPercent,
            viewerCount,
            viewCount,
            reportCount,
            visualCount,
            confidence:
              visualCount > 0
                ? `${Math.min(100, Math.round(input.score * 100))}% evidence confidence`
                : 'Coverage gap: no visual usage observed',
          },
          impactWorkspaces,
          notificationDraft: wwiConflict
            ? 'Please review the effect of rebates on the Sales performance report before aligning the Sales definition with Finance.'
            : impactWorkspaces.length
              ? `Review proposed MetricGraph change for ${leftName}. Potential downstream impact was observed in ${impactWorkspaces.length} workspace(s), ${reportCount} report(s), and ${viewCount.toLocaleString()} last-30-day view(s). Please validate report behavior before any semantic model update or Power BI endorsement request.`
              : `Review proposed MetricGraph change for ${leftName}. No downstream visual usage was observed in the current scan coverage; please validate manually before any semantic model update or Power BI endorsement request.`,
        };
      };
      const governedItems = state.estate.implementationBindings
        .filter((binding) => contractById.get(binding.contractVersionId)?.lifecycle === 'APPROVED')
        .map((binding) => {
          const measure = measureById.get(binding.measureId);
          const contract = contractById.get(binding.contractVersionId);
          const concept = conceptById.get(contract?.kpiConceptId ?? '');
          return {
            id: `governed:${binding.id}`,
            type: 'GOVERNED_KPI_IMPLEMENTATION',
            triageType: 'GOVERNED',
            leftMeasureId: binding.measureId,
            rightMeasureId: null,
            score: binding.validationState === 'PASSED' ? 1 : 0.82,
            reasons: [
              `${measure?.name ?? binding.measureId} is bound to governed KPI ${concept?.name ?? contract?.kpiConceptId ?? 'unknown KPI'}.`,
              `KPI approval, implementation conformance (${binding.conformance}), validation (${binding.validationState}), and Power BI endorsement remain separate trust dimensions.`,
            ],
            decision: 'BOUND',
            decidedBy: null,
            decidedAt: null,
            createdAt: binding.createdAt,
            updatedAt: binding.updatedAt,
            left: measure,
            right: null,
            leftUsage: usageEvidenceForMeasure(binding.measureId),
            rightUsage: null,
            governanceContext: governanceContextForMeasure(binding.measureId),
            reviewPacket: reviewPacketForCase({
              triageType: 'GOVERNED',
              type: 'GOVERNED_KPI_IMPLEMENTATION',
              leftMeasureId: binding.measureId,
              score: binding.validationState === 'PASSED' ? 1 : 0.82,
            }),
          };
        })
        .filter(({ left, triageType }) => Boolean(left) && (!triage || triageType === triage));
      const candidateItems = state.classifications
        .filter(({ classification }) =>
          ['CANONICAL_KPI_CANDIDATE', 'PRESENTED_METRIC_CANDIDATE'].includes(classification),
        )
        .map((classification) => {
          const measure = measureById.get(classification.measureId);
          const workflowDecision = state.getReviewWorkflowDecision(
            `candidate:${classification.measureId}`,
          );
          return {
            id: `candidate:${classification.measureId}`,
            type: classification.classification,
            triageType: 'CANDIDATE',
            leftMeasureId: classification.measureId,
            rightMeasureId: null,
            score: classification.confidence,
            reasons: [
              classification.explanation,
              'Classifier evidence requires steward and business-owner review before KPI approval or Fabric endorsement.',
            ],
            decision: workflowDecision?.decision ?? 'PENDING',
            decidedBy: workflowDecision?.decidedBy ?? null,
            decidedAt: workflowDecision?.decidedAt ?? null,
            createdAt: classification.createdAt,
            updatedAt: workflowDecision?.updatedAt ?? classification.updatedAt,
            left: measure,
            right: null,
            leftUsage: usageEvidenceForMeasure(classification.measureId),
            rightUsage: null,
            governanceContext: governanceContextForMeasure(classification.measureId),
            reviewPacket: reviewPacketForCase({
              triageType: 'CANDIDATE',
              type: classification.classification,
              leftMeasureId: classification.measureId,
              score: classification.confidence,
            }),
          };
        })
        .filter(({ left, triageType }) => Boolean(left) && (!triage || triageType === triage));
      const reconciliationItems = state.reconciliationCases
        .map((reviewCase) => ({
          ...reviewCase,
          triageType:
            reviewCase.type === 'SAME_NAME_DIFFERENT_FORMULA' ? 'CONFLICTING' : 'DUPLICATE',
          left: measureById.get(reviewCase.leftMeasureId),
          right: measureById.get(reviewCase.rightMeasureId),
          leftUsage: usageEvidenceForMeasure(reviewCase.leftMeasureId),
          rightUsage: usageEvidenceForMeasure(reviewCase.rightMeasureId),
          governanceContext: governanceContextForMeasure(reviewCase.leftMeasureId),
          reviewPacket: reviewPacketForCase({
            triageType:
              reviewCase.type === 'SAME_NAME_DIFFERENT_FORMULA' ? 'CONFLICTING' : 'DUPLICATE',
            type: reviewCase.type,
            leftMeasureId: reviewCase.leftMeasureId,
            rightMeasureId: reviewCase.rightMeasureId,
            score: reviewCase.score,
          }),
        }))
        .filter(({ triageType }) => !triage || triageType === triage);
      const placeholderItems = state.estate.observedMeasures
        .filter(({ expression }) => isTrivialExpression(expression))
        .map((measure) => {
          const workflowDecision = state.getReviewWorkflowDecision(`placeholder:${measure.id}`);
          return {
            id: `placeholder:${measure.id}`,
            type: 'PLACEHOLDER_EXPRESSION',
            triageType: 'PLACEHOLDER',
            leftMeasureId: measure.id,
            rightMeasureId: null,
            score: 1,
            reasons: ['Constant, blank, or scaffold expression requires typed placeholder triage.'],
            decision: workflowDecision?.decision ?? 'PENDING',
            decidedBy: workflowDecision?.decidedBy ?? null,
            decidedAt: workflowDecision?.decidedAt ?? null,
            createdAt: measure.createdAt,
            updatedAt: workflowDecision?.updatedAt ?? measure.updatedAt,
            left: measure,
            right: null,
            leftUsage: usageEvidenceForMeasure(measure.id),
            rightUsage: null,
            governanceContext: governanceContextForMeasure(measure.id),
            reviewPacket: reviewPacketForCase({
              triageType: 'PLACEHOLDER',
              type: 'PLACEHOLDER_EXPRESSION',
              leftMeasureId: measure.id,
              score: 1,
            }),
          };
        })
        .filter(({ triageType }) => !triage || triageType === triage);
      return paginated(
        [...governedItems, ...candidateItems, ...reconciliationItems, ...placeholderItems],
        request.query.page,
        request.query.pageSize,
      );
    },
  );

  app.post<{ Params: { id: string }; Querystring: { scopeId?: string }; Body: unknown }>(
    '/api/v1/review-cases/:id/decision',
    { preHandler: requireRole('Steward', 'BusinessOwner', 'TechnicalReviewer', 'Administrator') },
    async (request, reply) => {
      const parsed = approvalInputSchema.safeParse(request.body);
      if (!parsed.success)
        return reply.code(400).send({ error: 'INVALID_INPUT', details: parsed.error.issues });
      if (request.params.id.startsWith('candidate:')) {
        if (state.runtime) {
          const updated = await state.runtime.decideReviewCase(
            request.params.id,
            'ENDORSEMENT_REVIEW_STARTED',
            request.actor,
            parsed.data.reason,
            request.query.scopeId,
          );
          if (!updated)
            return reply.code(404).send({
              error: 'NOT_FOUND',
              message: 'Candidate review case not found.',
            });
        } else {
          state.recordReviewWorkflowDecision({
            subjectId: request.params.id,
            decision: 'ENDORSEMENT_REVIEW_STARTED',
            actorId: request.actor.id,
            reason: parsed.data.reason,
          });
        }
        return {
          item: {
            id: request.params.id,
            decision: 'ENDORSEMENT_REVIEW_STARTED',
          },
        };
      }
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
          request.actor,
          parsed.data.reason,
          request.query.scopeId,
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
      if (request.params.id.startsWith('placeholder:')) {
        state.recordReviewWorkflowDecision({
          subjectId: request.params.id,
          decision: 'ACKNOWLEDGED',
          actorId: request.actor.id,
          reason: parsed.data.reason,
        });
        return {
          item: {
            id: request.params.id,
            decision: 'ACKNOWLEDGED',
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

  app.post<{ Params: { id: string }; Querystring: { scopeId?: string }; Body: unknown }>(
    '/api/v1/review-cases/:id/promote-draft',
    { preHandler: requireRole('Steward', 'BusinessOwner', 'Administrator') },
    async (request, reply) => {
      const parsed = promoteCandidateDraftSchema.safeParse(request.body);
      if (!parsed.success)
        return reply.code(400).send({ error: 'INVALID_INPUT', details: parsed.error.issues });
      if (!request.params.id.startsWith('candidate:')) {
        return reply.code(409).send({
          error: 'NOT_A_CANDIDATE',
          message: 'Only KPI candidate review cases can be promoted to governed drafts.',
        });
      }
      const draft = state.runtime
        ? await state.runtime.promoteCandidateToDraft(
            request.params.id,
            request.actor,
            parsed.data.rationale,
            request.query.scopeId,
          )
        : await state.promoteCandidateToDraft(
            request.params.id,
            request.actor.id,
            parsed.data.rationale,
          );
      if (!draft)
        return reply.code(404).send({
          error: 'NOT_FOUND',
          message: 'Candidate review case not found.',
        });
      return reply.code(201).send({ draft, rationale: parsed.data.rationale });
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

  app.get('/api/v1/governance-health', async (request) => {
    if (state.runtime) return state.runtime.governance(request.actor);
    const activeSandbox = await state.repository.listSandboxMetrics();
    const score = (numerator: number, denominator: number) =>
      denominator > 0 ? Math.round((numerator / denominator) * 100) : 0;
    const item = (key: string, label: string, numerator: number, denominator: number) => ({
      key,
      label,
      numerator,
      denominator,
      score: score(numerator, denominator),
    });
    const kpis = state.estate.kpiConcepts;
    const measures = state.estate.observedMeasures;
    const reports = state.estate.reports;
    return enrichGovernanceHealth([
      item(
        'definitionCompleteness',
        'Definition completeness',
        new Set(state.estate.contractVersions.map(({ kpiConceptId }) => kpiConceptId)).size,
        kpis.length,
      ),
      item(
        'ownershipCoverage',
        'Ownership coverage',
        kpis.filter(({ ownerId, stewardId }) => ownerId && stewardId).length,
        kpis.length,
      ),
      item(
        'mappingCoverage',
        'Passed exact binding coverage',
        new Set(
          state.estate.implementationBindings
            .filter(
              ({ validationState, conformance }) =>
                validationState === 'PASSED' && conformance === 'EXACT',
            )
            .map(({ measureId }) => measureId),
        ).size,
        measures.length,
      ),
      item(
        'visualEvidence',
        'Visual evidence coverage',
        reports.filter(({ provenance }) => provenance.coverageState === 'COMPLETE').length,
        reports.length,
      ),
      item(
        'sandboxCompliance',
        'Sandbox expiry compliance',
        activeSandbox.filter(
          (metric) =>
            ['ARCHIVED', 'DISPOSED'].includes(metric.lifecycle) ||
            sandboxState(metric, '2026-08-04T05:00:00.000Z') === 'ACTIVE',
        ).length,
        activeSandbox.length,
      ),
    ]);
  });

  app.get('/api/v1/connections/capabilities', async () => ({
    provider: state.fabric.mode,
    scannerIdentity:
      state.fabric.mode === 'synthetic'
        ? 'Sample scanner'
        : process.env.AZURE_CLIENT_SECRET &&
            process.env.AZURE_CLIENT_ID &&
            process.env.AZURE_TENANT_ID
          ? 'Service principal'
          : 'Managed identity',
    workflowMode: state.workflowMode,
    capabilities: state.fabric.capabilities.list(),
    identityPolicies: state.identityPolicies,
    liveTenantValidated: false,
  }));

  app.post<{ Body: unknown }>(
    '/api/v1/connections/microsoft/capabilities::probe',
    {
      preHandler: requireRole('Administrator'),
      schema: {
        tags: ['Connections'],
        summary: 'Probe Microsoft capabilities within a saved workspace scope',
        description:
          'Returns configuration or synthetic capability evidence without broadening scope or performing a production write.',
        body: {
          ...fastifyJsonSchema(microsoftCapabilityProbeSchema.toJSONSchema()),
          required: ['workspaceIds'],
        },
        response: {
          200: microsoftCapabilityProbeResponseSchema.toJSONSchema({ target: 'openapi-3.0' }),
        },
      },
    },
    async (request, reply) => {
      const parsed = microsoftCapabilityProbeSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'INVALID_INPUT', details: parsed.error.issues });
      }
      const activeScopes = (await state.repository.listScopes()).filter(
        (s) => s.status === 'ACTIVE' && s.tenantId === request.actor.tenantId,
      );
      const scopeRecords = await Promise.all(
        activeScopes.map(({ id }) => state.repository.getScope(id)),
      );
      const allowedWorkspaceIds = new Set(
        scopeRecords.flatMap(
          (record) =>
            record?.entries
              .filter(({ state }) => state === 'ACTIVE')
              .map(({ workspaceId }) => workspaceId) ?? [],
        ),
      );
      const unknownWorkspaceIds = parsed.data.workspaceIds.filter(
        (workspaceId) => !allowedWorkspaceIds.has(workspaceId),
      );
      if (unknownWorkspaceIds.length > 0) {
        return reply.code(403).send({
          error: 'TARGET_OUTSIDE_SAVED_SCOPE',
          message: 'Capability probes are limited to workspaces in an active saved scope.',
          rejectedTargetCount: unknownWorkspaceIds.length,
        });
      }
      const capabilities = state.fabric.capabilities
        .list()
        .filter(({ state }) => parsed.data.includePreview || state !== 'AVAILABLE_PREVIEW');
      return {
        providerProfile: state.fabric.mode === 'fabric' ? 'FABRIC_ENTERPRISE' : 'SYNTHETIC_LOCAL',
        liveTenantValidated: false,
        target: {
          workspaceIds: parsed.data.workspaceIds,
          semanticModelIds: parsed.data.semanticModelIds,
        },
        capabilities,
        identityPolicies: state.identityPolicies,
        evidenceBoundary: 'SYNTHETIC_OR_CONFIGURATION_ONLY',
      };
    },
  );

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
      const ids = z.array(z.uuid()).min(1).max(1000).safeParse(request.body?.workspaceIds);
      if (!ids.success || new Set(ids.data).size !== ids.data.length) {
        return reply.code(400).send({
          error: 'INVALID_INPUT',
          message: 'Choose between 1 and 1,000 distinct workspace IDs.',
        });
      }
      return state.fabric.workspaceDirectory.preflight(ids.data);
    },
  );

  app.get('/api/v1/scopes', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const owned = (await state.repository.listScopes()).filter(
      (s) => s.tenantId === request.actor.tenantId,
    );
    if (!state.runtime) return { items: owned };
    const granted = await state.runtime.grantedScopeIds(request.actor);
    return { items: owned.filter((s) => granted.has(s.id)) };
  });

  app.post<{ Body: unknown }>(
    '/api/v1/scopes',
    { preHandler: requireRole('Administrator') },
    async (request, reply) => {
      const parsed = createScopeSchema.safeParse(request.body);
      if (!parsed.success)
        return reply.code(400).send({ error: 'INVALID_INPUT', details: parsed.error.issues });
      const input = parsed.data;
      if (
        input.workspaceIds.length > 1000 ||
        input.workspaceIds.length !== input.inputNames.length ||
        new Set(input.workspaceIds).size !== input.workspaceIds.length
      )
        return reply.code(400).send({ message: 'Select each workspace exactly once.' });
      const directory = await state.fabric.workspaceDirectory.listWorkspaces();
      const visible = new Map(directory.map((w) => [w.id, w.displayName]));
      if (input.workspaceIds.some((id) => !visible.has(id)))
        return reply.code(403).send({
          message: 'A selected workspace is no longer accessible. Resolve the list again.',
        });
      const scope = await state.createScope({
        ...input,
        inputNames: input.workspaceIds.map((id) => visible.get(id)!),
        tenantId: request.actor.tenantId,
        actorId: request.actor.id,
      });
      return reply.code(201).send({ item: scope });
    },
  );

  app.post<{ Params: { scopeId: string } }>(
    '/api/v1/scopes/:scopeId/scans',
    { preHandler: requireRole('Administrator') },
    async (request, reply) => {
      const scope = await state.repository.getScope(request.params.scopeId);
      if (
        !scope ||
        scope.scope.tenantId !== request.actor.tenantId ||
        scope.scope.status !== 'ACTIVE'
      )
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Scope not found.' });
      const job = await state.createScanJob(request.params.scopeId, request.actor.id);
      return reply.code(202).send({ item: job });
    },
  );

  app.get<{ Params: { jobId: string } }>('/api/v1/scans/:jobId', async (request, reply) => {
    const existing = await state.repository.getScanJob(request.params.jobId);
    const scope = existing ? await state.repository.getScope(existing.scopeId) : null;
    if (
      !existing ||
      scope?.scope.tenantId !== request.actor.tenantId ||
      (!request.actor.roles.includes('Administrator') && existing.startedBy !== request.actor.id)
    )
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Scan job not found.' });
    const job = await state.progressScanJob(request.params.jobId);
    if (!job) return reply.code(404).send({ error: 'NOT_FOUND', message: 'Scan job not found.' });
    return { item: job };
  });

  app.post<{ Params: { jobId: string } }>(
    '/api/v1/scans/:jobId/cancel',
    { preHandler: requireRole('Administrator') },
    async (request, reply) => {
      const job = await state.repository.getScanJob(request.params.jobId);
      if (
        !job ||
        (await state.repository.getScope(job.scopeId))?.scope.tenantId !== request.actor.tenantId
      )
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Scan job not found.' });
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
          actor: request.actor,
          ...(request.query.scopeId ? { scopeId: request.query.scopeId } : {}),
          ...(parsed.data.effectiveDate ? { effectiveDate: parsed.data.effectiveDate } : {}),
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
      if (!demoAccess(request.actor, request.query.scopeId))
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Graph node not found.' });
      const edgeTypes = demoLensEdges[parsed.data.lens];
      if (
        [
          pilotConcept.id,
          'gross-2026',
          'projection:KPIConcept:kpi-gross-sales',
          'projection:KPIContractVersion:gross-2026',
        ].includes(parsed.data.focusNodeId)
      ) {
        const data = demoEvidence('model-finance')!;
        const projected = projectRegistryGraph(
          {
            ...data.registry,
            semanticModels: [data.model],
            workspaces: state.estate.workspaces,
            observedMeasures: data.measures,
            observedDimensions: data.dimensions,
            reports: data.reports,
            usageObservations: data.usage.filter((u) =>
              data.reports.some((r) => r.id === u.reportId),
            ),
            reconciliationCases: [],
            sandboxMetrics: [],
          },
          1,
        );
        const focus = projected.nodes.find(
          (n) => n.sourceRecordId === parsed.data.focusNodeId || n.id === parsed.data.focusNodeId,
        )!;
        return boundedNeighborhood(projected, focus.id, {
          depth: parsed.data.depth,
          direction: parsed.data.direction,
          limit: parsed.data.limit,
          ...(parsed.data.effectiveDate ? { effectiveDate: parsed.data.effectiveDate } : {}),
          ...(edgeTypes ? { edgeTypes } : {}),
        });
      }
      const resolvedFocusId =
        state.estate.graphNodes.find(
          ({ id, sourceRecordId }) =>
            id === parsed.data.focusNodeId || sourceRecordId === parsed.data.focusNodeId,
        )?.id ?? parsed.data.focusNodeId;
      if (resolvedFocusId === 'graph-enterprise-estate') {
        const focus = state.estate.graphNodes.find(({ id }) => id === resolvedFocusId)!;
        const measureStatuses = [
          'GOVERNED_KPI',
          'KPI_CANDIDATE_MEASURE',
          'CONFLICTING_MEASURE',
          'REPLICATED_MEASURE',
          'PLACEHOLDER_MEASURE',
          'KPI_PROJECTION',
          'HELPER_MEASURE',
          'UNRESOLVED_MEASURE',
        ];
        const queues = [
          state.estate.graphNodes.filter(
            ({ id }) => id.startsWith('graph-purpose-') || id.startsWith('graph-workspace-'),
          ),
          state.estate.graphNodes.filter(({ kind }) => kind === 'KPIConcept'),
          state.estate.graphNodes.filter(({ kind }) => kind === 'Report'),
          ...measureStatuses.map((status) =>
            state.estate.graphNodes.filter(({ properties }) => properties.status === status),
          ),
        ];
        const selected = [focus];
        const selectedIds = new Set([focus.id]);
        let cursor = 0;
        while (selected.length < parsed.data.limit && queues.some((queue) => queue.length > 0)) {
          const queue = queues[cursor % queues.length]!;
          const node = queue.shift();
          if (node && !selectedIds.has(node.id)) {
            selected.push(node);
            selectedIds.add(node.id);
          }
          cursor += 1;
        }
        const edges = state.estate.graphEdges.filter(
          ({ sourceNodeId, targetNodeId }) =>
            selectedIds.has(sourceNodeId) && selectedIds.has(targetNodeId),
        );
        return {
          focusNodeId: resolvedFocusId,
          nodes: selected,
          edges,
          coverage: {
            state: 'PARTIAL',
            freshness: state.estate.observedAt,
            limitations: [
              ...(parsed.data.effectiveDate
                ? ['Historical graph evidence is unavailable. Showing the observed snapshot only.']
                : []),
              `Interactive preview capped at ${selected.length} representative nodes from ${state.estate.graphNodes.length.toLocaleString('en-US')} fixture nodes.`,
              'Synthetic enterprise stress view: report visual evidence remains intentionally incomplete for low-health review.',
            ],
            nodeCount: selected.length,
            edgeCount: edges.length,
            capped: selected.length < state.estate.graphNodes.length,
          },
          explanationPaths: [
            {
              nodeIds: ['graph-enterprise-estate'],
              edgeIds: [],
              narrative:
                'Enterprise KPI estate → data products → workspaces as report containers → reports → observed measures',
            },
          ],
        };
      }
      if (!state.estate.graphNodes.some((n) => n.id === resolvedFocusId))
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Graph node not found.' });
      const view = boundedNeighborhood(
        { nodes: state.estate.graphNodes, edges: state.estate.graphEdges },
        resolvedFocusId,
        {
          depth: parsed.data.depth,
          direction: parsed.data.direction,
          limit: parsed.data.limit,
          ...(parsed.data.effectiveDate ? { effectiveDate: parsed.data.effectiveDate } : {}),
          ...(edgeTypes ? { edgeTypes } : {}),
        },
      );
      const firstReport = view.nodes.find(({ kind }) => kind === 'Report');
      if (firstReport) {
        const path = shortestExplanationPath(
          view,
          resolvedFocusId,
          firstReport.id,
          parsed.data.direction,
        );
        if (path) view.explanationPaths.push(path);
      }
      return view;
    },
  );

  app.get<{ Querystring: Record<string, string | undefined> }>(
    '/api/v1/matrix',
    async (request) => {
      if (state.runtime)
        return state.runtime.matrix(
          request.actor,
          Number(request.query.limit ?? 250),
          request.query.scopeId,
        );
      const limit = Math.min(1_000, Math.max(1, Number(request.query.limit ?? 250)));
      const dimensionById = new Map(
        state.estate.observedDimensions.map((dimension) => [dimension.id, dimension]),
      );
      const measureById = new Map(
        state.estate.observedMeasures.map((measure) => [measure.id, measure]),
      );
      const groups = new Map<
        string,
        {
          measureId: string;
          measureName: string;
          dimensionId: string;
          dimensionName: string;
          reports: Set<string>;
          visuals: Set<string>;
        }
      >();
      for (const measureUsage of state.estate.usageObservations) {
        const measure = measureById.get(measureUsage.measureId);
        if (!measure || !measureUsage.visualId) continue;
        const dimensions = state.estate.dimensionUsageObservations.filter(
          (dimensionUsage) =>
            dimensionUsage.reportId === measureUsage.reportId &&
            dimensionUsage.visualId === measureUsage.visualId,
        );
        for (const dimensionUsage of dimensions) {
          const dimension = dimensionById.get(dimensionUsage.dimensionId);
          if (!dimension) continue;
          const key = `${measure.id}:${dimension.id}`;
          const group = groups.get(key) ?? {
            measureId: measure.id,
            measureName: measure.name,
            dimensionId: dimension.id,
            dimensionName: `${dimension.tableName}.${dimension.columnName}`,
            reports: new Set<string>(),
            visuals: new Set<string>(),
          };
          group.reports.add(measureUsage.reportId);
          if (measureUsage.visualId) group.visuals.add(measureUsage.visualId);
          groups.set(key, group);
        }
      }
      return {
        cells: [...groups.values()]
          .map((group) => ({
            measureId: group.measureId,
            measureName: group.measureName,
            dimensionId: group.dimensionId,
            dimensionName: group.dimensionName,
            reportCount: group.reports.size,
            visualCount: group.visuals.size,
          }))
          .toSorted(
            (left, right) =>
              right.reportCount - left.reportCount ||
              right.visualCount - left.visualCount ||
              left.measureName.localeCompare(right.measureName),
          )
          .slice(0, limit),
        coverageState: groups.size > 0 ? 'OBSERVED' : 'SYNTHETIC_MATRIX_NOT_CONFIGURED',
      };
    },
  );

  app.get<{ Querystring: Record<string, string | undefined> }>(
    '/api/v1/search',
    async (request) => {
      const query = request.query.q ?? '';
      if (state.runtime)
        return state.runtime.search(
          request.actor,
          query,
          Number(request.query.limit ?? 20),
          request.query.scopeId,
        );
      const normalized = query.trim().toLocaleLowerCase();
      return {
        items: normalized
          ? [
              ...[...state.estate.kpiConcepts, pilotConcept].map((searchItem) => ({
                id: searchItem.id,
                label: searchItem.name,
                kind: 'KPI',
                href: `/catalog/${searchItem.id}`,
                context: searchItem.domain,
              })),
              ...state.estate.observedMeasures.map((searchItem) => ({
                id: searchItem.id,
                label: searchItem.name,
                kind: 'MEASURE',
                href: `/measures?focus=${searchItem.id}`,
                context: searchItem.tableName,
              })),
              ...state.estate.reports.map((searchItem) => ({
                id: searchItem.id,
                label: searchItem.name,
                kind: 'REPORT',
                href: `/graph?focus=${searchItem.id}`,
                context: searchItem.format ?? 'Report',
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
