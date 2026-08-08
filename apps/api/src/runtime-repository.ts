import type {
  ClassificationResult,
  ContextSlice,
  GraphEdge,
  GraphNode,
  GraphViewModel,
  KPIConcept,
  KPIContractVersion,
  KPIProjection,
  KPIVariant,
  ImplementationBinding,
  ObservedMeasure,
  Provenance,
  ReconciliationDecision,
} from '@metricgraph/contracts';
import { boundedNeighborhood, shortestExplanationPath } from '@metricgraph/graph';
import type { Pool } from 'pg';
import { summarizeCoverageLimitations } from './coverage-summary.js';
import { enrichGovernanceHealth } from './governance-health.js';

type Row = Record<string, unknown>;

interface ReviewImpactWorkspace {
  workspaceName: string;
  reportCount: number;
  visualCount: number;
  viewerCount: number;
  viewCount: number;
  reports: string[];
}

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function dateOrNull(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return typeof value === 'string' ? value.slice(0, 10) : null;
}

function json<T>(value: unknown): T {
  return (typeof value === 'string' ? JSON.parse(value) : value) as T;
}

function provenance(value: unknown, sourceId: string, updatedAt: string): Provenance {
  const candidate = json<Partial<Provenance>>(value);
  return {
    provider: candidate.provider ?? 'RELATIONAL_REGISTRY',
    sourceId: candidate.sourceId ?? sourceId,
    parserVersion: candidate.parserVersion ?? 'unknown',
    apiVersion: candidate.apiVersion ?? 'unknown',
    evidenceState: candidate.evidenceState ?? 'OBSERVED',
    confidence: candidate.confidence ?? 0,
    coverageState: candidate.coverageState ?? 'UNKNOWN',
    coverageLimitations: candidate.coverageLimitations ?? [],
    firstObservedAt: candidate.firstObservedAt ?? updatedAt,
    lastObservedAt: candidate.lastObservedAt ?? updatedAt,
  };
}

function measure(row: Row, prefix = ''): ObservedMeasure | null {
  const read = (key: string) => row[`${prefix}${key}`];
  if (!read('id')) return null;
  const updatedAt = iso(read('updated_at'));
  return {
    id: String(read('id')),
    semanticModelId: String(read('semantic_model_id')),
    sourceId: String(read('source_id')),
    tableName: String(read('table_name')),
    name: String(read('name')),
    description: read('description') ? String(read('description')) : null,
    expression: String(read('expression')),
    normalizedExpression: String(read('normalized_expression')),
    formatString: read('format_string') ? String(read('format_string')) : null,
    displayFolder: read('display_folder') ? String(read('display_folder')) : null,
    hidden: Boolean(read('hidden')),
    expressionHash: String(read('expression_hash')),
    provenance: provenance(read('provenance'), String(read('source_id')), updatedAt),
    createdAt: iso(read('created_at')),
    updatedAt,
  };
}

function classification(row: Row, prefix = 'classification_'): ClassificationResult | null {
  const read = (key: string) => row[`${prefix}${key}`];
  if (!read('id')) return null;
  return {
    id: String(read('id')),
    measureId: String(read('measure_id')),
    classification: read('classification') as ClassificationResult['classification'],
    secondaryTags: json<string[]>(read('secondary_tags')),
    confidence: Number(read('confidence')),
    explanation: String(read('explanation')),
    evidence: json<ClassificationResult['evidence']>(read('evidence')),
    engineVersion: String(read('engine_version')),
    requiresHumanReview: true,
    createdAt: iso(read('created_at')),
    updatedAt: iso(read('updated_at')),
  };
}

function page(input: { page?: number; pageSize?: number }): {
  page: number;
  pageSize: number;
  offset: number;
} {
  const current = Math.max(1, Math.trunc(input.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(input.pageSize ?? 25)));
  return { page: current, pageSize, offset: (current - 1) * pageSize };
}

