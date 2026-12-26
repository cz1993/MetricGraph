import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import type {
  CoverageState,
  LineageReport,
  ModelLineage,
  ModelSources,
  ObservedDimension,
  ObservedMeasure,
  Report,
  SemanticModel,
  VisualBinding,
} from '@metricgraph/contracts';
import { buildLineage } from '@metricgraph/graph';

export interface ScanLineage {
  scopeId: string;
  scopeName: string;
  models: Map<string, { sources: ModelSources; workspaceName: string; synthetic: boolean }>;
  reports: Map<string, CoverageState>;
}

type BindingRow = Record<string, unknown>;

function groupByModel<T extends { semanticModelId: string | null }>(rows: T[]) {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    if (!row.semanticModelId) continue;
    const group = grouped.get(row.semanticModelId) ?? [];
    group.push(row);
    grouped.set(row.semanticModelId, group);
  }
  return grouped;
}

export function scanLineages(
  scan: ScanLineage,
  models: SemanticModel[],
  measures: ObservedMeasure[],
  dimensions: ObservedDimension[],
  reports: Report[],
  usage: BindingRow[],
  dimensionUsage: BindingRow[],
): ModelLineage[] {
  const byReport = new Map<string, Map<string, LineageReport['visuals'][number]>>();
  function bind(row: BindingRow, kind: VisualBinding['kind']) {
    if (
      (!row.direct && row.visual_role !== 'Visual filter') ||
      typeof row.page_id !== 'string' ||
      typeof row.visual_id !== 'string' ||
      typeof row.page_name !== 'string' ||
      typeof row.visual_name !== 'string'
    )
      return;
    const reportId = String(row.report_id);
    const id = String(row.visual_id);
    const visuals = byReport.get(reportId) ?? new Map<string, LineageReport['visuals'][number]>();
    const visual: LineageReport['visuals'][number] = visuals.get(id) ?? {
      pageId: String(row.page_id),
      pageName: String(row.page_name),
      id,
      name: String(row.visual_name),
      type: String(row.visual_type),
      fields: [],
    };
    visual.fields.push({
      fieldId: String(kind === 'MEASURE' ? row.measure_id : row.dimension_id),
      role: String(row.visual_role),
      kind,
    });
    visuals.set(id, visual);
    byReport.set(reportId, visuals);
  }
  for (const row of usage) bind(row, 'MEASURE');
  for (const row of dimensionUsage) bind(row, 'DIMENSION');
  const modelMeasures = groupByModel(measures);
  const modelDimensions = groupByModel(dimensions);
  const modelReports = groupByModel(reports);
  return models.map((m) => {
    const metadata = scan.models.get(m.id)!;
    const bound = (modelReports.get(m.id) ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      coverage: scan.reports.get(r.id) ?? ('UNKNOWN' as const),
      visuals: [...(byReport.get(r.id)?.values() ?? [])],
    }));
    bound.sort((a, b) => a.id.localeCompare(b.id));
    for (const report of bound) {
      report.visuals.sort((a, b) => a.id.localeCompare(b.id));
      for (const visual of report.visuals)
        visual.fields.sort(
          (a, b) => a.fieldId.localeCompare(b.fieldId) || a.role.localeCompare(b.role),
        );
    }
    return buildLineage(
      {
        sources: metadata.sources.assets
          .filter((a) => a.kind === 'Source')
          .map(({ id, name }) => ({ id, name })),
        scopeId: scan.scopeId,
        scopeName: scan.scopeName,
        workspaceId: m.workspaceId,
        workspaceName: metadata.workspaceName,
        modelId: m.id,
        sourceId: m.sourceId,
        name: m.name,
        observedAt: m.provenance.lastObservedAt,
        stale: false,
        synthetic: metadata.synthetic,
      },
      // Keep the ingestion checksum on semantic_models. Review edits also
      // depend on the endpoints, TMDL relationships and current PBIR bindings.
      createHash('sha256')
        .update(JSON.stringify([m.metadataChecksum, metadata.sources, bound]))
        .digest('hex'),
      metadata.sources,
      modelMeasures.get(m.id) ?? [],
      modelDimensions.get(m.id) ?? [],
      bound,
    );
  });
}

// A versioned model snapshot is published alongside the matching graph.
// A failed or superseded publication never replaces a readable snapshot.
export async function saveLineage(
  client: PoolClient,
  jobId: string,
  lineage: ModelLineage,
  publishedAt: string,
) {
  const payload = JSON.stringify({ ...lineage, observedAt: undefined });
  const hash = createHash('sha256').update(payload).digest('hex');
  await client.query(
    `INSERT INTO scan_snapshots
      (id,scan_job_id,source_type,source_id,retrieved_at,content_hash,parser_version,api_version,normalized_payload,created_at,updated_at)
     VALUES ($1,$2,'MODEL_LINEAGE_V1',$3,$4,$5,'metricgraph-lineage-v1','powerbi-v1.0',$6::jsonb,$7,$7)
     ON CONFLICT (scan_job_id,source_type,source_id,content_hash) DO UPDATE SET updated_at=excluded.updated_at,retrieved_at=excluded.retrieved_at`,
    [crypto.randomUUID(), jobId, lineage.modelId, lineage.observedAt, hash, payload, publishedAt],
  );
}
