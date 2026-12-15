import { loadKpiRegistry, registryRows } from '@metricgraph/domain';
import { classifyMeasure } from '@metricgraph/classification';
import type {
  DependencyObservation,
  FabricWorkspace,
  ObservedDimension,
  ObservedMeasure,
  Provenance,
  Report,
  ReconciliationCase,
  ScanJob,
  SemanticModel,
  UsageClass,
  UsageObservation,
} from '@metricgraph/contracts';
import type { MetadataScanResult, ParsedVisualUsage } from '@metricgraph/fabric-connector';
import { projectRegistryGraph, type DimensionUsageProjection } from '@metricgraph/graph';
import { isTrivialExpression, reconcileMeasures } from '@metricgraph/reconciliation';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

export interface ScanBatchRecord {
  id: string;
  providerScanId: string | null;
  status: string;
  workspaceIds: string[];
  errorCode: string | null;
}

interface ScannerWorkspace {
  id: string;
  name: string;
  capacityId?: string;
  domainId?: string;
  state?: string;
  datasets?: ScannerDataset[];
  reports?: ScannerReport[];
}

interface ScannerDataset {
  id: string;
  name: string;
  description?: string;
  configuredBy?: string;
  endorsementDetails?: { endorsement?: string };
  sensitivityLabel?: { labelId?: string };
  tables?: ScannerTable[];
}

interface ScannerTable {
  name: string;
  measures?: ScannerMeasure[];
  columns?: ScannerColumn[];
}

interface ScannerMeasure {
  name: string;
  expression?: string;
  description?: string;
  formatString?: string;
  isHidden?: boolean;
  displayFolder?: string;
}

interface ScannerColumn {
  name: string;
  dataType?: string;
  isHidden?: boolean;
}

interface ScannerReport {
  id: string;
  name: string;
  datasetId?: string;
  datasetWorkspaceId?: string;
  reportType?: string;
  configuredBy?: string;
  endorsementDetails?: { endorsement?: string };
  sensitivityLabel?: { labelId?: string };
  semanticModelId?: string;
  dataset?: { id?: string; workspaceId?: string };
  upstreamDatasets?: Array<{ id?: string; workspaceId?: string }>;
}