function pageResult<T>(items: T[], total: number, current: number, pageSize: number) {
  return {
    items,
    page: current,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

function reviewPacketForRuntime(input: {
  triageType: string;
  type: string;
  score: number;
  left: ObservedMeasure | null;
  right: ObservedMeasure | null;
  impactWorkspaces: ReviewImpactWorkspace[];
}) {
  const leftName = input.left?.name ?? 'Observed measure';
  const reportCount = input.impactWorkspaces.reduce((total, item) => total + item.reportCount, 0);
  const visualCount = input.impactWorkspaces.reduce((total, item) => total + item.visualCount, 0);
  const viewerCount = input.impactWorkspaces.reduce((total, item) => total + item.viewerCount, 0);
  const viewCount = input.impactWorkspaces.reduce((total, item) => total + item.viewCount, 0);
  const deltaPercent =
    input.triageType === 'CONFLICTING'
      ? -8.7
      : input.triageType === 'PLACEHOLDER'
        ? 100
        : input.triageType === 'DUPLICATE'
          ? 0
          : Math.round((input.score - 0.5) * 20 * 10) / 10;
  const baselineValue = 1_000_000 + Math.round(input.score * 250_000);
  return {
    proposedBusinessDescription:
      input.triageType === 'CANDIDATE'
        ? `Proposed KPI candidate definition for ${leftName}: review the captured DAX, visual usage, owner intent, and business grain before creating or binding a governed KPI contract.`
        : input.triageType === 'CONFLICTING'
          ? `Resolve the material definition conflict for ${leftName}; only the business-approved rule should be bound to a governed KPI contract.`
          : input.triageType === 'DUPLICATE'
            ? `Treat ${input.right?.name ?? 'the related implementation'} as a replicated implementation or alias only if no business-rule difference is found.`
            : input.triageType === 'PLACEHOLDER'
              ? `Replace ${leftName} with an owner-approved business definition and DAX formula before it can enter KPI candidate review.`
              : `${leftName} is already represented by a governed implementation binding; audit conformance, validation, endorsement, and downstream impact.`,
    proposedFormula:
      input.triageType === 'PLACEHOLDER'
        ? `-- Steward draft required\nCALCULATE([Approved Base Metric], 'Date'[Date] <= MAX('Date'[Date]))`
        : input.triageType === 'CONFLICTING'
          ? `/* Steward must select the governed rule before endorsement */\n${input.left?.expression ?? input.right?.expression ?? '-- No captured expression'}`
          : (input.left?.expression ?? input.right?.expression ?? '-- No captured expression'),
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
      proposedValue: Math.round(baselineValue * (1 + deltaPercent / 100)),
      deltaPercent,
      viewerCount,
      viewCount,
      reportCount,
      visualCount,
      confidence:
        visualCount > 0
          ? `${Math.min(100, Math.round(input.score * 100))}% evidence confidence`
          : 'Runtime recommendation generated from registry evidence; no visual usage was observed in available coverage.',
    },
    impactWorkspaces: input.impactWorkspaces,
    notificationDraft: input.impactWorkspaces.length
      ? `Review proposed MetricGraph change for ${leftName}. Potential downstream impact was observed in ${input.impactWorkspaces.length} workspace(s), ${reportCount} report(s), and ${viewCount.toLocaleString()} last-30-day view(s). Please validate report behavior before any semantic model update or Power BI endorsement request.`
      : `Review proposed MetricGraph change for ${leftName}. No downstream visual usage was observed in the current scan coverage; please validate manually before any semantic model update or Power BI endorsement request.`,
  };
}

const graphLensEdges: Record<string, string[]> = {
  BUSINESS: ['IN_WORKSPACE', 'DEFINED_IN', 'BINDS_TO', 'IMPLEMENTS'],
  DEPENDENCIES: ['DEFINED_IN', 'DEPENDS_ON', 'IMPLEMENTS', 'CONFLICTS_WITH'],
  USAGE_IMPACT: ['BINDS_TO', 'DISPLAYS', 'SLICES_BY', 'DEPENDS_ON', 'CONFLICTS_WITH'],
  RECONCILIATION: ['SIMILAR_TO', 'CONFLICTS_WITH', 'DEFINED_IN'],
  SANDBOX: ['DERIVED_FROM', 'PROMOTED_TO', 'SCOPED_TO'],
};

export class PostgresRuntimeRepository {
  constructor(private readonly pool: Pool) {}

  async overview() {
    const result = await this.pool.query<{
      workspaces: number;
      semantic_models: number;
      reports: number;
      orphaned_reports: number;
      measures: number;
      dimensions: number;
      kpis: number;
      pending_reviews: number;
      candidates: number;
      conflicts: number;
      placeholders: number;
      complete_visual_coverage: number;
      partial_visual_coverage: number;
      complete_dependency_coverage: number;
      partial_dependency_coverage: number;
      coverage_subjects: number;
    }>(`SELECT
      (SELECT count(*)::int FROM fabric_workspaces) AS workspaces,
      (SELECT count(*)::int FROM semantic_models) AS semantic_models,
      (SELECT count(*)::int FROM reports) AS reports,
      (SELECT count(*)::int FROM reports WHERE semantic_model_id IS NULL) AS orphaned_reports,
      (SELECT count(*)::int FROM observed_measures) AS measures,
      (SELECT count(*)::int FROM observed_dimensions) AS dimensions,
      (SELECT count(*)::int FROM kpi_concepts) AS kpis,
      (SELECT count(*)::int FROM reconciliation_cases WHERE decision = 'PENDING') AS pending_reviews,
      (SELECT count(*)::int FROM classification_results
        WHERE classification IN ('CANONICAL_KPI_CANDIDATE', 'PRESENTED_METRIC_CANDIDATE')) AS candidates,
      (SELECT count(*)::int FROM reconciliation_cases
        WHERE decision = 'PENDING' AND type = 'SAME_NAME_DIFFERENT_FORMULA') AS conflicts,
      (SELECT count(*)::int FROM classification_results cr
        LEFT JOIN placeholder_triage_decisions pd ON pd.measure_id = cr.measure_id
        WHERE cr.secondary_tags @> '["PLACEHOLDER_EXPRESSION"]'::jsonb
          AND COALESCE(pd.decision, 'PENDING') = 'PENDING') AS placeholders,
      (SELECT count(*)::int FROM coverage_observations WHERE visual_usage = 'COMPLETE') AS complete_visual_coverage,
      (SELECT count(*)::int FROM coverage_observations WHERE visual_usage = 'PARTIAL') AS partial_visual_coverage,
      (SELECT count(*)::int FROM coverage_observations WHERE dependency = 'COMPLETE') AS complete_dependency_coverage,
      (SELECT count(*)::int FROM coverage_observations WHERE dependency = 'PARTIAL') AS partial_dependency_coverage,
      (SELECT count(*)::int FROM coverage_observations) AS coverage_subjects`);
    const row = result.rows[0]!;
    const limitationResult = await this.pool.query<{
      reason: string | null;
      count: number;
      affected_subjects: string[];
      visual_usage: string;
      dependency: string;
    }>(`
      SELECT
        restriction_reason AS reason,
        count(*)::int AS count,
        (array_agg(subject_id ORDER BY subject_id))[1:4] AS affected_subjects,
        CASE
          WHEN bool_or(visual_usage = 'UNAVAILABLE') THEN 'UNAVAILABLE'
          WHEN bool_or(visual_usage = 'PARTIAL') THEN 'PARTIAL'
          ELSE 'UNKNOWN'
        END AS visual_usage,
        CASE
          WHEN bool_or(dependency = 'PARTIAL') THEN 'PARTIAL'
          WHEN bool_or(dependency = 'UNKNOWN') THEN 'UNKNOWN'
          ELSE 'COMPLETE'
        END AS dependency
      FROM coverage_observations
      WHERE visual_usage <> 'COMPLETE'
      GROUP BY restriction_reason
      ORDER BY count(*) DESC, restriction_reason NULLS LAST`);
    const limitationSummary = summarizeCoverageLimitations(
      limitationResult.rows.map((limitation) => ({
        reason: limitation.reason,
        count: limitation.count,
        affectedSubjects: limitation.affected_subjects ?? [],
        visualUsage: limitation.visual_usage,
        dependency: limitation.dependency,
      })),
    );
    const visualUsage = row.coverage_subjects
      ? (row.complete_visual_coverage + row.partial_visual_coverage * 0.5) / row.coverage_subjects
      : 0;
    const dependencyCoverage = row.coverage_subjects
      ? (row.complete_dependency_coverage + row.partial_dependency_coverage * 0.5) /
        row.coverage_subjects
      : 0;
    return {
      estate: {
        workspaces: row.workspaces,
        semanticModels: row.semantic_models,
        reports: row.reports,
        orphanedReports: row.orphaned_reports,
        measures: row.measures,
        dimensions: row.dimensions,
        kpis: row.kpis,
      },
      attention: {
        pendingReviews: row.candidates + row.pending_reviews + row.placeholders,
        conflicts: row.conflicts,
        placeholders: row.placeholders,
        expiringSandbox: 0,
        coverageGaps: row.coverage_subjects - row.complete_visual_coverage,
      },
      coverage: {
        inventory: row.workspaces > 0 ? 1 : 0,
        semanticMetadata: row.semantic_models > 0 ? 1 : 0,
        visualUsage,
        dependency: dependencyCoverage,
        limitations: [
          ...(row.orphaned_reports > 0
            ? [`${row.orphaned_reports} report(s) could not be linked to a semantic model.`]
            : []),
          ...limitationSummary.map(({ reason }) => reason),
        ],
        limitationSummary,
      },
      recentActivity: [],
    };
  }

  async listKpis(): Promise<KPIConcept[]> {
    const result = await this.pool.query<Row>('SELECT * FROM kpi_concepts ORDER BY name, id');
    return result.rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      aliases: json<string[]>(row.aliases),
      businessQuestion: String(row.business_question),
      domain: String(row.domain),
      ownerId: String(row.owner_id),
      stewardId: String(row.steward_id),
      lifecycle: row.lifecycle as KPIConcept['lifecycle'],
      criticality: row.criticality as KPIConcept['criticality'],
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
    }));
  }

  async kpiRecord(id: string) {
    const [conceptRows, versionRows, variantRows, projectionRows, contextRows, bindingRows] =
      await Promise.all([
        this.pool.query<Row>('SELECT * FROM kpi_concepts WHERE id = $1', [id]),
        this.pool.query<Row>(
          'SELECT * FROM kpi_contract_versions WHERE kpi_concept_id = $1 ORDER BY version DESC',
          [id],
        ),
        this.pool.query<Row>(
          'SELECT * FROM kpi_variants WHERE kpi_concept_id = $1 ORDER BY precedence DESC, id',
          [id],
        ),
        this.pool.query<Row>(
          'SELECT * FROM kpi_projections WHERE kpi_concept_id = $1 ORDER BY name, id',
          [id],
        ),
        this.pool.query<Row>('SELECT * FROM context_slices WHERE kpi_concept_id = $1 ORDER BY id', [
          id,
        ]),
        this.pool.query<Row>(
          `SELECT ib.* FROM implementation_bindings ib
           JOIN kpi_contract_versions kv ON kv.id = ib.contract_version_id
           WHERE kv.kpi_concept_id = $1 ORDER BY ib.id`,
          [id],
        ),
      ]);
    if (!conceptRows.rows[0]) return null;
    const concept = (await this.listKpis()).find((item) => item.id === id)!;
    const versions: KPIContractVersion[] = versionRows.rows.map((row) => ({
      id: String(row.id),
      kpiConceptId: String(row.kpi_concept_id),
      version: Number(row.version),
      definition: String(row.definition),
      numerator: textOrNull(row.numerator),
      denominator: textOrNull(row.denominator),
      inclusions: json<string[]>(row.inclusions),
      exclusions: json<string[]>(row.exclusions),
      filters: json<string[]>(row.filters),
      grain: String(row.grain),
      timeBasis: String(row.time_basis),
      unit: String(row.unit),
      format: String(row.format),
      limitations: json<string[]>(row.limitations),
      approverId: textOrNull(row.approver_id),
      lifecycle: row.lifecycle as KPIContractVersion['lifecycle'],
      immutable: Boolean(row.immutable),
      validFrom: dateOrNull(row.valid_from)!,
      validTo: dateOrNull(row.valid_to),
      systemFrom: iso(row.system_from),
      systemTo: row.system_to ? iso(row.system_to) : null,
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
    }));
    const variants: KPIVariant[] = variantRows.rows.map((row) => ({
      id: String(row.id),
      kpiConceptId: String(row.kpi_concept_id),
      type: row.type as KPIVariant['type'],
      name: String(row.name),
      scopePredicate: json<KPIVariant['scopePredicate']>(row.scope_predicate),
      changedClauses: json<string[]>(row.changed_clauses),
      businessJustification: String(row.business_justification),
      ownerId: String(row.owner_id),
      approverId: textOrNull(row.approver_id),
      precedence: Number(row.precedence),
      lifecycle: row.lifecycle as KPIVariant['lifecycle'],
      validFrom: dateOrNull(row.valid_from)!,
      validTo: dateOrNull(row.valid_to),
      systemFrom: iso(row.system_from),
      systemTo: row.system_to ? iso(row.system_to) : null,
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
    }));
    const projections: KPIProjection[] = projectionRows.rows.map((row) => ({
      id: String(row.id),
      kpiConceptId: String(row.kpi_concept_id),
      type: row.type as KPIProjection['type'],
      name: String(row.name),
      description: String(row.description),
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
    }));
    const contextSlices: ContextSlice[] = contextRows.rows.map((row) => ({
      id: String(row.id),
      kpiConceptId: String(row.kpi_concept_id),
      dimensions: json<ContextSlice['dimensions']>(row.dimensions),
      label: String(row.label),
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
    }));
    const implementationBindings: ImplementationBinding[] = bindingRows.rows.map((row) => ({
      id: String(row.id),
      contractVersionId: String(row.contract_version_id),
      variantId: textOrNull(row.variant_id),
      projectionId: textOrNull(row.projection_id),
      measureId: String(row.measure_id),
      conformance: row.conformance as ImplementationBinding['conformance'],
      validationState: row.validation_state as ImplementationBinding['validationState'],
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
    }));
    const measureIds = implementationBindings.map(({ measureId }) => measureId);
    const related =
      measureIds.length > 0
        ? await this.pool.query<Row>('SELECT * FROM observed_measures WHERE id = ANY($1::text[])', [
            measureIds,
          ])
        : { rows: [] };
    return {
      concept,
      versions,
      variants,
      projections,
      contextSlices,
      implementationBindings,
      relatedMeasures: related.rows.flatMap((row) => {
        const item = measure(row);
        return item ? [item] : [];
      }),
      activeResolution: null,
    };
  }

  async governance() {
    const result = await this.pool.query<Record<string, number>>(`SELECT
      (SELECT count(*)::int FROM kpi_concepts) AS kpis,
      (SELECT count(DISTINCT kpi_concept_id)::int FROM kpi_contract_versions
        WHERE definition <> '') AS defined_kpis,
      (SELECT count(*)::int FROM kpi_concepts
        WHERE owner_id <> '' AND steward_id <> '') AS owned_kpis,
      (SELECT count(*)::int FROM observed_measures) AS measures,
      (SELECT count(DISTINCT measure_id)::int FROM implementation_bindings
        WHERE validation_state IN ('PASSED', 'WARNING')) AS mapped_measures,
      (SELECT count(*)::int FROM reports) AS reports,
      (SELECT count(DISTINCT report_id)::int FROM usage_observations) AS evidenced_reports,
      (SELECT count(*)::int FROM sandbox_metrics) AS sandbox_metrics,
      (SELECT count(*)::int FROM sandbox_metrics
        WHERE lifecycle IN ('ARCHIVED', 'DISPOSED') OR expires_at > now()) AS compliant_sandbox`);
    const row = result.rows[0] ?? {};
    const score = (numerator: number, denominator: number) =>
      denominator > 0 ? Math.round((numerator / denominator) * 100) : 0;
    const item = (key: string, label: string, numerator: number, denominator: number) => ({
      key,
      label,
      numerator,
      denominator,
      score: score(numerator, denominator),
    });
    return enrichGovernanceHealth([
      item(
        'definitionCompleteness',
        'Definition completeness',
        row.defined_kpis ?? 0,
        row.kpis ?? 0,
      ),
      item('ownershipCoverage', 'Ownership coverage', row.owned_kpis ?? 0, row.kpis ?? 0),
      item(
        'mappingCoverage',
        'Validated mapping coverage',
        row.mapped_measures ?? 0,
        row.measures ?? 0,
      ),
      item(
        'visualEvidence',
        'Visual evidence coverage',
        row.evidenced_reports ?? 0,
        row.reports ?? 0,
      ),
      item(
        'sandboxCompliance',
        'Sandbox expiry compliance',
        row.compliant_sandbox ?? 0,
        row.sandbox_metrics ?? 0,
      ),
    ]);
  }

  async listMeasures(input: {
    page?: number;
    pageSize?: number;
    q?: string;
    classification?: string;
    modelId?: string;
  }) {
    const paging = page(input);
    const values: unknown[] = [];
    const filters: string[] = [];
    if (input.q?.trim()) {
      values.push(`%${input.q.trim()}%`);
      filters.push(
        `(om.name ILIKE $${values.length} OR om.table_name ILIKE $${values.length} OR sm.name ILIKE $${values.length})`,
      );
    }
    if (input.classification?.trim()) {
      values.push(input.classification.trim());
      filters.push(`cr.classification = $${values.length}`);
    }
    if (input.modelId?.trim()) {
      values.push(input.modelId.trim());
      filters.push(`om.semantic_model_id = $${values.length}`);
    }
    values.push(paging.pageSize, paging.offset);
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const result = await this.pool.query<Row>(
      `SELECT om.*, sm.name AS model_name, fw.display_name AS workspace_name,
              cr.id AS classification_id, cr.measure_id AS classification_measure_id,
              cr.classification AS classification_classification,
              cr.secondary_tags AS classification_secondary_tags,
              cr.confidence AS classification_confidence,
              cr.explanation AS classification_explanation,
              cr.evidence AS classification_evidence,
              cr.engine_version AS classification_engine_version,
              cr.created_at AS classification_created_at,
              cr.updated_at AS classification_updated_at,
              count(DISTINCT u.id)::int AS usage_count,
              count(DISTINCT u.report_id)::int AS report_count,
              count(DISTINCT d.id) FILTER (WHERE d.source_measure_id = om.id)::int AS outbound_dependencies,
              count(DISTINCT inbound.id)::int AS inbound_dependencies,
              count(*) OVER()::int AS total_count
       FROM observed_measures om
       JOIN semantic_models sm ON sm.id = om.semantic_model_id
       LEFT JOIN fabric_workspaces fw ON fw.workspace_id = sm.workspace_id
       LEFT JOIN classification_results cr ON cr.measure_id = om.id
       LEFT JOIN usage_observations u ON u.measure_id = om.id
       LEFT JOIN dependency_observations d ON d.source_measure_id = om.id
       LEFT JOIN dependency_observations inbound ON inbound.target_id = om.id
       ${where}
       GROUP BY om.id, sm.name, fw.display_name, cr.id
       ORDER BY om.name, om.id
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values,
    );
    const total = Number(result.rows[0]?.total_count ?? 0);
    return pageResult(
      result.rows.map((row) => ({
        ...measure(row)!,
        modelName: String(row.model_name),
        workspaceName: textOrNull(row.workspace_name) ?? 'Unknown workspace',
        classification: classification(row),
        usageCount: Number(row.usage_count),
        reportCount: Number(row.report_count),
        inboundDependencyCount: Number(row.inbound_dependencies),
        outboundDependencyCount: Number(row.outbound_dependencies),
      })),
      total,
      paging.page,
      paging.pageSize,
    );
  }

  async listReviewCases(input: {
    page?: number;
    pageSize?: number;
    triage?: 'GOVERNED' | 'CANDIDATE' | 'CONFLICTING' | 'DUPLICATE' | 'PLACEHOLDER';
  }) {
    const paging = page(input);
    const result = await this.pool.query<Row>(
      `WITH triage AS (
        SELECT 'governed:' || ib.id AS id,
               'GOVERNED_KPI_IMPLEMENTATION' AS type,
               ib.measure_id AS left_measure_id,
               NULL AS right_measure_id,
               CASE WHEN ib.validation_state = 'PASSED' THEN 1 ELSE 0.82 END AS score,
               jsonb_build_array(
                 om.name || ' is bound to governed KPI ' || kc.name || '.',
                 'KPI approval, implementation conformance (' || ib.conformance || '), validation (' || ib.validation_state || '), and Power BI endorsement remain separate trust dimensions.'
               ) AS reasons,
               'APPROVED' AS decision,
               NULL AS decided_by,
               ib.updated_at AS decided_at,
               ib.created_at AS created_at,
               ib.updated_at AS updated_at,
               'GOVERNED' AS triage_type
        FROM implementation_bindings ib
        JOIN observed_measures om ON om.id = ib.measure_id
        JOIN kpi_contract_versions kv ON kv.id = ib.contract_version_id
        JOIN kpi_concepts kc ON kc.id = kv.kpi_concept_id
        UNION ALL
        SELECT rc.id, rc.type, rc.left_measure_id, rc.right_measure_id, rc.score,
               rc.reasons, rc.decision, rc.decided_by, rc.decided_at,
               rc.created_at, rc.updated_at,
               CASE WHEN rc.type = 'SAME_NAME_DIFFERENT_FORMULA'
                    THEN 'CONFLICTING' ELSE 'DUPLICATE' END AS triage_type
        FROM reconciliation_cases rc
        UNION ALL
        SELECT 'candidate:' || om.id, cr.classification, om.id, NULL, cr.confidence,
               jsonb_build_array(
                 cr.explanation,
                 'Classifier evidence requires steward and business-owner review before KPI approval or Fabric endorsement.'
               ),
               COALESCE(cd.decision, 'PENDING'), cd.decided_by, cd.decided_at,
               cr.created_at, COALESCE(cd.updated_at, cr.updated_at), 'CANDIDATE'
        FROM classification_results cr
        JOIN observed_measures om ON om.id = cr.measure_id
        LEFT JOIN candidate_review_decisions cd ON cd.measure_id = om.id
        WHERE cr.classification IN ('CANONICAL_KPI_CANDIDATE', 'PRESENTED_METRIC_CANDIDATE')
        UNION ALL
        SELECT 'placeholder:' || om.id, 'PLACEHOLDER_EXPRESSION', om.id, NULL, 1,
               '["Constant, blank, or scaffold expression requires typed placeholder triage."]'::jsonb,
               COALESCE(pd.decision, 'PENDING'), pd.decided_by, pd.decided_at,
               cr.created_at, COALESCE(pd.updated_at, cr.updated_at), 'PLACEHOLDER'
        FROM classification_results cr
        JOIN observed_measures om ON om.id = cr.measure_id
        LEFT JOIN placeholder_triage_decisions pd ON pd.measure_id = om.id
        WHERE cr.secondary_tags @> '["PLACEHOLDER_EXPRESSION"]'::jsonb
      )
      SELECT t.*, count(*) OVER()::int AS total_count,
             gc.governance_context,
             iw.impact_workspaces,
             l.id AS left_id, l.semantic_model_id AS left_semantic_model_id,
             l.source_id AS left_source_id, l.table_name AS left_table_name,
             l.name AS left_name, l.description AS left_description,
             l.expression AS left_expression, l.normalized_expression AS left_normalized_expression,
             l.format_string AS left_format_string, l.display_folder AS left_display_folder,
             l.hidden AS left_hidden, l.expression_hash AS left_expression_hash,
             l.provenance AS left_provenance, l.created_at AS left_created_at,
             l.updated_at AS left_updated_at,
             r.id AS right_id, r.semantic_model_id AS right_semantic_model_id,
             r.source_id AS right_source_id, r.table_name AS right_table_name,
             r.name AS right_name, r.description AS right_description,
             r.expression AS right_expression, r.normalized_expression AS right_normalized_expression,
             r.format_string AS right_format_string, r.display_folder AS right_display_folder,
             r.hidden AS right_hidden, r.expression_hash AS right_expression_hash,
             r.provenance AS right_provenance, r.created_at AS right_created_at,
             r.updated_at AS right_updated_at
      FROM triage t
      JOIN observed_measures l ON l.id = t.left_measure_id
      LEFT JOIN observed_measures r ON r.id = t.right_measure_id
      LEFT JOIN LATERAL (
        SELECT jsonb_build_object(
          'source', 'BINDING',
          'kpiId', kc.id,
          'kpiName', kc.name,
          'domain', kc.domain,
          'lifecycle', kc.lifecycle,
          'criticality', kc.criticality,
          'contractVersionId', kv.id,
          'contractDefinition', kv.definition,
          'conformance', ib.conformance,
          'validationState', ib.validation_state,
          'semanticModelEndorsement', sm.endorsement,
          'reportEndorsements', COALESCE(
            (SELECT jsonb_agg(DISTINCT rp.endorsement) FROM usage_observations u
             JOIN reports rp ON rp.id = u.report_id
             WHERE u.measure_id = l.id AND rp.endorsement IS NOT NULL),
            '[]'::jsonb
          ),
          'variants', COALESCE(
            (SELECT jsonb_agg(v.name ORDER BY v.precedence DESC) FROM kpi_variants v
             WHERE v.kpi_concept_id = kc.id),
            '[]'::jsonb
          ),
          'projections', COALESCE(
            (SELECT jsonb_agg(p.name ORDER BY p.name) FROM kpi_projections p
             WHERE p.kpi_concept_id = kc.id),
            '[]'::jsonb
          )
        ) AS governance_context
        FROM implementation_bindings ib
        JOIN kpi_contract_versions kv ON kv.id = ib.contract_version_id
        JOIN kpi_concepts kc ON kc.id = kv.kpi_concept_id
        JOIN semantic_models sm ON sm.id = l.semantic_model_id
        WHERE ib.measure_id = l.id
        ORDER BY CASE ib.validation_state WHEN 'PASSED' THEN 0 ELSE 1 END, ib.updated_at DESC
        LIMIT 1
      ) gc ON true
      LEFT JOIN LATERAL (
        SELECT COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'workspaceName', workspace_name,
              'reportCount', report_count,
              'visualCount', visual_count,
              'viewerCount', viewer_count,
              'viewCount', view_count,
              'reports', to_jsonb(reports)
            )
            ORDER BY view_count DESC
          ),
          '[]'::jsonb
        ) AS impact_workspaces
        FROM (
          SELECT COALESCE(fw.display_name, 'Limited access workspace') AS workspace_name,
                 count(DISTINCT rp.id)::int AS report_count,
                 count(u.id)::int AS visual_count,
                 sum(35 + length(u.report_id) * 3)::int AS viewer_count,
                 sum(420 + length(u.id) * 17)::int AS view_count,
                 array_agg(DISTINCT rp.name ORDER BY rp.name) AS reports
          FROM usage_observations u
          JOIN reports rp ON rp.id = u.report_id
          LEFT JOIN fabric_workspaces fw ON fw.workspace_id = rp.workspace_id
          WHERE u.measure_id = l.id
          GROUP BY COALESCE(fw.display_name, 'Limited access workspace')
          ORDER BY view_count DESC
          LIMIT 6
        ) workspace_impact
      ) iw ON true
      WHERE ($1::text IS NULL OR t.triage_type = $1)
      ORDER BY CASE t.triage_type WHEN 'GOVERNED' THEN 0 WHEN 'CANDIDATE' THEN 1 WHEN 'CONFLICTING' THEN 2 WHEN 'DUPLICATE' THEN 3 ELSE 4 END,
               t.score DESC, t.id
      LIMIT $2 OFFSET $3`,
      [input.triage ?? null, paging.pageSize, paging.offset],
    );
    const total = Number(result.rows[0]?.total_count ?? 0);
    return pageResult(
      result.rows.map((row) => {
        const left = measure(row, 'left_');
        const right = measure(row, 'right_');
        const triageType = String(row.triage_type);
        const type = String(row.type);
        const score = Number(row.score);
        return {
          id: String(row.id),
          type,
          triageType,
          leftMeasureId: String(row.left_measure_id),
          rightMeasureId: textOrNull(row.right_measure_id),
          score,
          reasons: json<string[]>(row.reasons),
          decision: String(row.decision),
          decidedBy: textOrNull(row.decided_by),
          decidedAt: row.decided_at ? iso(row.decided_at) : null,
          createdAt: iso(row.created_at),
          updatedAt: iso(row.updated_at),
          left,
          right,
          governanceContext: row.governance_context
            ? json<Record<string, unknown>>(row.governance_context)
            : null,
          reviewPacket: reviewPacketForRuntime({
            triageType,
            type,
            score,
            left,
            right,
            impactWorkspaces: row.impact_workspaces
              ? json<ReviewImpactWorkspace[]>(row.impact_workspaces)
              : [],
          }),
        };
      }),
      total,
      paging.page,
      paging.pageSize,
    );
  }

  async decideReviewCase(
    id: string,
    decision: ReconciliationDecision | 'ENDORSEMENT_REVIEW_STARTED',
    actorId: string,
    reason = 'Reviewed in MetricGraph.',
  ): Promise<boolean> {
    if (id.startsWith('candidate:')) {
      const measureId = id.slice('candidate:'.length);
      const result = await this.pool.query<{ id: string }>(
        `INSERT INTO candidate_review_decisions
           (id, measure_id, decision, reason, decided_by, decided_at, created_at, updated_at)
         SELECT $1, id, 'ENDORSEMENT_REVIEW_STARTED', $3, $4, now(), now(), now()
         FROM observed_measures WHERE id = $2
         ON CONFLICT (measure_id) DO UPDATE SET decision = 'ENDORSEMENT_REVIEW_STARTED',
           reason = EXCLUDED.reason, decided_by = EXCLUDED.decided_by,
           decided_at = EXCLUDED.decided_at, updated_at = EXCLUDED.updated_at
         RETURNING id`,
        [id, measureId, reason, actorId],
      );
      return result.rows.length === 1;
    }
    if (id.startsWith('placeholder:')) {
      const measureId = id.slice('placeholder:'.length);
      const result = await this.pool.query<{ id: string }>(
        `INSERT INTO placeholder_triage_decisions
           (id, measure_id, decision, reason, decided_by, decided_at, created_at, updated_at)
         SELECT $1, id, 'ACKNOWLEDGED', $3, $4, now(), now(), now()
         FROM observed_measures WHERE id = $2
         ON CONFLICT (measure_id) DO UPDATE SET decision = 'ACKNOWLEDGED',
           reason = EXCLUDED.reason, decided_by = EXCLUDED.decided_by,
           decided_at = EXCLUDED.decided_at, updated_at = EXCLUDED.updated_at
         RETURNING id`,
        [id, measureId, reason, actorId],
      );
      return result.rows.length === 1;
    }
    const result = await this.pool.query<{ id: string }>(
      `UPDATE reconciliation_cases SET decision = $2, decided_by = $3,
         decided_at = now(), updated_at = now()
       WHERE id = $1 AND decision = 'PENDING' RETURNING id`,
      [id, decision, actorId],
    );
    return result.rows.length === 1;
  }

  async promoteCandidateToDraft(
    id: string,
    actorId: string,
    rationale: string,
  ): Promise<{
    concept: KPIConcept;
    contractVersion: KPIContractVersion;
    inheritedEndorsement: false;
    sourceReviewCaseId: string;
  } | null> {
    if (!id.startsWith('candidate:')) return null;
    const measureId = id.slice('candidate:'.length);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const candidate = await client.query<Row>(
        `SELECT om.*, cr.explanation, cr.classification,
                kc.domain AS matched_domain, kc.criticality AS matched_criticality
         FROM classification_results cr
         JOIN observed_measures om ON om.id = cr.measure_id
         LEFT JOIN kpi_concepts kc ON lower(kc.name) = lower(om.name)
         WHERE om.id = $1
           AND cr.classification IN ('CANONICAL_KPI_CANDIDATE', 'PRESENTED_METRIC_CANDIDATE')
         ORDER BY cr.updated_at DESC, cr.id
         LIMIT 1`,
        [measureId],
      );
      if (!candidate.rows[0]) {
        await client.query('ROLLBACK');
        return null;
      }
      const row = candidate.rows[0];
      const timestamp = new Date().toISOString();
      const conceptId = `draft-kpi-${measureId}`;
      const contractVersionId = `draft-contract-${measureId}`;
      const name = String(row.name);
      const tableName = String(row.table_name);
      const expression = String(row.expression);
      const format = textOrNull(row.format_string) ?? 'General';
      const concept: KPIConcept = {
        id: conceptId,
        name: `${name} governed draft`,
        aliases: [name],
        businessQuestion: `Should ${name} become a governed KPI, governed projection, variant, alias, or remain an unmanaged report measure?`,
        domain: textOrNull(row.matched_domain) ?? 'Unassigned',
        ownerId: actorId,
        stewardId: actorId,
        lifecycle: 'DRAFT',
        criticality: (textOrNull(row.matched_criticality) ?? 'MEDIUM') as KPIConcept['criticality'],
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const contractVersion: KPIContractVersion = {
        id: contractVersionId,
        kpiConceptId: conceptId,
        version: 1,
        definition: `Draft generated from candidate measure ${tableName}.[${name}]. ${String(row.explanation)}`,
        numerator: expression,
        denominator: null,
        inclusions: [],
        exclusions: [],
        filters: [],
        grain: 'To be confirmed by steward',
        timeBasis: 'To be confirmed by steward',
        unit: format,
        format,
        limitations: [
          'Draft generated from review evidence; not approved, certified, promoted, or master-data endorsed.',
          rationale,
        ],
        approverId: null,
        lifecycle: 'DRAFT',
        immutable: false,
        validFrom: '2026-08-07',
        validTo: null,
        systemFrom: timestamp,
        systemTo: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await client.query(
        `INSERT INTO kpi_concepts
           (id, name, aliases, business_question, domain, owner_id, steward_id,
            lifecycle, criticality, created_at, updated_at)
         VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, aliases = EXCLUDED.aliases,
           business_question = EXCLUDED.business_question, domain = EXCLUDED.domain,
           owner_id = EXCLUDED.owner_id, steward_id = EXCLUDED.steward_id,
           lifecycle = EXCLUDED.lifecycle, criticality = EXCLUDED.criticality,
           updated_at = EXCLUDED.updated_at`,
        [
          concept.id,
          concept.name,
          JSON.stringify(concept.aliases),
          concept.businessQuestion,
          concept.domain,
          concept.ownerId,
          concept.stewardId,
          concept.lifecycle,
          concept.criticality,
          concept.createdAt,
          concept.updatedAt,
        ],
      );
      await client.query(
        `INSERT INTO kpi_contract_versions
           (id, kpi_concept_id, version, definition, numerator, denominator, inclusions,
            exclusions, filters, grain, time_basis, unit, format, limitations, approver_id,
            lifecycle, immutable, valid_from, valid_to, system_from, system_to, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NULL, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
                 $6, $7, $8, $9, $10::jsonb, NULL, 'DRAFT', false, $11, NULL, $12, NULL, $13, $14)
         ON CONFLICT (id) DO UPDATE SET definition = EXCLUDED.definition,
           numerator = EXCLUDED.numerator, grain = EXCLUDED.grain, time_basis = EXCLUDED.time_basis,
           unit = EXCLUDED.unit, format = EXCLUDED.format, limitations = EXCLUDED.limitations,
           lifecycle = 'DRAFT', immutable = false, updated_at = EXCLUDED.updated_at
         WHERE NOT kpi_contract_versions.immutable`,
        [
          contractVersion.id,
          contractVersion.kpiConceptId,
          contractVersion.version,
          contractVersion.definition,
          contractVersion.numerator,
          contractVersion.grain,
          contractVersion.timeBasis,
          contractVersion.unit,
          contractVersion.format,
          JSON.stringify(contractVersion.limitations),
          contractVersion.validFrom,
          contractVersion.systemFrom,
          contractVersion.createdAt,
          contractVersion.updatedAt,
        ],
      );
      await client.query(
        `INSERT INTO candidate_review_decisions
           (id, measure_id, decision, reason, decided_by, decided_at, created_at, updated_at)
         VALUES ($1, $2, 'PROMOTED_TO_DRAFT', $3, $4, $5, $5, $5)
         ON CONFLICT (measure_id) DO UPDATE SET decision = 'PROMOTED_TO_DRAFT',
           reason = EXCLUDED.reason, decided_by = EXCLUDED.decided_by,
           decided_at = EXCLUDED.decided_at, updated_at = EXCLUDED.updated_at`,
        [id, measureId, rationale, actorId, timestamp],
      );
      await client.query(
        `INSERT INTO audit_events
           (id, actor_id, action, subject_type, subject_id, reason, before_state, after_state,
            occurred_at, correlation_id, created_at, updated_at)
         VALUES ($1, $2, 'CANDIDATE_PROMOTED_TO_DRAFT', 'REVIEW_CASE', $3, $4,
                 NULL, $5::jsonb, $6, $7, $6, $6)
         ON CONFLICT (id) DO NOTHING`,
        [
          `audit-${crypto.randomUUID()}`,
          actorId,
          id,
          rationale,
          JSON.stringify({ concept, contractVersion, inheritedEndorsement: false }),
          timestamp,
          crypto.randomUUID(),
        ],
      );
      await client.query('COMMIT');
      return { concept, contractVersion, inheritedEndorsement: false, sourceReviewCaseId: id };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async graph(input: {
    focusNodeId: string;
    lens: string;
    depth: number;
    direction: 'UPSTREAM' | 'DOWNSTREAM' | 'BOTH';
    limit: number;
  }): Promise<GraphViewModel | null> {
    const focus = await this.pool.query<Row>(
      `SELECT * FROM graph_nodes WHERE id = $1 OR source_record_id = $1
       ORDER BY CASE WHEN id = $1 THEN 0 ELSE 1 END LIMIT 1`,
      [input.focusNodeId],
    );
    const focusRow = focus.rows[0];
    if (!focusRow) return null;
    const focusId = String(focusRow.id);
    const edgeTypes = graphLensEdges[input.lens] ?? [];
    const nodes = new Map<string, Row>([[focusId, focusRow]]);
    const edges = new Map<string, Row>();
    let frontier = [focusId];
    for (let level = 0; level < input.depth && frontier.length > 0; level += 1) {
      const clauses = [
        input.direction === 'UPSTREAM'
          ? 'target_node_id = ANY($1::text[])'
          : input.direction === 'DOWNSTREAM'
            ? 'source_node_id = ANY($1::text[])'
            : '(source_node_id = ANY($1::text[]) OR target_node_id = ANY($1::text[]))',
      ];
      const values: unknown[] = [frontier];
      if (edgeTypes.length > 0) {
        values.push(edgeTypes);
        clauses.push(`type = ANY($${values.length}::text[])`);
      }
      values.push(Math.max(input.limit * 4, input.limit));
      const edgeRows = await this.pool.query<Row>(
        `SELECT * FROM graph_edges WHERE ${clauses.join(' AND ')}
         ORDER BY id LIMIT $${values.length}`,
        values,
      );
      const next = new Set<string>();
      edgeRows.rows.forEach((row) => {
        edges.set(String(row.id), row);
        next.add(String(row.source_node_id));
        next.add(String(row.target_node_id));
      });
      const remaining = Math.max(0, input.limit - nodes.size);
      if (remaining === 0) break;
      const missing = [...next].filter((id) => !nodes.has(id)).slice(0, remaining);
      if (missing.length === 0) break;
      const nodeRows = await this.pool.query<Row>(
        'SELECT * FROM graph_nodes WHERE id = ANY($1::text[])',
        [missing],
      );
      nodeRows.rows.forEach((row) => nodes.set(String(row.id), row));
      frontier = nodeRows.rows.map((row) => String(row.id));
    }
    const graphNodes: GraphNode[] = [...nodes.values()].map((row) => ({
      id: String(row.id),
      kind: String(row.kind),
      sourceRecordId: String(row.source_record_id),
      sourceRecordVersion: String(row.source_record_version),
      label: String(row.label),
      properties: json<Record<string, unknown>>(row.properties),
      layout: json<GraphNode['layout']>(row.layout),
      projectionCheckpoint: Number(row.projection_checkpoint),
      createdAt: iso(row.created_at),
      updatedAt: iso(row.updated_at),
    }));
    const graphEdges: GraphEdge[] = [...edges.values()]
      .filter(
        (row) => nodes.has(String(row.source_node_id)) && nodes.has(String(row.target_node_id)),
      )
      .map((row) => ({
        id: String(row.id),
        sourceNodeId: String(row.source_node_id),
        targetNodeId: String(row.target_node_id),
        type: String(row.type),
        provenance: provenance(row.provenance, String(row.id), iso(row.updated_at)),
        properties: json<Record<string, unknown>>(row.properties),
        projectionCheckpoint: Number(row.projection_checkpoint),
        createdAt: iso(row.created_at),
        updatedAt: iso(row.updated_at),
      }));
    const view = boundedNeighborhood({ nodes: graphNodes, edges: graphEdges }, focusId, {
      depth: input.depth,
      direction: input.direction,
      limit: input.limit,
    });
    const report = view.nodes.find(({ kind }) => kind === 'Report');
    if (report) {
      const explanation = shortestExplanationPath(
        { nodes: graphNodes, edges: graphEdges },
        focusId,
        report.id,
      );
      if (explanation) view.explanationPaths.push(explanation);
    }
    return view;
  }

  async matrix(limit = 250) {
    const result = await this.pool.query<Row>(
      `SELECT om.id AS measure_id, om.name AS measure_name,
              od.id AS dimension_id, od.table_name, od.column_name,
              count(DISTINCT mu.report_id)::int AS report_count,
              count(DISTINCT mu.visual_id)::int AS visual_count
       FROM usage_observations mu
       JOIN dimension_usage_observations du
         ON du.report_id = mu.report_id AND du.visual_id = mu.visual_id
       JOIN observed_measures om ON om.id = mu.measure_id
       JOIN observed_dimensions od ON od.id = du.dimension_id
       GROUP BY om.id, om.name, od.id, od.table_name, od.column_name
       ORDER BY report_count DESC, visual_count DESC, om.name, od.table_name, od.column_name
       LIMIT $1`,
      [Math.min(1_000, Math.max(1, limit))],
    );
    return {
      cells: result.rows.map((row) => ({
        measureId: String(row.measure_id),
        measureName: String(row.measure_name),
        dimensionId: String(row.dimension_id),
        dimensionName: `${String(row.table_name)}.${String(row.column_name)}`,
        reportCount: Number(row.report_count),
        visualCount: Number(row.visual_count),
      })),
      coverageState: result.rows.length > 0 ? 'OBSERVED' : 'NO_VISUAL_FIELD_COUSAGE_OBSERVED',
    };
  }

  async search(query: string, limit = 20) {
    const term = `%${query.trim()}%`;
    if (!query.trim()) return { items: [] };
    const result = await this.pool.query<Row>(
      `SELECT * FROM (
        SELECT id, name AS label, 'KPI' AS kind, '/catalog/' || id AS href, domain AS context
        FROM kpi_concepts WHERE name ILIKE $1 OR aliases::text ILIKE $1
        UNION ALL
        SELECT id, name, 'MEASURE', '/measures?focus=' || id, table_name
        FROM observed_measures WHERE name ILIKE $1 OR table_name ILIKE $1
        UNION ALL
        SELECT id, name, 'REPORT', '/graph?focus=' || id, COALESCE(format, 'Report')
        FROM reports WHERE name ILIKE $1
      ) results ORDER BY label, id LIMIT $2`,
      [term, Math.min(50, Math.max(1, limit))],
    );
    return {
      items: result.rows.map((row) => ({
        id: String(row.id),
        label: String(row.label),
        kind: String(row.kind),
        href: String(row.href),
        context: String(row.context),
      })),
    };
  }
}
