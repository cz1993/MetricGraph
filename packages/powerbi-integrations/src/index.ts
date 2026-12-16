import { resolveGovernedKpi, unavailableDecision, type ModelEvidence } from '@metricgraph/domain';
import type {
  ObservedMeasure,
  ReportDesignPlan,
  ReportDesignRequestInput,
  ReportDesignVisualPlan,
} from '@metricgraph/contracts';

export {
  createPbirArtifact,
  PbirSchemaValidationError,
  validatePbirFilesAgainstOfficialSchemas,
  type CreatePbirArtifactOptions,
  type PbirArtifactContext,
} from './pbir.js';

type PlanningEvidence = NonNullable<ReportDesignRequestInput['integrationEvidence']>;
type PlanningDriftEvidence = NonNullable<PlanningEvidence['schemaDrift']>[number];
export type ReportPlanningContext = ModelEvidence;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Converts the three upstream projects' native JSON field names to MetricGraph's bounded contract.
 * Validation deliberately happens after this lossless key normalization.
 */
export function normalizeReportDesignRequest(value: unknown): unknown {
  const request = record(value);
  if (!request) return value;
  const rawEvidence = record(request.integrationEvidence);
  if (!rawEvidence) return value;
  const rawAudit = Array.isArray(rawEvidence.pbiAudit)
    ? rawEvidence.pbiAudit.map((item: unknown) => item)
    : undefined;
  const rawDrift = Array.isArray(rawEvidence.schemaDrift)
    ? rawEvidence.schemaDrift.map((item: unknown) => item)
    : undefined;
  return {
    ...request,
    integrationEvidence: {
      ...rawEvidence,
      ...(rawAudit
        ? {
            pbiAudit: rawAudit.map((item) => {
              const source = record(item);
              if (!source) return item;
              return {
                ...source,
                callsOthers: source.callsOthers ?? source.calls_others,
              };
            }),
          }
        : {}),
      ...(rawDrift
        ? {
            schemaDrift: rawDrift.map((item) => {
              const source = record(item);
              if (!source) return item;
              return {
                ...source,
                driftType: source.driftType ?? source.drift_type,
                oldValue: source.oldValue ?? source.old,
                newValue: source.newValue ?? source.new,
                downstreamImpact: source.downstreamImpact ?? source.downstream_impact,
              };
            }),
          }
        : {}),
    },
  };
}

function normalizeName(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function criticalDrifts(evidence: PlanningEvidence | undefined): PlanningDriftEvidence[] {
  return (evidence?.schemaDrift ?? []).filter(({ severity }) => severity === 'critical');
}

function driftTouchesMeasure(measure: ObservedMeasure, drift: PlanningDriftEvidence): boolean {
  const searchable = normalizeName(
    `${drift.layer} ${drift.table} ${drift.column ?? ''} ${drift.downstreamImpact.join(' ')}`,
  );
  return (
    searchable.includes(normalizeName(measure.tableName)) ||
    searchable.includes(normalizeName(measure.name)) ||
    (drift.column
      ? measure.expression.toLocaleLowerCase().includes(`[${drift.column.toLocaleLowerCase()}]`)
      : false)
  );
}

function visual(input: Omit<ReportDesignVisualPlan, 'id'>, index: number): ReportDesignVisualPlan {
  return { id: `visual-${index}`, ...input };
}

function planTitle(description: string, modelName: string): string {
  const cleaned = description
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.!?].*$/, '');
  const candidate = cleaned.length <= 72 ? cleaned : `${cleaned.slice(0, 69).trimEnd()}…`;
  return /dashboard|report/i.test(candidate) ? candidate : `${candidate} — ${modelName}`;
}