export interface ReportEvidence {
  workspaceId: string;
  reportId: string;
  coverage: 'COMPLETE' | 'PARTIAL' | 'UNAVAILABLE' | 'UNKNOWN';
  limitation: string | null;
  observations: ParsedVisualUsage[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function scannerWorkspaces(result: MetadataScanResult): ScannerWorkspace[] {
  return result.workspaces.filter((workspace): workspace is ScannerWorkspace => {
    if (!isRecord(workspace)) return false;
    return typeof workspace.id === 'string' && typeof workspace.name === 'string';
  });
}

function stableId(prefix: string, ...parts: string[]): string {
  return `${prefix}-${createHash('sha256').update(parts.join('\u001f')).digest('hex').slice(0, 24)}`;
}

function normalizedExpression(expression: string): string {
  return expression.replace(/\s+/g, ' ').trim();
}

function sourceProvenance(
  provider: string,
  sourceId: string,
  observedAt: string,
  coverageState: Provenance['coverageState'],
  limitations: string[] = [],
): Provenance {
  return {
    provider,
    sourceId,
    parserVersion: 'metricgraph-enterprise-evidence-v1',
    apiVersion: 'powerbi-v1.0',
    evidenceState: 'OBSERVED',
    confidence: coverageState === 'COMPLETE' ? 1 : coverageState === 'PARTIAL' ? 0.65 : 0.25,
    coverageState,
    coverageLimitations: limitations,
    firstObservedAt: observedAt,
    lastObservedAt: observedAt,
  };
}

function reportModelReference(report: ScannerReport): {
  id: string | null;
  workspaceId: string | null;
} {
  const upstream = report.upstreamDatasets?.find(({ id }) => typeof id === 'string');
  return {
    id: report.datasetId ?? report.semanticModelId ?? report.dataset?.id ?? upstream?.id ?? null,
    workspaceId:
      report.datasetWorkspaceId ?? report.dataset?.workspaceId ?? upstream?.workspaceId ?? null,
  };
}

function usageClass(role: string): UsageClass {
  if (/tooltip/i.test(role)) return 'TOOLTIP';
  if (/conditional|color|format/i.test(role)) return 'CONDITIONAL_PRESENTATION';
  if (/filter|slicer/i.test(role)) return 'FILTER_SELECTION';
  if (/target|goal|benchmark|comparison/i.test(role)) return 'COMPARATIVE';
  if (/value|values|y|measure|size/i.test(role)) return 'PRIMARY_QUANTITATIVE';
  return 'SECONDARY_QUANTITATIVE';
}

function jsonValue<T>(value: unknown): T {
  return (typeof value === 'string' ? JSON.parse(value) : value) as T;
}

function timestamp(value: unknown): string {
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function storedProvenance(value: unknown, sourceId: string, observedAt: string): Provenance {
  const parsed = jsonValue<Partial<Provenance>>(value);
  return {
    ...sourceProvenance(
      parsed.provider ?? 'RELATIONAL_REGISTRY',
      parsed.sourceId ?? sourceId,
      parsed.lastObservedAt ?? observedAt,
      parsed.coverageState ?? 'UNKNOWN',
      parsed.coverageLimitations ?? [],
    ),
    ...parsed,
  };
}

function rowToScanJob(row: Record<string, unknown>): ScanJob {
  const optionalText = (value: unknown) => (typeof value === 'string' ? value : null);
  const optionalDate = (value: unknown) =>
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'string' || typeof value === 'number'
        ? new Date(value).toISOString()
        : null;
  return {
    id: String(row.id),
    scopeId: String(row.scope_id),
    type: row.type as ScanJob['type'],
    status: row.status as ScanJob['status'],
    stage: row.stage as ScanJob['stage'],
    progress: Number(row.progress),
    attempt: Number(row.attempt),
    maxAttempts: Number(row.max_attempts),
    nextAttemptAt: optionalDate(row.next_attempt_at),
    leaseOwner: optionalText(row.lease_owner),
    leaseExpiresAt: optionalDate(row.lease_expires_at),
    watermark: optionalText(row.watermark),
    startedBy: String(row.started_by),
    startedAt: optionalDate(row.started_at),
    completedAt: optionalDate(row.completed_at),
    lastError: optionalText(row.last_error),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

export class PostgresScanJobStore {
  constructor(private readonly pool: Pool) {}

  private async persistReportEvidence(
    client: PoolClient,
    reportId: string,
    semanticModelId: string | null,
    evidence: ReportEvidence,
    retrievedAt: string,
  ): Promise<void> {
    const provenance = sourceProvenance(
      'FABRIC_REPORT_DEFINITION',
      evidence.reportId,
      retrievedAt,
      evidence.coverage,
      evidence.limitation ? [evidence.limitation] : [],
    );
    const measures = semanticModelId
      ? await client.query<{ id: string; table_name: string; name: string }>(
          'SELECT id, table_name, name FROM observed_measures WHERE semantic_model_id = $1',
          [semanticModelId],
        )
      : { rows: [] };
    const dimensions = semanticModelId
      ? await client.query<{ id: string; table_name: string; column_name: string }>(
          'SELECT id, table_name, column_name FROM observed_dimensions WHERE semantic_model_id = $1',
          [semanticModelId],
        )
      : { rows: [] };
    const measureIds = new Map(
      measures.rows.flatMap((row) => [
        [`${row.table_name}.${row.name}`.toLocaleLowerCase(), row.id] as const,
        [row.name.toLocaleLowerCase(), row.id] as const,
      ]),
    );
    const dimensionIds = new Map(
      dimensions.rows.flatMap((row) => [
        [`${row.table_name}.${row.column_name}`.toLocaleLowerCase(), row.id] as const,
        [row.column_name.toLocaleLowerCase(), row.id] as const,
      ]),
    );
    const persistedPages = new Set<string>();
    const persistedVisuals = new Set<string>();
    for (const observation of evidence.observations) {
      const pageId = stableId('report-page', reportId, observation.pageSourceId);
      const visualId = stableId(
        'report-visual',
        reportId,
        observation.pageSourceId,
        observation.visualSourceId,
      );
      if (!persistedPages.has(pageId)) {
        await client.query(
          `INSERT INTO report_pages
             (id, report_id, source_id, name, display_name, hidden, ordinal,
              provenance, created_at, updated_at)
           VALUES ($1, $2, $3, $3, $3, false, $4, $5::jsonb, $6, $6)
           ON CONFLICT (report_id, source_id) DO UPDATE SET
             provenance = EXCLUDED.provenance, updated_at = EXCLUDED.updated_at`,
          [
            pageId,
            reportId,
            observation.pageSourceId,
            persistedPages.size,
            JSON.stringify(provenance),
            retrievedAt,
          ],
        );
        persistedPages.add(pageId);
      }
      if (!persistedVisuals.has(visualId)) {
        await client.query(
          `INSERT INTO report_visuals
             (id, report_page_id, source_id, name, title, visual_type, hidden,
              provenance, created_at, updated_at)
           VALUES ($1, $2, $3, $3, NULL, 'UNKNOWN', false, $4::jsonb, $5, $5)
           ON CONFLICT (report_page_id, source_id) DO UPDATE SET
             provenance = EXCLUDED.provenance, updated_at = EXCLUDED.updated_at`,
          [visualId, pageId, observation.visualSourceId, JSON.stringify(provenance), retrievedAt],
        );
        persistedVisuals.add(visualId);
      }

      const key = `${observation.entity}.${observation.field}`.toLocaleLowerCase();
      if (observation.fieldKind === 'MEASURE') {
        const measureId =
          measureIds.get(key) ?? measureIds.get(observation.field.toLocaleLowerCase());
        if (!measureId) continue;
        const roleClass = usageClass(observation.role);
        await client.query(
          `INSERT INTO usage_observations
             (id, measure_id, report_id, page_id, visual_id, visual_role, usage_class,
              direct, provenance, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8::jsonb, $9, $9)
           ON CONFLICT (id) DO UPDATE SET visual_role = EXCLUDED.visual_role,
             usage_class = EXCLUDED.usage_class, provenance = EXCLUDED.provenance,
             updated_at = EXCLUDED.updated_at`,
          [
            stableId('usage', measureId, reportId, pageId, visualId, observation.role),
            measureId,
            reportId,
            pageId,
            visualId,
            observation.role,
            roleClass,
            JSON.stringify(provenance),
            retrievedAt,
          ],
        );
      } else {
        const dimensionId =
          dimensionIds.get(key) ?? dimensionIds.get(observation.field.toLocaleLowerCase());
        if (!dimensionId) continue;
        await client.query(
          `INSERT INTO dimension_usage_observations
             (id, dimension_id, report_id, page_id, visual_id, visual_role,
              direct, provenance, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, true, $7::jsonb, $8, $8)
           ON CONFLICT (dimension_id, report_id, page_id, visual_id, visual_role)
           DO UPDATE SET provenance = EXCLUDED.provenance, updated_at = EXCLUDED.updated_at`,
          [
            stableId('dimension-usage', dimensionId, reportId, pageId, visualId, observation.role),
            dimensionId,
            reportId,
            pageId,
            visualId,
            observation.role,
            JSON.stringify(provenance),
            retrievedAt,
          ],
        );
      }
    }
  }

  private async finalizeDerivedEvidence(
    client: PoolClient,
    job: ScanJob,
    retrievedAt: string,
  ): Promise<void> {
    const scopeFilter = `IN (
      SELECT se.workspace_id FROM workspace_scope_entries se
      JOIN workspace_scopes ws ON ws.id=se.scope_id AND ws.status='ACTIVE'
      JOIN fabric_workspaces w ON w.workspace_id=se.workspace_id AND w.tenant_id=ws.tenant_id
      WHERE se.scope_id=$1 AND se.state='ACTIVE'
    )`;
    const [
      workspaceRows,
      modelRows,
      measureRows,
      dimensionRows,
      reportRows,
      usageRows,
      dimensionUsageRows,
      dependencyRows,
      coverageRows,
    ] = await Promise.all([
      client.query<Record<string, unknown>>(
        `SELECT fw.* FROM fabric_workspaces fw WHERE fw.workspace_id ${scopeFilter}`,
        [job.scopeId],
      ),
      client.query<Record<string, unknown>>(
        `SELECT sm.* FROM semantic_models sm WHERE sm.workspace_id ${scopeFilter} AND sm.updated_at=(SELECT updated_at FROM fabric_workspaces w WHERE w.workspace_id=sm.workspace_id)`,
        [job.scopeId],
      ),
      client.query<Record<string, unknown>>(
        `SELECT om.*, sm.endorsement FROM observed_measures om
           JOIN semantic_models sm ON sm.id = om.semantic_model_id AND om.updated_at=sm.updated_at
           WHERE sm.workspace_id ${scopeFilter} AND sm.updated_at=(SELECT updated_at FROM fabric_workspaces w WHERE w.workspace_id=sm.workspace_id)`,
        [job.scopeId],
      ),
      client.query<Record<string, unknown>>(
        `SELECT od.* FROM observed_dimensions od
           JOIN semantic_models sm ON sm.id = od.semantic_model_id AND od.updated_at=sm.updated_at
           WHERE sm.workspace_id ${scopeFilter} AND sm.updated_at=(SELECT updated_at FROM fabric_workspaces w WHERE w.workspace_id=sm.workspace_id)`,
        [job.scopeId],
      ),
      client.query<Record<string, unknown>>(
        `SELECT r.* FROM reports r WHERE r.workspace_id ${scopeFilter} AND r.updated_at=(SELECT updated_at FROM fabric_workspaces w WHERE w.workspace_id=r.workspace_id)`,
        [job.scopeId],
      ),
      client.query<Record<string, unknown>>(
        `SELECT u.* FROM usage_observations u JOIN reports r ON r.id=u.report_id AND u.updated_at=r.updated_at AND r.workspace_id ${scopeFilter}
           JOIN observed_measures om ON om.id = u.measure_id
           JOIN semantic_models sm ON sm.id = om.semantic_model_id AND om.updated_at=sm.updated_at
           WHERE sm.workspace_id ${scopeFilter} AND sm.updated_at=(SELECT updated_at FROM fabric_workspaces w WHERE w.workspace_id=sm.workspace_id)`,
        [job.scopeId],
      ),
      client.query<Record<string, unknown>>(
        `SELECT u.* FROM dimension_usage_observations u JOIN reports r ON r.id=u.report_id AND u.updated_at=r.updated_at AND r.workspace_id ${scopeFilter}
           JOIN observed_dimensions od ON od.id = u.dimension_id
           JOIN semantic_models sm ON sm.id = od.semantic_model_id AND od.updated_at=sm.updated_at
           WHERE sm.workspace_id ${scopeFilter} AND sm.updated_at=(SELECT updated_at FROM fabric_workspaces w WHERE w.workspace_id=sm.workspace_id)`,
        [job.scopeId],
      ),
      client.query<Record<string, unknown>>(
        `SELECT d.* FROM dependency_observations d
           JOIN observed_measures om ON om.id = d.source_measure_id AND d.updated_at=om.updated_at
           JOIN semantic_models sm ON sm.id = om.semantic_model_id AND om.updated_at=sm.updated_at
           WHERE sm.workspace_id ${scopeFilter} AND sm.updated_at=(SELECT updated_at FROM fabric_workspaces w WHERE w.workspace_id=sm.workspace_id)`,
        [job.scopeId],
      ),
      client.query<{
        visual_usage: Provenance['coverageState'];
        dependency: Provenance['coverageState'];
      }>(
        `SELECT visual_usage,dependency FROM coverage_observations
           WHERE scan_job_id = $1 AND subject_type = 'WORKSPACE'`,
        [job.id],
      ),
    ]);

    const workspaces: FabricWorkspace[] = workspaceRows.rows.map((row) => ({
      id: String(row.id),
      tenantId: String(row.tenant_id),
      workspaceId: String(row.workspace_id),
      displayName: String(row.display_name),
      capacityId: textOrNull(row.capacity_id),
      domainId: textOrNull(row.domain_id),
      state: String(row.state),
      provenance: storedProvenance(
        row.provenance,
        String(row.workspace_id),
        timestamp(row.updated_at),
      ),
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
    }));
    const semanticModels: SemanticModel[] = modelRows.rows.map((row) => ({
      id: String(row.id),
      workspaceId: String(row.workspace_id),
      sourceId: String(row.source_id),
      name: String(row.name),
      description: textOrNull(row.description),
      endorsement: textOrNull(row.endorsement),
      sensitivityLabel: textOrNull(row.sensitivity_label),
      ownerId: textOrNull(row.owner_id),
      provenance: storedProvenance(
        row.provenance,
        String(row.source_id),
        timestamp(row.updated_at),
      ),
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
    }));
    const measures: ObservedMeasure[] = measureRows.rows.map((row) => ({
      id: String(row.id),
      semanticModelId: String(row.semantic_model_id),
      sourceId: String(row.source_id),
      tableName: String(row.table_name),
      name: String(row.name),
      description: textOrNull(row.description),
      expression: String(row.expression),
      normalizedExpression: String(row.normalized_expression),
      formatString: textOrNull(row.format_string),
      displayFolder: textOrNull(row.display_folder),
      hidden: Boolean(row.hidden),
      expressionHash: String(row.expression_hash),
      provenance: storedProvenance(
        row.provenance,
        String(row.source_id),
        timestamp(row.updated_at),
      ),
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
    }));
    const dimensions: ObservedDimension[] = dimensionRows.rows.map((row) => ({
      id: String(row.id),
      semanticModelId: String(row.semantic_model_id),
      sourceId: String(row.source_id),
      tableName: String(row.table_name),
      columnName: String(row.column_name),
      dataType: String(row.data_type),
      hidden: Boolean(row.hidden),
      provenance: storedProvenance(
        row.provenance,
        String(row.source_id),
        timestamp(row.updated_at),
      ),
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
    }));
    const reports: Report[] = reportRows.rows.map((row) => ({
      id: String(row.id),
      workspaceId: String(row.workspace_id),
      semanticModelId: textOrNull(row.semantic_model_id),
      sourceId: String(row.source_id),
      name: String(row.name),
      format: textOrNull(row.format),
      endorsement: textOrNull(row.endorsement),
      sensitivityLabel: textOrNull(row.sensitivity_label),
      ownerId: textOrNull(row.owner_id),
      provenance: storedProvenance(
        row.provenance,
        String(row.source_id),
        timestamp(row.updated_at),
      ),
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
    }));
    const usage: UsageObservation[] = usageRows.rows.map((row) => ({
      id: String(row.id),
      measureId: String(row.measure_id),
      reportId: String(row.report_id),
      pageId: textOrNull(row.page_id),
      visualId: textOrNull(row.visual_id),
      visualRole: String(row.visual_role),
      usageClass: row.usage_class as UsageClass,
      direct: Boolean(row.direct),
      provenance: storedProvenance(row.provenance, String(row.id), timestamp(row.updated_at)),
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
    }));
    const dimensionUsage: DimensionUsageProjection[] = dimensionUsageRows.rows.map((row) => ({
      id: String(row.id),
      dimensionId: String(row.dimension_id),
      reportId: String(row.report_id),
      visualRole: String(row.visual_role),
      provenance: storedProvenance(row.provenance, String(row.id), timestamp(row.updated_at)),
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
    }));
    const dependencies: DependencyObservation[] = dependencyRows.rows.map((row) => ({
      id: String(row.id),
      sourceMeasureId: String(row.source_measure_id),
      targetType: row.target_type as DependencyObservation['targetType'],
      targetId: String(row.target_id),
      relationship: String(row.relationship),
      provenance: storedProvenance(row.provenance, String(row.id), timestamp(row.updated_at)),
      createdAt: timestamp(row.created_at),
      updatedAt: timestamp(row.updated_at),
    }));

    const coverageScore =
      coverageRows.rows.length === 0
        ? 0
        : coverageRows.rows.reduce(
            (sum, { visual_usage }) =>
              sum + (visual_usage === 'COMPLETE' ? 1 : visual_usage === 'PARTIAL' ? 0.5 : 0),
            0,
          ) / coverageRows.rows.length;
    const usageByMeasure = new Map<string, UsageObservation[]>();
    usage.forEach((item) => {
      const items = usageByMeasure.get(item.measureId) ?? [];
      items.push(item);
      usageByMeasure.set(item.measureId, items);
    });
    const inboundCounts = new Map<string, number>();
    const outboundCounts = new Map<string, number>();
    dependencies.forEach(({ sourceMeasureId, targetId }) => {
      outboundCounts.set(sourceMeasureId, (outboundCounts.get(sourceMeasureId) ?? 0) + 1);
      inboundCounts.set(targetId, (inboundCounts.get(targetId) ?? 0) + 1);
    });
    const endorsementByModel = new Map(
      semanticModels.map(({ id, endorsement }) => [id, endorsement]),
    );
    await client.query('DELETE FROM classification_results WHERE scope_id=$1', [job.scopeId]);
    for (const measure of measures) {
      const measureUsage = usageByMeasure.get(measure.id) ?? [];
      const inbound = inboundCounts.get(measure.id) ?? 0;
      const outbound = outboundCounts.get(measure.id) ?? 0;
      const endorsement = endorsementByModel.get(measure.semanticModelId) ?? null;
      const result = classifyMeasure({
        measure,
        usage: measureUsage,
        inboundDependencyCount: inbound,
        outboundDependencyCount: outbound,
        dependencyDepth: outbound > 0 ? 1 : 0,
        containingModelEndorsement: endorsement,
        reportDefinitionCoverage: coverageScore,
        targetRelationships: /target|plan|budget|threshold|goal/i.test(measure.name) ? 1 : 0,
      });
      if (isTrivialExpression(measure.expression)) {
        result.secondaryTags = [...new Set([...result.secondaryTags, 'PLACEHOLDER_EXPRESSION'])];
        result.explanation = `${measure.name} contains a constant, blank, or scaffold expression and is routed to placeholder triage; human review is required.`;
      }
      result.updatedAt = retrievedAt;
      await client.query(
        `INSERT INTO classification_results
           (id, measure_id, classification, secondary_tags, confidence, explanation,
            evidence, engine_version, requires_human_review, created_at, updated_at,scope_id)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8, true, $9, $10,$11)`,
        [
          stableId('classification', job.scopeId, result.measureId),
          result.measureId,
          result.classification,
          JSON.stringify(result.secondaryTags),
          result.confidence,
          result.explanation,
          JSON.stringify(result.evidence),
          'deterministic-1.1.0',
          result.createdAt,
          result.updatedAt,
          job.scopeId,
        ],
      );
    }

    const measureIds = measures.map((m) => m.id);
    const existing = await registryRows<ReconciliationCase>(
      client,
      'SELECT * FROM reconciliation_cases WHERE left_measure_id=ANY($1::text[]) AND right_measure_id=ANY($1::text[])',
      [measureIds],
    );
    const pairKey = (c: ReconciliationCase) =>
      JSON.stringify([c.leftMeasureId, c.rightMeasureId].sort());
    const decided = new Set(existing.filter((c) => c.decision !== 'PENDING').map(pairKey));
    const cases = reconcileMeasures(
      measures.toSorted((a, b) => a.id.localeCompare(b.id)),
      dependencies,
    ).filter((c) => !decided.has(pairKey(c)));
    await client.query(
      `DELETE FROM reconciliation_cases WHERE decision='PENDING'
      AND left_measure_id=ANY($1::text[]) AND right_measure_id=ANY($1::text[])`,
      [measureIds],
    );
    for (const item of cases) {
      await client.query(
        `INSERT INTO reconciliation_cases
           (id, type, left_measure_id, right_measure_id, score, reasons, decision,
            decided_by, decided_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET type = EXCLUDED.type, score = EXCLUDED.score,
           reasons = EXCLUDED.reasons, updated_at = EXCLUDED.updated_at
         WHERE reconciliation_cases.decision = 'PENDING'`,
        [
          item.id,
          item.type,
          item.leftMeasureId,
          item.rightMeasureId,
          item.score,
          JSON.stringify(item.reasons),
          item.decision,
          item.decidedBy,
          item.decidedAt,
          item.createdAt,
          retrievedAt,
        ],
      );
    }

    const registry = await loadKpiRegistry(client, measureIds);
    const reconciliationCases = await registryRows<ReconciliationCase>(
      client,
      'SELECT * FROM reconciliation_cases WHERE left_measure_id=ANY($1::text[]) AND right_measure_id=ANY($1::text[])',
      [measureIds],
    );
    const projection = projectRegistryGraph(
      {
        ...registry,
        workspaces,
        semanticModels,
        observedMeasures: measures,
        observedDimensions: dimensions,
        reports,
        usageObservations: usage,
        dimensionUsageObservations: dimensionUsage,
        dependencies,
        reconciliationCases,
        sandboxMetrics: [],
      },
      Date.now(),
    );
    const scopedId = (id: string) => encodeURIComponent(job.scopeId) + '/' + id;
    const ids = new Set(projection.nodes.map((n) => n.id));
    const edges = projection.edges.filter(
      (e) => ids.has(e.sourceNodeId) && ids.has(e.targetNodeId),
    );
    await client.query('DELETE FROM graph_nodes WHERE scope_id=$1', [job.scopeId]);
    await client.query(
      `INSERT INTO graph_scope_snapshots(scope_id,revision,workspace_ids,scan_job_id,refreshed_at,complete)
      SELECT id,revision,$2::uuid[],$3,$4,$5 FROM workspace_scopes WHERE id=$1
      ON CONFLICT(scope_id) DO UPDATE SET revision=EXCLUDED.revision,workspace_ids=EXCLUDED.workspace_ids,
      scan_job_id=EXCLUDED.scan_job_id, stale=false,refreshed_at=EXCLUDED.refreshed_at,complete=EXCLUDED.complete`,
      [
        job.scopeId,
        workspaces.map((w) => w.workspaceId).sort(),
        job.id,
        retrievedAt,
        coverageScore === 1 &&
          coverageRows.rows.length === workspaces.length &&
          coverageRows.rows.every((r) => r.dependency === 'COMPLETE') &&
          edges.length === projection.edges.length &&
          workspaces.length > 0 &&
          workspaces.every((w) => w.provenance.coverageState === 'COMPLETE'),
      ],
    );
    for (const node of projection.nodes) {
      await client.query(
        `INSERT INTO graph_nodes
           (id, kind, source_record_id, source_record_version, label, properties, layout,
            projection_checkpoint, created_at, updated_at,scope_id)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10,$11)`,
        [
          scopedId(node.id),
          node.kind,
          node.sourceRecordId,
          node.sourceRecordVersion,
          node.label,
          JSON.stringify(node.properties),
          JSON.stringify(node.layout),
          node.projectionCheckpoint,
          node.createdAt,
          node.updatedAt,
          job.scopeId,
        ],
      );
    }
    for (const edge of edges) {
      await client.query(
        `INSERT INTO graph_edges
           (id, source_node_id, target_node_id, type, provenance, properties,
            projection_checkpoint, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9)`,
        [
          scopedId(edge.id),
          scopedId(edge.sourceNodeId),
          scopedId(edge.targetNodeId),
          edge.type,
          JSON.stringify(edge.provenance),
          JSON.stringify(edge.properties),
          edge.projectionCheckpoint,
          edge.createdAt,
          edge.updatedAt,
        ],
      );
    }
  }

  async claim(workerId: string, leaseSeconds = 60): Promise<ScanJob | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const selected = await client.query<Record<string, unknown>>(
        `SELECT * FROM scan_jobs
         WHERE (
           (status IN ('QUEUED', 'RETRY_SCHEDULED')
             AND (next_attempt_at IS NULL OR next_attempt_at <= now()))
           OR (status = 'RUNNING' AND lease_expires_at < now())
         )
         ORDER BY created_at
         FOR UPDATE SKIP LOCKED
         LIMIT 1`,
      );
      const row = selected.rows[0];
      if (!row) {
        await client.query('COMMIT');
        return null;
      }
      const updated = await client.query<Record<string, unknown>>(
        `UPDATE scan_jobs
         SET status = 'RUNNING',
             lease_owner = $2,
             lease_expires_at = now() + ($3 * interval '1 second'),
             started_at = COALESCE(started_at, now()),
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [row.id, workerId, leaseSeconds],
      );
      await client.query('COMMIT');
      const claimed = updated.rows[0];
      return claimed ? rowToScanJob(claimed) : null;
    } catch (error) {
      await safeRollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  async update(job: ScanJob): Promise<void> {
    await this.pool.query(
      `UPDATE scan_jobs
       SET status = $2, stage = $3, progress = $4, attempt = $5,
           next_attempt_at = $6, lease_owner = $7, lease_expires_at = $8,
           watermark = $9, started_at = $10, completed_at = $11,
           last_error = $12, updated_at = $13
       WHERE id = $1`,
      [
        job.id,
        job.status,
        job.stage,
        job.progress,
        job.attempt,
        job.nextAttemptAt,
        job.leaseOwner,
        job.leaseExpiresAt,
        job.watermark,
        job.startedAt,
        job.completedAt,
        job.lastError,
        job.updatedAt,
      ],
    );
  }

  async renewLease(jobId: string, workerId: string, leaseSeconds = 60): Promise<void> {
    const result = await this.pool.query<{ id: string }>(
      `UPDATE scan_jobs
       SET lease_expires_at = now() + ($3 * interval '1 second'), updated_at = now()
       WHERE id = $1 AND status = 'RUNNING' AND lease_owner = $2
       RETURNING id`,
      [jobId, workerId, leaseSeconds],
    );
    if (result.rows.length !== 1) throw new Error(`Scan job ${jobId} lease is no longer owned.`);
  }

  async listScopeWorkspaceIds(scopeId: string): Promise<string[]> {
    const result = await this.pool.query<{ workspace_id: string }>(
      `SELECT workspace_id::text
       FROM workspace_scope_entries
       WHERE scope_id = $1 AND state = 'ACTIVE'
       ORDER BY created_at, id`,
      [scopeId],
    );
    return result.rows.map(({ workspace_id }) => workspace_id);
  }

  async listBatches(jobId: string): Promise<ScanBatchRecord[]> {
    const result = await this.pool.query<{
      id: string;
      provider_scan_id: string | null;
      status: string;
      workspace_ids: string[];
      error_code: string | null;
    }>(
      `SELECT id, provider_scan_id, status, workspace_ids, error_code
       FROM scan_batches
       WHERE scan_job_id = $1
       ORDER BY created_at, id`,
      [jobId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      providerScanId: row.provider_scan_id,
      status: row.status,
      workspaceIds: row.workspace_ids,
      errorCode: row.error_code,
    }));
  }

  async createBatch(jobId: string, workspaceIds: string[]): Promise<ScanBatchRecord> {
    const timestamp = new Date().toISOString();
    const batch: ScanBatchRecord = {
      id: `scan-batch-${crypto.randomUUID()}`,
      providerScanId: null,
      status: 'STARTING',
      workspaceIds,
      errorCode: null,
    };
    await this.pool.query(
      `INSERT INTO scan_batches
         (id, scan_job_id, workspace_ids, status, attempt, created_at, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, 0, $5, $5)`,
      [batch.id, jobId, JSON.stringify(workspaceIds), batch.status, timestamp],
    );
    return batch;
  }

  async updateBatch(
    batchId: string,
    input: { providerScanId?: string; status: string; errorCode?: string | null },
  ): Promise<void> {
    await this.pool.query(
      `UPDATE scan_batches
       SET provider_scan_id = COALESCE($2, provider_scan_id), status = $3,
           error_code = $4, updated_at = now()
       WHERE id = $1`,
      [batchId, input.providerScanId ?? null, input.status, input.errorCode ?? null],
    );
  }

  async isCancelled(jobId: string): Promise<boolean> {
    const result = await this.pool.query<{ status: string }>(
      'SELECT status FROM scan_jobs WHERE id = $1',
      [jobId],
    );
    return result.rows[0]?.status === 'CANCELLED';
  }

  async persistScanResult(
    job: ScanJob,
    result: MetadataScanResult,
    reportEvidence: ReportEvidence[] = [],
  ): Promise<void> {
    const client = await this.pool.connect();
    const retrievedAt = new Date().toISOString();

    try {
      await client.query('BEGIN');
      const scope = await client.query<{ tenant_id: string }>(
        `SELECT tenant_id FROM workspace_scopes WHERE id=$1 AND status='ACTIVE'
         AND EXISTS (SELECT FROM scan_jobs WHERE id=$2 AND scope_id=$1) FOR UPDATE`,
        [job.scopeId, job.id],
      );
      const tenantId = scope.rows[0]?.tenant_id;
      if (!tenantId) throw new Error(`Workspace scope ${job.scopeId} does not exist.`);

      const membership = await client.query<{ workspace_id: string }>(
        "SELECT workspace_id FROM workspace_scope_entries WHERE scope_id=$1 AND state='ACTIVE' FOR SHARE",
        [job.scopeId],
      );
      const permitted = new Set(membership.rows.map((r) => r.workspace_id));
      const workspaces = scannerWorkspaces(result).filter((w) => permitted.has(w.id));
      if (!workspaces.length)
        throw new Error('No returned workspace belongs to this active scope.');
      // The scanner can include evidence-only upstream workspaces. Retain the
      // external reference on the thin report, never the upstream inventory.
      const payload = JSON.stringify(workspaces);
      const contentHash = createHash('sha256').update(payload).digest('hex');
      await client.query(
        `INSERT INTO scan_snapshots
           (id, scan_job_id, source_type, source_id, retrieved_at, content_hash,
            parser_version, api_version, normalized_payload, warnings, errors, created_at, updated_at)
         VALUES ($1, $2, 'POWER_BI_ADMIN_SCAN', $3, $4, $5, 'metricgraph-scanner-v1',
                 'powerbi-v1.0', $6::jsonb, '[]'::jsonb, $7::jsonb, $4, $4)
         ON CONFLICT (scan_job_id, source_type, source_id, content_hash) DO NOTHING`,
        [
          stableId('snapshot', job.id, result.scanId, contentHash),
          job.id,
          result.scanId,
          retrievedAt,
          contentHash,
          payload,
          JSON.stringify(result.errors),
        ],
      );

      // Serialize overlapping workspace refreshes, including the initial insert.
      for (const id of [...new Set(workspaces.map((w) => w.id))].sort())
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [id]);
      const wrongTenant = await client.query(
        'SELECT 1 FROM fabric_workspaces WHERE workspace_id=ANY($1::uuid[]) AND tenant_id<>$2',
        [workspaces.map((w) => w.id), tenantId],
      );
      if (wrongTenant.rows.length) throw new Error('Workspace tenant mismatch.');
      // Insert every model before any report so a thin report can bind to a shared model that
      // appears later in the same scanner batch. The main pass performs the complete idempotent
      // upsert again with measures and dimensions.
      for (const workspace of workspaces) {
        for (const dataset of workspace.datasets ?? []) {
          const modelProvenance = sourceProvenance(
            'POWER_BI_ADMIN_SCANNER',
            dataset.id,
            retrievedAt,
            result.coverage,
            result.errors.length ? ['Scanner reported incomplete metadata.'] : [],
          );
          await client.query(
            `INSERT INTO semantic_models
               (id, workspace_id, source_id, name, description, endorsement, sensitivity_label,
                owner_id, provenance, created_at, updated_at)
             VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $10)
             ON CONFLICT (workspace_id, source_id) DO UPDATE SET
               name = EXCLUDED.name, description = EXCLUDED.description,
               endorsement = EXCLUDED.endorsement, sensitivity_label = EXCLUDED.sensitivity_label,
               owner_id = EXCLUDED.owner_id, provenance = EXCLUDED.provenance,
               updated_at = EXCLUDED.updated_at`,
            [
              stableId('semantic-model', workspace.id, dataset.id),
              workspace.id,
              dataset.id,
              dataset.name,
              dataset.description ?? null,
              dataset.endorsementDetails?.endorsement ?? null,
              dataset.sensitivityLabel?.labelId ?? null,
              dataset.configuredBy ?? null,
              JSON.stringify(modelProvenance),
              retrievedAt,
            ],
          );
        }
      }

      for (const workspace of workspaces) {
        const provenance = sourceProvenance(
          'POWER_BI_ADMIN_SCANNER',
          workspace.id,
          retrievedAt,
          result.coverage,
          result.errors.length ? ['Scanner reported incomplete metadata.'] : [],
        );
        await client.query(
          `INSERT INTO fabric_workspaces
             (id, tenant_id, workspace_id, display_name, capacity_id, domain_id, state,
              provenance, created_at, updated_at)
           VALUES ($1, $2, $3::uuid, $4, $5::uuid, $6::uuid, $7, $8::jsonb, $9, $9)
           ON CONFLICT (workspace_id) DO UPDATE SET
             display_name = EXCLUDED.display_name, capacity_id = EXCLUDED.capacity_id,
             domain_id = EXCLUDED.domain_id, state = EXCLUDED.state,
             provenance = EXCLUDED.provenance, updated_at = EXCLUDED.updated_at`,
          [
            stableId('fabric-workspace', workspace.id),
            tenantId,
            workspace.id,
            workspace.name,
            workspace.capacityId ?? null,
            workspace.domainId ?? null,
            workspace.state ?? 'Active',
            JSON.stringify(provenance),
            retrievedAt,
          ],
        );

        const modelIds = new Set((workspace.datasets ?? []).map(({ id }) => id));
        for (const dataset of workspace.datasets ?? []) {
          const semanticModelId = stableId('semantic-model', workspace.id, dataset.id);
          await client.query(
            `INSERT INTO semantic_models
               (id, workspace_id, source_id, name, description, endorsement, sensitivity_label,
                owner_id, provenance, created_at, updated_at)
             VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $10)
             ON CONFLICT (workspace_id, source_id) DO UPDATE SET
               name = EXCLUDED.name, description = EXCLUDED.description,
               endorsement = EXCLUDED.endorsement, sensitivity_label = EXCLUDED.sensitivity_label,
               owner_id = EXCLUDED.owner_id, provenance = EXCLUDED.provenance,
               updated_at = EXCLUDED.updated_at`,
            [
              semanticModelId,
              workspace.id,
              dataset.id,
              dataset.name,
              dataset.description ?? null,
              dataset.endorsementDetails?.endorsement ?? null,
              dataset.sensitivityLabel?.labelId ?? null,
              dataset.configuredBy ?? null,
              JSON.stringify({ ...provenance, sourceId: dataset.id }),
              retrievedAt,
            ],
          );
          await client.query('UPDATE semantic_models SET metadata_checksum=$2 WHERE id=$1', [
            semanticModelId,
            createHash('sha256').update(JSON.stringify(dataset)).digest('hex'),
          ]);
          const measureIds = new Map<string, string>();
          const dimensionIds = new Map<string, string>();
          for (const table of dataset.tables ?? []) {
            for (const measure of table.measures ?? []) {
              const sourceId = `${table.name}.${measure.name}`;
              const id = stableId('measure', workspace.id, dataset.id, sourceId);
              measureIds.set(`${table.name}.${measure.name}`.toLocaleLowerCase(), id);
              if (!measureIds.has(measure.name.toLocaleLowerCase())) {
                measureIds.set(measure.name.toLocaleLowerCase(), id);
              }
            }
            for (const column of table.columns ?? []) {
              const sourceId = `${table.name}.${column.name}`;
              const id = stableId('dimension', workspace.id, dataset.id, sourceId);
              dimensionIds.set(`${table.name}.${column.name}`.toLocaleLowerCase(), id);
              if (!dimensionIds.has(column.name.toLocaleLowerCase())) {
                dimensionIds.set(column.name.toLocaleLowerCase(), id);
              }
            }
          }
          for (const table of dataset.tables ?? []) {
            for (const measure of table.measures ?? []) {
              const expression = measure.expression ?? '';
              const sourceId = `${table.name}.${measure.name}`;
              await client.query(
                `INSERT INTO observed_measures
                   (id, semantic_model_id, source_id, table_name, name, description, expression,
                    normalized_expression, format_string, display_folder, hidden, expression_hash,
                    provenance, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $14)
                 ON CONFLICT (semantic_model_id, source_id) DO UPDATE SET
                   name = EXCLUDED.name, description = EXCLUDED.description,
                   expression = EXCLUDED.expression,
                   normalized_expression = EXCLUDED.normalized_expression,
                   format_string = EXCLUDED.format_string, hidden = EXCLUDED.hidden,
                   expression_hash = EXCLUDED.expression_hash, provenance = EXCLUDED.provenance,
                   updated_at = EXCLUDED.updated_at`,
                [
                  stableId('measure', workspace.id, dataset.id, sourceId),
                  semanticModelId,
                  sourceId,
                  table.name,
                  measure.name,
                  measure.description ?? null,
                  expression,
                  normalizedExpression(expression),
                  measure.formatString ?? null,
                  measure.displayFolder ?? null,
                  measure.isHidden ?? false,
                  createHash('sha256').update(normalizedExpression(expression)).digest('hex'),
                  JSON.stringify({ ...provenance, sourceId }),
                  retrievedAt,
                ],
              );
            }
            for (const column of table.columns ?? []) {
              const sourceId = `${table.name}.${column.name}`;
              await client.query(
                `INSERT INTO observed_dimensions
                   (id, semantic_model_id, source_id, table_name, column_name, data_type, hidden,
                    provenance, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $9)
                 ON CONFLICT (semantic_model_id, source_id) DO UPDATE SET
                   column_name = EXCLUDED.column_name, data_type = EXCLUDED.data_type,
                   hidden = EXCLUDED.hidden, provenance = EXCLUDED.provenance,
                   updated_at = EXCLUDED.updated_at`,
                [
                  stableId('dimension', workspace.id, dataset.id, sourceId),
                  semanticModelId,
                  sourceId,
                  table.name,
                  column.name,
                  column.dataType ?? 'UNKNOWN',
                  column.isHidden ?? false,
                  JSON.stringify({ ...provenance, sourceId }),
                  retrievedAt,
                ],
              );
            }
          }
          for (const table of dataset.tables ?? []) {
            for (const measure of table.measures ?? []) {
              const sourceId = `${table.name}.${measure.name}`;
              const sourceMeasureId = stableId('measure', workspace.id, dataset.id, sourceId);
              const references = [
                ...(measure.expression ?? '').matchAll(
                  /(?:'([^']+)'|([A-Za-z_][\w ]*))?\[([^\]]+)\]/g,
                ),
              ];
              for (const reference of references) {
                const targetTable = (reference[1] ?? reference[2])?.trim();
                const targetName = reference[3]?.trim();
                if (!targetName) continue;
                const qualified = targetTable
                  ? `${targetTable}.${targetName}`.toLocaleLowerCase()
                  : null;
                const targetMeasureId =
                  (qualified ? measureIds.get(qualified) : undefined) ??
                  measureIds.get(targetName.toLocaleLowerCase());
                const targetDimensionId =
                  (qualified ? dimensionIds.get(qualified) : undefined) ??
                  dimensionIds.get(targetName.toLocaleLowerCase());
                const targetId = targetMeasureId ?? targetDimensionId;
                if (!targetId || targetId === sourceMeasureId) continue;
                const targetType = targetMeasureId ? 'MEASURE' : 'DIMENSION';
                await client.query(
                  `INSERT INTO dependency_observations
                     (id, source_measure_id, target_type, target_id, relationship,
                      provenance, created_at, updated_at)
                   VALUES ($1, $2, $3, $4, 'DEPENDS_ON', $5::jsonb, $6, $6)
                   ON CONFLICT (source_measure_id, target_type, target_id, relationship)
                   DO UPDATE SET provenance = EXCLUDED.provenance, updated_at = EXCLUDED.updated_at`,
                  [
                    stableId('dependency', sourceMeasureId, targetType, targetId),
                    sourceMeasureId,
                    targetType,
                    targetId,
                    JSON.stringify({ ...provenance, sourceId: sourceId }),
                    retrievedAt,
                  ],
                );
              }
            }
          }
        }

        for (const report of workspace.reports ?? []) {
          const reference = reportModelReference(report);
          let modelId =
            reference.id &&
            (!reference.workspaceId || reference.workspaceId === workspace.id) &&
            modelIds.has(reference.id)
              ? stableId('semantic-model', workspace.id, reference.id)
              : null;
          if (!modelId && reference.id && reference.workspaceId) {
            // Never guess the workspace of a thin report from a matching model id.
            const candidate = workspaces.find((w) => w.id === reference.workspaceId);
            if (candidate?.datasets?.some((dataset) => dataset.id === reference.id)) {
              modelId = stableId('semantic-model', candidate.id, reference.id);
            } else {
              const existing = await client.query<{ id: string }>(
                `SELECT sm.id FROM semantic_models sm
                JOIN fabric_workspaces fw ON sm.workspace_id=fw.workspace_id AND sm.updated_at=fw.updated_at
                WHERE sm.source_id=$1 AND fw.workspace_id=$2 AND fw.tenant_id=$3`,
                [reference.id, reference.workspaceId, tenantId],
              );
              modelId = existing.rows[0]?.id ?? null;
            }
          }
          await client.query(
            `INSERT INTO reports
               (id, workspace_id, semantic_model_id, source_id, name, format, endorsement,
                sensitivity_label, owner_id, provenance, created_at, updated_at)
             VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $11)
             ON CONFLICT (workspace_id, source_id) DO UPDATE SET
               semantic_model_id = EXCLUDED.semantic_model_id, name = EXCLUDED.name,
               format = EXCLUDED.format, endorsement = EXCLUDED.endorsement,
               sensitivity_label = EXCLUDED.sensitivity_label, owner_id = EXCLUDED.owner_id,
               provenance = EXCLUDED.provenance, updated_at = EXCLUDED.updated_at`,
            [
              stableId('report', workspace.id, report.id),
              workspace.id,
              modelId,
              report.id,
              report.name,
              report.reportType ?? null,
              report.endorsementDetails?.endorsement ?? null,
              report.sensitivityLabel?.labelId ?? null,
              report.configuredBy ?? null,
              JSON.stringify({ ...provenance, sourceId: report.id }),
              retrievedAt,
            ],
          );
          if (reference.id && reference.workspaceId && reference.workspaceId !== workspace.id) {
            await client.query(
              `INSERT INTO external_evidence_boundaries
                 (id, scope_id, source_item_id, external_workspace_id, external_item_id,
                  boundary_type, status, evidence_only, provenance, created_at, updated_at)
               VALUES ($1, $2, $3, $4::uuid, $5, 'REFERENCED_MODEL', 'OBSERVED', true,
                       $6::jsonb, $7, $7)
               ON CONFLICT (id) DO UPDATE SET provenance = EXCLUDED.provenance,
                 updated_at = EXCLUDED.updated_at`,
              [
                stableId('external-boundary', job.scopeId, report.id, reference.id),
                job.scopeId,
                report.id,
                reference.workspaceId,
                reference.id,
                JSON.stringify({ ...provenance, evidenceOnly: true }),
                retrievedAt,
              ],
            );
          }

          const evidence = reportEvidence.find(
            (candidate) =>
              candidate.workspaceId === workspace.id && candidate.reportId === report.id,
          );
          if (evidence) {
            await this.persistReportEvidence(
              client,
              stableId('report', workspace.id, report.id),
              modelId,
              evidence,
              retrievedAt,
            );
          }
        }

        const workspaceEvidence = reportEvidence.filter(
          (candidate) => candidate.workspaceId === workspace.id,
        );
        const visualCoverage =
          workspaceEvidence.length === 0
            ? 'UNKNOWN'
            : workspace.reports?.some((r) => !workspaceEvidence.some((e) => e.reportId === r.id))
              ? 'PARTIAL'
              : workspaceEvidence.every(({ coverage }) => coverage === 'COMPLETE')
                ? 'COMPLETE'
                : workspaceEvidence.every(({ coverage }) => coverage === 'UNAVAILABLE')
                  ? 'UNAVAILABLE'
                  : 'PARTIAL';
        const limitations = [
          ...result.errors.map(({ message }) => message),
          ...workspaceEvidence.flatMap(({ limitation }) => (limitation ? [limitation] : [])),
        ];

        await client.query(
          `INSERT INTO coverage_observations
             (id, scan_job_id, subject_type, subject_id, inventory, semantic_metadata,
              visual_usage, dependency, restriction_reason, observed_at, created_at, updated_at)
           VALUES ($1, $2, 'WORKSPACE', $3, $4, $4, $5, 'PARTIAL', $6, $7, $7, $7)
           ON CONFLICT (id) DO UPDATE SET inventory = EXCLUDED.inventory,
             semantic_metadata = EXCLUDED.semantic_metadata, visual_usage = EXCLUDED.visual_usage,
             dependency = EXCLUDED.dependency,
             restriction_reason = EXCLUDED.restriction_reason,
             observed_at = EXCLUDED.observed_at, updated_at = EXCLUDED.updated_at`,
          [
            stableId('coverage', job.id, workspace.id),
            job.id,
            workspace.id,
            result.coverage,
            visualCoverage,
            limitations.length > 0 ? limitations.join(' ') : null,
            retrievedAt,
          ],
        );
      }
      await this.finalizeDerivedEvidence(client, job, retrievedAt);
      await client.query('COMMIT');
    } catch (error) {
      await safeRollback(client);
      await client
        .query(
          `UPDATE graph_scope_snapshots SET stale=true WHERE scope_id=$1 AND refreshed_at<=$2
        AND EXISTS(SELECT FROM scan_jobs WHERE id=$3 AND scope_id=$1)`,
          [job.scopeId, retrievedAt, job.id],
        )
        .catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

async function safeRollback(client: PoolClient): Promise<void> {
  try {
    await client.query('ROLLBACK');
  } catch {
    // The original transaction error remains authoritative.
  }
}
