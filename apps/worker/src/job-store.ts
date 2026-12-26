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
import { saveLineage, scanLineages, type ScanLineage } from './lineage-records.js';
import {
  scopedDatasources,
  sourceInventory,
  type SourceWorkspace,
  type SourceDataset,
  type MetadataScanResult,
  type ParsedVisualUsage,
} from '@metricgraph/fabric-connector';
import {
  fieldIndex,
  projectRegistryGraph,
  type DimensionUsageProjection,
} from '@metricgraph/graph';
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

interface ScannerWorkspace extends SourceWorkspace {
  id: string;
  name: string;
  capacityId?: string;
  domainId?: string;
  state?: string;
  datasets?: ScannerDataset[];
  reports?: ScannerReport[];
}

interface ScannerDataset extends SourceDataset {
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
  isHidden?: boolean;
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

interface ScanEvidence {
  result: MetadataScanResult;
  reportEvidence: ReportEvidence[];
}

interface ReceivedBatch extends ScanEvidence {
  observedAt: string;
}

interface StagedBatch extends ScanEvidence {
  batchId: string;
  workspaceIds: string[];
}

// Keep the exact provider field order for source checksums. JSONB objects
// reorder keys, so store this versioned snapshot as a JSON string.
const stagedSnapshot = `s.scan_job_id=b.scan_job_id AND s.source_id=b.id
  AND s.source_type='SCAN_BATCH_V1' AND s.parser_version='metricgraph-scanner-v1'
  AND s.content_hash=encode(sha256(convert_to(s.normalized_payload #>> '{}','UTF8')),'hex')`;

// Recheck under the overlap locks before publication. A provider request
// started before a different scope refreshed the workspace may carry old data.
const supersededBatch = `EXISTS (
  SELECT FROM jsonb_array_elements_text(b.workspace_ids) AS assigned(id)
  JOIN fabric_workspaces fw ON fw.workspace_id=assigned.id::uuid
  WHERE fw.updated_at>=date_trunc('milliseconds', b.created_at)
)`;

function hasExactWorkspaces(ids: string[], workspaces: ScannerWorkspace[]) {
  const actual = new Set(workspaces.map((w) => w.id));
  return (
    actual.size === workspaces.length &&
    actual.size === ids.length &&
    ids.every((id) => actual.has(id))
  );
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
    observedAt: string,
    publishedAt: string,
  ): Promise<void> {
    const measures = semanticModelId
      ? await client.query<{ id: string; table_name: string; name: string }>(
          'SELECT id, table_name, name FROM observed_measures WHERE semantic_model_id = $1 AND updated_at = $2',
          [semanticModelId, publishedAt],
        )
      : { rows: [] };
    const dimensions = semanticModelId
      ? await client.query<{ id: string; table_name: string; column_name: string }>(
          'SELECT id, table_name, column_name FROM observed_dimensions WHERE semantic_model_id = $1 AND updated_at = $2',
          [semanticModelId, publishedAt],
        )
      : { rows: [] };
    const match = fieldIndex([
      ...measures.rows.map((row) => ({
        id: row.id,
        table: row.table_name,
        name: row.name,
        kind: 'MEASURE' as const,
      })),
      ...dimensions.rows.map((row) => ({
        id: row.id,
        table: row.table_name,
        name: row.column_name,
        kind: 'DIMENSION' as const,
      })),
    ]);
    const bindings = evidence.observations.flatMap((observation) => {
      const matched = match(observation.entity, observation.field, observation.fieldKind);
      if (
        !matched ||
        observation.pageSourceId === 'unknown-page' ||
        observation.visualSourceId === 'unknown-visual'
      )
        return [];
      return [{ observation, matched }];
    });
    if (bindings.length < evidence.observations.length) {
      evidence.coverage = 'PARTIAL';
      evidence.limitation = [
        evidence.limitation,
        'Some visual bindings could not be matched to model fields.',
      ]
        .filter(Boolean)
        .join(' ');
    }
    const provenance = sourceProvenance(
      'FABRIC_REPORT_DEFINITION',
      evidence.reportId,
      observedAt,
      evidence.coverage,
      evidence.limitation ? [evidence.limitation] : [],
    );
    const persistedPages = new Set<string>();
    const persistedVisuals = new Set<string>();
    for (const { observation, matched } of bindings) {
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
           VALUES ($1, $2, $3, $3, $7, false, $4, $5::jsonb, $6, $6)
           ON CONFLICT (report_id, source_id) DO UPDATE SET display_name=EXCLUDED.display_name,
             provenance = EXCLUDED.provenance, updated_at = EXCLUDED.updated_at`,
          [
            pageId,
            reportId,
            observation.pageSourceId,
            persistedPages.size,
            JSON.stringify(provenance),
            publishedAt,
            observation.pageName ?? observation.pageSourceId,
          ],
        );
        persistedPages.add(pageId);
      }
      if (!persistedVisuals.has(visualId)) {
        await client.query(
          `INSERT INTO report_visuals
             (id, report_page_id, source_id, name, title, visual_type, hidden,
              provenance, created_at, updated_at)
           VALUES ($1, $2, $3, $3, NULL, $6, false, $4::jsonb, $5, $5)
           ON CONFLICT (report_page_id, source_id) DO UPDATE SET visual_type=EXCLUDED.visual_type,
             provenance = EXCLUDED.provenance, updated_at = EXCLUDED.updated_at`,
          [
            visualId,
            pageId,
            observation.visualSourceId,
            JSON.stringify(provenance),
            publishedAt,
            observation.visualType ?? 'UNKNOWN',
          ],
        );
        persistedVisuals.add(visualId);
      }

      if (observation.fieldKind === 'MEASURE') {
        const measureId = matched.id;
        const roleClass = usageClass(observation.role);
        await client.query(
          `INSERT INTO usage_observations
             (id, measure_id, report_id, page_id, visual_id, visual_role, usage_class,
              direct, provenance, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $10, $8::jsonb, $9, $9)
           ON CONFLICT (id) DO UPDATE SET visual_role = EXCLUDED.visual_role,
             direct=EXCLUDED.direct,usage_class = EXCLUDED.usage_class, provenance = EXCLUDED.provenance,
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
            publishedAt,
            observation.role !== 'Visual filter',
          ],
        );
      } else {
        const dimensionId = matched.id;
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
            publishedAt,
          ],
        );
      }
    }
  }

  private async finalizeDerivedEvidence(
    client: PoolClient,
    job: ScanJob,
    publishedAt: string,
    scan: ScanLineage,
  ): Promise<boolean> {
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
        `SELECT u.*,p.display_name AS page_name,v.name AS visual_name,v.visual_type FROM usage_observations u
           JOIN report_pages p ON p.id=u.page_id AND p.report_id=u.report_id AND p.updated_at=u.updated_at
           JOIN report_visuals v ON v.id=u.visual_id AND v.report_page_id=p.id AND v.updated_at=u.updated_at
           JOIN reports r ON r.id=u.report_id AND u.updated_at=r.updated_at AND r.workspace_id ${scopeFilter}
           JOIN fabric_workspaces rw ON rw.workspace_id=r.workspace_id AND rw.updated_at=r.updated_at
           JOIN observed_measures om ON om.id = u.measure_id AND om.semantic_model_id=r.semantic_model_id
           JOIN semantic_models sm ON sm.id = om.semantic_model_id AND om.updated_at=sm.updated_at
           WHERE sm.workspace_id ${scopeFilter} AND sm.updated_at=(SELECT updated_at FROM fabric_workspaces w WHERE w.workspace_id=sm.workspace_id)`,
        [job.scopeId],
      ),
      client.query<Record<string, unknown>>(
        `SELECT u.*,p.display_name AS page_name,v.name AS visual_name,v.visual_type FROM dimension_usage_observations u
           JOIN report_pages p ON p.id=u.page_id AND p.report_id=u.report_id AND p.updated_at=u.updated_at
           JOIN report_visuals v ON v.id=u.visual_id AND v.report_page_id=p.id AND v.updated_at=u.updated_at
           JOIN reports r ON r.id=u.report_id AND u.updated_at=r.updated_at AND r.workspace_id ${scopeFilter}
           JOIN fabric_workspaces rw ON rw.workspace_id=r.workspace_id AND rw.updated_at=r.updated_at
           JOIN observed_dimensions od ON od.id = u.dimension_id AND od.semantic_model_id=r.semantic_model_id
           JOIN semantic_models sm ON sm.id = od.semantic_model_id AND od.updated_at=sm.updated_at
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
      metadataChecksum: String(row.metadata_checksum),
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
    const lineages = scanLineages(
      scan,
      semanticModels,
      measures,
      dimensions,
      reports,
      usageRows.rows,
      dimensionUsageRows.rows,
    );
    const dependencies: DependencyObservation[] = [];
    const measureSet = new Set(measures.map((m) => m.id));
    for (const lineage of lineages) {
      await saveLineage(client, job.id, lineage, publishedAt);
      for (const m of lineage.measures)
        for (const targetId of m.dependencies) {
          const targetType = measureSet.has(targetId) ? 'MEASURE' : 'DIMENSION';
          const id = stableId('dependency', m.id, targetType, targetId);
          const provenance: Provenance = {
            ...sourceProvenance('DAX_REFERENCE_PARSER', m.id, lineage.observedAt, 'PARTIAL', [
              'Static DAX references only.',
            ]),
            evidenceState: 'INFERRED',
          };
          dependencies.push({
            id,
            sourceMeasureId: m.id,
            targetType,
            targetId,
            relationship: 'DEPENDS_ON',
            provenance,
            createdAt: publishedAt,
            updatedAt: publishedAt,
          });
          await client.query(
            `INSERT INTO dependency_observations
            (id, source_measure_id, target_type, target_id, relationship, provenance, created_at, updated_at)
           VALUES ($1,$2,$3,$4,'DEPENDS_ON',$5::jsonb,$6,$6)
           ON CONFLICT (source_measure_id,target_type,target_id,relationship)
           DO UPDATE SET provenance=EXCLUDED.provenance,updated_at=EXCLUDED.updated_at`,
            [id, m.id, targetType, targetId, JSON.stringify(provenance), publishedAt],
          );
        }
    }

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
      result.updatedAt = publishedAt;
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
          publishedAt,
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
        lineages,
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
        publishedAt,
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
    return lineages.some((l) => l.gaps.length > 0);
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
         SET status = 'RUNNING', stage='RESOLVING_SCOPE', progress=0,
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

  async update(job: ScanJob, workerId: string): Promise<void> {
    const failed = job.status === 'FAILED' || job.status === 'RETRY_SCHEDULED';
    const changed = await this.pool.query(
      `WITH owned AS (
        UPDATE scan_jobs SET status=$2,stage=$3,progress=$4,attempt=$5,next_attempt_at=$6,
          lease_owner=CASE WHEN $7 THEN NULL ELSE lease_owner END,
          lease_expires_at=CASE WHEN $7 THEN NULL ELSE now()+interval '60 seconds' END,
          completed_at=$8,last_error=$9,updated_at=now()
        WHERE id=$1 AND status='RUNNING' AND lease_owner=$10 AND lease_expires_at>now()
        RETURNING id,scope_id,started_at
      ), mark_stale AS (
        UPDATE graph_scope_snapshots s SET stale=true FROM owned j
        WHERE $7 AND s.scope_id=j.scope_id AND s.refreshed_at<=j.started_at
      ) SELECT id FROM owned`,
      [
        job.id,
        job.status,
        job.stage,
        job.progress,
        job.attempt,
        job.nextAttemptAt,
        failed,
        job.completedAt,
        job.lastError,
        workerId,
      ],
    );
    // A former owner cannot replace a cancellation, a new lease or a committed scan.
    if (!failed && !changed.rows.length) throw new Error('Scan lease lost.');
  }

  async renewLease(jobId: string, workerId: string, leaseSeconds = 60): Promise<void> {
    const result = await this.pool.query<{ id: string }>(
      `UPDATE scan_jobs
       SET lease_expires_at = now() + ($3 * interval '1 second'), updated_at = now()
       WHERE id = $1 AND status = 'RUNNING' AND lease_owner = $2 AND lease_expires_at>now()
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
       FROM scan_batches b
       WHERE scan_job_id = $1 AND NOT ${supersededBatch} AND (status='RUNNING' OR
         (status IN ('COMPLETED','COMPLETED_WITH_GAPS')
          AND EXISTS(SELECT FROM scan_snapshots s WHERE ${stagedSnapshot})))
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

  async createBatch(
    jobId: string,
    workspaceIds: string[],
    workerId: string,
  ): Promise<ScanBatchRecord> {
    const batch: ScanBatchRecord = {
      id: `scan-batch-${crypto.randomUUID()}`,
      providerScanId: null,
      status: 'STARTING',
      workspaceIds,
      errorCode: null,
    };
    const inserted = await this.pool.query(
      `INSERT INTO scan_batches
         (id, scan_job_id, workspace_ids, status, attempt, created_at, updated_at)
       SELECT $1, id, $3::jsonb, $4, 0, now(), now() FROM scan_jobs
       WHERE id=$2 AND lease_owner=$5 AND status='RUNNING' AND lease_expires_at>now()
       RETURNING id`,
      [batch.id, jobId, JSON.stringify(workspaceIds), batch.status, workerId],
    );
    if (!inserted.rows.length) throw new Error('Scan lease lost.');
    return batch;
  }

  async updateBatch(
    batchId: string,
    input: { providerScanId?: string; status: 'RUNNING' | 'FAILED'; errorCode?: string | null },
    workerId: string,
  ): Promise<void> {
    const changed = await this.pool.query(
      `UPDATE scan_batches
       SET provider_scan_id = COALESCE($2, provider_scan_id), status = $3,
           error_code = $4, updated_at = now()
       WHERE id = $1 AND status IN ('STARTING','RUNNING')
         AND EXISTS(SELECT FROM scan_jobs j WHERE j.id=scan_batches.scan_job_id
           AND j.lease_owner=$5 AND j.status='RUNNING' AND j.lease_expires_at>now())
       RETURNING id`,
      [batchId, input.providerScanId ?? null, input.status, input.errorCode ?? null, workerId],
    );
    if (!changed.rows.length) throw new Error('Scan batch or lease changed.');
  }

  async isCancelled(jobId: string): Promise<boolean> {
    const result = await this.pool.query<{ status: string }>(
      'SELECT status FROM scan_jobs WHERE id = $1',
      [jobId],
    );
    return result.rows[0]?.status === 'CANCELLED';
  }

  async stageBatch(
    job: ScanJob,
    batch: ScanBatchRecord,
    result: MetadataScanResult,
    evidence: ReportEvidence[],
  ): Promise<'COMPLETED' | 'COMPLETED_WITH_GAPS'> {
    const { workspaceIds } = batch;
    const workspaces = scannerWorkspaces(result).filter((w) => workspaceIds.includes(w.id));
    if (!job.leaseOwner) throw new Error('Scan lease lost.');
    if (!hasExactWorkspaces(workspaceIds, workspaces)) {
      await this.updateBatch(
        batch.id,
        { status: 'FAILED', errorCode: 'WORKSPACE_GAP' },
        job.leaseOwner,
      );
      throw new Error('Scanner did not return each assigned workspace exactly once.');
    }
    const reportEvidence = evidence.filter((e) =>
      workspaces.some((w) => w.id === e.workspaceId && w.reports?.some((r) => r.id === e.reportId)),
    );
    const incomplete =
      result.coverage !== 'COMPLETE' ||
      result.errors.length > 0 ||
      workspaces.some((w) =>
        w.reports?.some(
          (r) =>
            !reportEvidence.some(
              (e) => e.workspaceId === w.id && e.reportId === r.id && e.coverage === 'COMPLETE',
            ),
        ),
      );
    const status = incomplete ? 'COMPLETED_WITH_GAPS' : 'COMPLETED';
    const payload = JSON.stringify({
      batchId: batch.id,
      workspaceIds,
      result: {
        scanId: result.scanId,
        synthetic: result.synthetic ?? false,
        datasources: scopedDatasources(workspaces, result.datasources ?? []),
        modelRelationships: (result.modelRelationships ?? []).filter((e) =>
          workspaces.some(
            (w) => w.id === e.workspaceId && w.datasets?.some((d) => d.id === e.datasetId),
          ),
        ),
        coverage: result.coverage,
        workspaces,
        errors: result.errors.filter(
          (e) => e.workspaceId === null || workspaceIds.includes(e.workspaceId),
        ),
      },
      reportEvidence,
    } satisfies StagedBatch);
    const hash = createHash('sha256').update(payload).digest('hex');
    // A completed batch must always have its durable receipt. No provider
    // network request runs while a database transaction is held.
    const staged = await this.pool.query(
      `WITH owned AS (
        SELECT j.id FROM scan_jobs j JOIN workspace_scopes ws ON ws.id=j.scope_id
        WHERE j.id=$1 AND ws.id=$2 AND ws.status='ACTIVE' AND j.lease_owner=$3
          AND j.status='RUNNING' AND j.lease_expires_at>now()
          AND (SELECT count(*) FROM workspace_scope_entries e WHERE e.scope_id=ws.id
               AND e.state='ACTIVE' AND e.workspace_id=ANY($4::uuid[]))=cardinality($4::uuid[])
        FOR UPDATE OF j
      ), finished AS (
        UPDATE scan_batches b SET status=$5,error_code=$6,updated_at=now()
        FROM owned WHERE b.scan_job_id=owned.id AND b.id=$7 AND b.provider_scan_id=$8
          AND b.workspace_ids=to_jsonb($4::uuid[]) AND b.status='RUNNING'
        RETURNING b.id, b.scan_job_id
      )
      INSERT INTO scan_snapshots(id,scan_job_id,source_type,source_id,retrieved_at,content_hash,
        parser_version,api_version,normalized_payload,created_at,updated_at)
      SELECT $9,scan_job_id,'SCAN_BATCH_V1',id,now(),$10,'metricgraph-scanner-v1',
        'powerbi-v1.0',to_jsonb($11::text),now(),now() FROM finished RETURNING id`,
      [
        job.id,
        job.scopeId,
        job.leaseOwner,
        workspaceIds,
        status,
        incomplete ? 'COVERAGE_GAP' : null,
        batch.id,
        result.scanId,
        stableId('stage', job.id, batch.id),
        hash,
        payload,
      ],
    );
    if (!staged.rows.length) throw new Error('Scan batch, lease or scope changed before staging.');
    return status;
  }

  private async readBatches(
    client: PoolClient,
    job: ScanJob,
    workerId: string,
    batchIds: string[],
  ): Promise<ReceivedBatch[]> {
    const owned = await client.query(
      `SELECT id FROM scan_jobs WHERE id=$1 AND scope_id=$2
       AND status='RUNNING' AND lease_owner=$3 AND lease_expires_at>now() FOR UPDATE`,
      [job.id, job.scopeId, workerId],
    );
    if (!owned.rows.length) throw new Error('Scan lease lost.');
    const selected = await client.query<{
      id: string;
      workspace_ids: string[];
      provider_scan_id: string;
      payload: string;
      retrieved_at: Date;
      superseded: boolean;
      status: string;
    }>(
      `SELECT b.id,b.workspace_ids,b.provider_scan_id,b.status,s.retrieved_at,s.normalized_payload AS payload,
        ${supersededBatch} AS superseded
       FROM scan_batches b JOIN scan_snapshots s ON ${stagedSnapshot}
       WHERE b.scan_job_id=$1 AND b.id=ANY($2::text[]) AND b.status IN ('COMPLETED','COMPLETED_WITH_GAPS')
       ORDER BY array_position($2::text[],b.id) FOR SHARE OF b,s`,
      [job.id, batchIds],
    );
    const hasGaps = selected.rows.some((row) => row.status === 'COMPLETED_WITH_GAPS');
    if (
      !batchIds.length ||
      selected.rows.length !== batchIds.length ||
      job.status !== (hasGaps ? 'COMPLETED_WITH_GAPS' : 'COMPLETED')
    )
      throw new Error('Missing or inconsistent scan batches.');
    return selected.rows.map((row) => {
      if (row.superseded) throw new Error('Another scope superseded this batch. Fetch it again.');
      const saved = JSON.parse(row.payload) as StagedBatch;
      if (
        saved.batchId !== row.id ||
        saved.result.scanId !== row.provider_scan_id ||
        JSON.stringify(saved.workspaceIds) !== JSON.stringify(row.workspace_ids) ||
        !hasExactWorkspaces(row.workspace_ids, scannerWorkspaces(saved.result))
      ) {
        throw new Error('Staged scan does not match the assigned batch.');
      }
      return { ...saved, observedAt: timestamp(row.retrieved_at) };
    });
  }

  async publishBatches(job: ScanJob, workerId: string, batchIds: string[]): Promise<void> {
    return this.publish(job, { workerId, batchIds });
  }

  async persistScanResult(
    job: ScanJob,
    result: MetadataScanResult,
    reportEvidence: ReportEvidence[] = [],
  ): Promise<void> {
    return this.publish(job, { result, reportEvidence });
  }

  private async publish(
    job: ScanJob,
    source: ScanEvidence | { workerId: string; batchIds: string[] },
  ): Promise<void> {
    const client = await this.pool.connect();
    let publishedAt = new Date().toISOString();

    try {
      await client.query('BEGIN');
      const scope = await client.query<{ tenant_id: string; name: string }>(
        `SELECT tenant_id,name FROM workspace_scopes WHERE id=$1 AND status='ACTIVE'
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
      // Serialize overlapping workspace refreshes, including the initial insert.
      for (const id of [...permitted].sort())
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [id]);
      // Use the same database clock as batch creation. Publish each refresh
      // under a distinct millisecond even when scopes finish together.
      const clock = await client.query<{ published: Date }>(
        `SELECT greatest(clock_timestamp(), max(updated_at) + interval '1 millisecond') AS published
         FROM fabric_workspaces WHERE workspace_id=ANY($1::uuid[])`,
        [[...permitted]],
      );
      publishedAt = timestamp(clock.rows[0]!.published);
      const staged = 'batchIds' in source;
      const batches = staged
        ? await this.readBatches(client, job, source.workerId, source.batchIds)
        : [{ ...source, observedAt: publishedAt }];
      const sources = new Map<string, ReceivedBatch>();
      const workspaces: ScannerWorkspace[] = [];
      for (const batch of batches) {
        const { result } = batch;
        const returned = scannerWorkspaces(result).filter((w) => staged || permitted.has(w.id));
        for (const workspace of returned) sources.set(workspace.id, batch);
        workspaces.push(...returned);
        // The scanner can include evidence-only upstream workspaces. Retain the
        // external reference on the thin report, never the upstream inventory.
        const payload = JSON.stringify(returned);
        const contentHash = createHash('sha256').update(payload).digest('hex');
        await client.query(
          `INSERT INTO scan_snapshots
           (id, scan_job_id, source_type, source_id, retrieved_at, content_hash,
            parser_version, api_version, normalized_payload, warnings, errors, created_at, updated_at)
         VALUES ($1, $2, 'POWER_BI_ADMIN_SCAN', $3, $4, $5, 'metricgraph-scanner-v1',
                 'powerbi-v1.0', $6::jsonb, '[]'::jsonb, $7::jsonb, $8, $8)
         ON CONFLICT (scan_job_id, source_type, source_id, content_hash) DO NOTHING`,
          [
            stableId('snapshot', job.id, result.scanId, contentHash),
            job.id,
            result.scanId,
            batch.observedAt,
            contentHash,
            payload,
            JSON.stringify(result.errors),
            publishedAt,
          ],
        );
      }
      if (!workspaces.length)
        throw new Error('No returned workspace belongs to this active scope.');
      if (!hasExactWorkspaces([...permitted], workspaces))
        throw new Error('Active workspace membership changed or the scan is incomplete.');

      const wrongTenant = await client.query(
        'SELECT 1 FROM fabric_workspaces WHERE workspace_id=ANY($1::uuid[]) AND tenant_id<>$2',
        [workspaces.map((w) => w.id), tenantId],
      );
      if (wrongTenant.rows.length) throw new Error('Workspace tenant mismatch.');
      // Resolve thin reports only after every batch's measures and dimensions exist.
      const scan: ScanLineage = {
        scopeId: job.scopeId,
        scopeName: scope.rows[0]!.name,
        models: new Map(),
        reports: new Map(),
      };
      const upstream = sourceInventory(
        workspaces,
        (id) => sources.get(id)?.result.datasources ?? [],
      );
      const provenanceByWorkspace = new Map<string, Provenance>();
      for (const workspace of workspaces) {
        const { result, observedAt } = sources.get(workspace.id)!;
        const provenance = sourceProvenance(
          'POWER_BI_ADMIN_SCANNER',
          workspace.id,
          observedAt,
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
            publishedAt,
          ],
        );

        provenanceByWorkspace.set(workspace.id, provenance);
        for (const dataset of workspace.datasets ?? []) {
          const semanticModelId = stableId('semantic-model', workspace.id, dataset.id);
          const relationships = result.modelRelationships?.find(
            (e) => e.workspaceId === workspace.id && e.datasetId === dataset.id,
          );
          const inputs = upstream(workspace.id, dataset, relationships);
          if (result.coverage !== 'COMPLETE' || result.errors.length)
            inputs.gaps.push('Scanner metadata is incomplete.');
          scan.models.set(semanticModelId, {
            sources: inputs,
            workspaceName: workspace.name,
            synthetic: result.synthetic ?? false,
          });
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
              publishedAt,
            ],
          );
          await client.query('UPDATE semantic_models SET metadata_checksum=$2 WHERE id=$1', [
            semanticModelId,
            dataset.scannerChecksum ??
              createHash('sha256').update(JSON.stringify(dataset)).digest('hex'),
          ]);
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
                  table.isHidden || measure.isHidden || false,
                  createHash('sha256').update(normalizedExpression(expression)).digest('hex'),
                  JSON.stringify({ ...provenance, sourceId }),
                  publishedAt,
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
                  table.isHidden || column.isHidden || false,
                  JSON.stringify({ ...provenance, sourceId }),
                  publishedAt,
                ],
              );
            }
          }
        }
      }

      for (const workspace of workspaces) {
        const { result, reportEvidence, observedAt } = sources.get(workspace.id)!;
        const provenance = provenanceByWorkspace.get(workspace.id)!;
        const modelIds = new Set((workspace.datasets ?? []).map(({ id }) => id));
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
              publishedAt,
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
                publishedAt,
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
              observedAt,
              publishedAt,
            );
            scan.reports.set(stableId('report', workspace.id, report.id), evidence.coverage);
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
           VALUES ($1, $2, 'WORKSPACE', $3, $4, $4, $5, 'PARTIAL', $6, $7, $8, $8)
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
            observedAt,
            publishedAt,
          ],
        );
      }
      const lineageGaps = await this.finalizeDerivedEvidence(client, job, publishedAt, scan);
      // readBatches locked this running job. Finish it atomically with the projection.
      if (staged)
        await client.query(
          `UPDATE scan_jobs SET status=$2,stage='COMPLETE',progress=100,lease_owner=NULL,
         lease_expires_at=NULL,next_attempt_at=NULL,watermark=$3,completed_at=now(),last_error=NULL,updated_at=now()
         WHERE id=$1`,
          [job.id, lineageGaps ? 'COMPLETED_WITH_GAPS' : job.status, job.watermark],
        );
      await client.query('COMMIT');
    } catch (error) {
      await safeRollback(client);
      if ('batchIds' in source) throw error;
      await client
        .query(
          `UPDATE graph_scope_snapshots SET stale=true WHERE scope_id=$1 AND refreshed_at<=$2
        AND EXISTS(SELECT FROM scan_jobs WHERE id=$3 AND scope_id=$1)`,
          [job.scopeId, publishedAt, job.id],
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