export function createReportDesignPlan(
  request: ReportDesignRequestInput,
  context: ReportPlanningContext,
): ReportDesignPlan {
  const critical = criticalDrifts(request.integrationEvidence);
  const driftedIds = [
    ...context.measures
      .filter((measure) => critical.some((drift) => driftTouchesMeasure(measure, drift)))
      .map((m) => m.id),
    ...context.dimensions
      .filter((dim) =>
        critical.some(
          (d) =>
            normalizeName(d.table) === normalizeName(dim.tableName) ||
            d.downstreamImpact.some((name) =>
              normalizeName(name).includes(normalizeName(dim.columnName)),
            ),
        ),
      )
      .map((d) => d.id),
  ];
  const decision = request.confirmedModel
    ? resolveGovernedKpi({ ...request, driftedIds }, context)
    : unavailableDecision('MODEL_REQUIRED', 'Confirm the semantic model.');
  const selected = context.measures.filter(
    (m) => m.id === decision.measureId && m.semanticModelId === request.semanticModelId,
  );
  const dimensions = context.dimensions.filter(
    (d) => d.id === decision.dimensionId && d.semanticModelId === request.semanticModelId,
  );
  const categoryDimension = dimensions[0];
  const comprehensive = /\b(comprehensive|detail|diagnostic|audit|drill|complete)\b/i.test(
    request.description,
  );
  const visuals: ReportDesignVisualPlan[] = [];
  selected.slice(0, 3).forEach((measure, index) => {
    visuals.push(
      visual(
        {
          title: measure.name,
          type: 'KPI_CARD',
          measureIds: [measure.id],
          dimensionIds: [],
          purpose: `Surface ${measure.name} as a scannable headline outcome.`,
          optimizationRationale: [
            'Uses a governed measure from the confirmed semantic model.',
            'Keeps the executive summary to a bounded set of primary KPIs.',
          ],
        },
        visuals.length + index + 1,
      ),
    );
  });
  const summaryPage = {
    id: 'page-executive-summary',
    name: 'Executive summary',
    purpose: 'Answer what changed and whether attention is required.',
    visuals,
  };
  const pages = selected.length ? [summaryPage] : [];
  if (selected[0] && categoryDimension) {
    pages.push({
      id: 'page-drivers',
      name: 'Drivers',
      purpose: 'Explain which segments contribute to the headline outcome.',
      visuals: [
        visual(
          {
            title: `${selected[0].name} by ${categoryDimension.columnName}`,
            type: 'BAR_CHART',
            measureIds: [selected[0].id],
            dimensionIds: [categoryDimension.id],
            purpose: 'Rank categorical contributors and expose concentration.',
            optimizationRationale: [
              'A sorted bar chart supports accurate category comparison.',
              'Uses one primary measure to avoid an overloaded legend.',
            ],
          },
          1,
        ),
      ],
    });
  }
  if (comprehensive && dimensions.length && selected.length > 0) {
    pages.push({
      id: 'page-detail',
      name: 'Detail',
      purpose: 'Support governed drill-down and reconciliation without crowding summary pages.',
      visuals: [
        visual(
          {
            title: 'Measure detail',
            type: 'MATRIX',
            measureIds: selected.map(({ id }) => id),
            dimensionIds: dimensions.slice(0, 3).map(({ id }) => id),
            purpose:
              'Provide a precise, export-friendly view of selected measures by governed dimensions.',
            optimizationRationale: [
              'Moves dense detail to a dedicated page.',
              'Caps the matrix at five measures and three dimensions.',
            ],
          },
          1,
        ),
      ],
    });
  }
  const issues = [
    ...(decision.state !== 'RECOMMEND'
      ? [{ code: decision.reason, severity: 'ERROR' as const, message: decision.message }]
      : []),
    ...(critical.length
      ? [
          {
            code: 'CRITICAL_SCHEMA_DRIFT',
            severity: 'WARNING' as const,
            message: 'Critical schema drift was reported. Affected fields are excluded.',
          },
        ]
      : []),
  ];
  const providers: ReportDesignPlan['evidence']['providers'] = ['METRICGRAPH'];
  if (request.integrationEvidence?.pbiAudit) providers.push('PBI_AUDIT');
  if (request.integrationEvidence?.schemaDrift) providers.push('FABRIC_SCHEMA_DRIFT_DETECTIVE');
  if (request.integrationEvidence?.ontology) providers.push('POWERBI_ONTOLOGY_EXTRACTOR');
  const visualCount = pages.reduce((sum, page) => sum + page.visuals.length, 0);
  const score =
    selected.length === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            100,
            58 +
              Math.min(selected.length, 4) * 5 +
              Math.min(dimensions.length, 3) * 4 +
              (request.integrationEvidence?.pbiAudit?.some((a) =>
                selected.some(
                  (m) =>
                    m.name === a.name &&
                    m.tableName === a.table &&
                    a.status.startsWith('USED (Visual'),
                ),
              )
                ? 6
                : 0) -
              Math.min(critical.length * 4, 20),
          ),
        );
  return {
    decision,
    title: planTitle(request.description, context.model.name),
    objective: request.description.trim(),
    semanticModelId: context.model.id,
    pages,
    globalFilterDimensionIds: dimensions.slice(0, 3).map(({ id }) => id),
    assumptions: [
      'The user confirmed the semantic model before generation.',
      'Visuals reference existing governed measures and dimensions only.',
      'The plan optimizes information architecture; it does not infer live values or publish artifacts.',
    ],
    validation: {
      state: issues.some(({ severity }) => severity === 'ERROR')
        ? 'BLOCKED'
        : issues.length > 0
          ? 'WARNING'
          : 'PASSED',
      issues,
    },
    optimization: {
      score,
      applied: [
        `Bounded the design to ${pages.length} page(s) and ${visualCount} visual(s).`,
        'Checked the effective definition and reviewed model binding before drafting.',
        'Imported ontology terms are suggestions only.',
        'Blocked critically drifted model objects from automatic selection.',
      ],
    },
    evidence: {
      providers,
      selectedMeasureIds: selected.map(({ id }) => id),
      excludedMeasureIds: driftedIds.filter((id) =>
        context.measures.some((m) => m.id === id && m.semanticModelId === request.semanticModelId),
      ),
      criticalDriftCount: critical.length,
      ontologyEntityCount: request.integrationEvidence?.ontology?.entities.length ?? 0,
    },
    publication: {
      state: 'DRAFT_ONLY',
      requiresHumanReview: true,
      targetFormat: 'POWER_BI_REPORT',
    },
  };
}
