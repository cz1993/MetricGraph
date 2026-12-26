import { createHash } from 'node:crypto';
import { wwiModels } from './wwi/index.js';
import { buildLineage } from '@metricgraph/graph';
import type {
  LineageIndexItem,
  LineageReport,
  ModelLineage,
  VisualBinding,
} from '@metricgraph/contracts';
import type { ObservedDimension, ModelRelationship } from '@metricgraph/contracts';
import { syntheticEstate as estate, syntheticProvenance } from './estate.js';

// Extra physical inputs for the lineage demonstration. Keep the original
// benchmark estate and the reviewed KPI controls unchanged.
export const financeColumns: ObservedDimension[] = [
  'Gross Sales',
  'Returns',
  'Discounts',
  'Rebates',
  'Date',
  'Region',
].map((columnName, i) => {
  const id = 'sales-column-' + i;
  return {
    id,
    sourceId: 'Sales.' + columnName,
    semanticModelId: 'model-finance',
    tableName: 'Sales',
    columnName,
    dataType: i < 4 ? 'decimal' : i === 4 ? 'dateTime' : 'string',
    hidden: false,
    provenance: syntheticProvenance(id),
    createdAt: estate.observedAt,
    updatedAt: estate.observedAt,
  };
});
export const financeLinks: ModelRelationship[] = ['Date', 'Region'].map((name) => ({
  name: 'Sales by ' + name,
  fromTable: 'Sales',
  fromColumn: name,
  toTable: name,
  toColumn: name,
  active: true,
}));
export const ledgerSource = {
  id: 'demo-ledger',
  connector: 'Sql',
  database: 'Sales ledger',
  server: 'erp.example',
};
export const ledgerTables = ['Sales', 'Date', 'Region'];

export function demoLineageModels(): LineageIndexItem[] {
  const projects: LineageIndexItem[] = wwiModels.map(
    ({
      scopeId,
      scopeName,
      workspaceName,
      workspaceId,
      modelId,
      sourceId,
      name,
      observedAt,
      stale,
      synthetic,
      sources,
    }) => ({
      scopeId,
      scopeName,
      workspaceName,
      workspaceId,
      modelId,
      sourceId,
      name,
      observedAt,
      stale,
      synthetic,
      sources,
    }),
  );
  const rest = estate.semanticModels
    .filter((m) => !projects.some((p) => p.modelId === m.id))
    .map((m) => ({
      sources:
        m.id === 'model-finance'
          ? [
              {
                id: 'source:' + ledgerSource.id,
                name: ledgerSource.database + ' · ' + ledgerSource.server,
              },
            ]
          : [],
      scopeId: 'scope-enterprise-demo',
      scopeName: 'Enterprise KPI scope',
      modelId: m.id,
      name: m.name,
      sourceId: m.sourceId,
      workspaceId: m.workspaceId,
      workspaceName: estate.workspaces.find((w) => w.workspaceId === m.workspaceId)!.displayName,
      observedAt: estate.observedAt,
      stale: false,
      synthetic: true,
    }));
  return [...projects, ...rest];
}

export function demoLineage(modelId: string): ModelLineage | null {
  const wwi = wwiModels.find((m) => m.modelId === modelId);
  if (wwi) return structuredClone(wwi);
  const index = demoLineageModels().find((m) => m.modelId === modelId);
  if (!index) return null;
  const measures = estate.observedMeasures.filter((m) => m.semanticModelId === modelId);
  const finance = modelId === 'model-finance';
  const dimensions = estate.observedDimensions.filter((m) => m.semanticModelId === modelId);
  if (finance) dimensions.push(...financeColumns);
  const measureIds = new Set(measures.map((m) => m.id));
  const dimensionIds = new Set(dimensions.map((d) => d.id));
  const boundReports = estate.reports.filter((r) => r.semanticModelId === modelId);
  const fields = new Map<string, VisualBinding[]>();
  for (const obs of [...estate.usageObservations, ...estate.dimensionUsageObservations]) {
    if (!obs.direct || !obs.pageId || !obs.visualId) continue;
    const binding: VisualBinding =
      'measureId' in obs
        ? { kind: 'MEASURE', fieldId: obs.measureId, role: obs.visualRole }
        : { kind: 'DIMENSION', fieldId: obs.dimensionId, role: obs.visualRole };
    if (!(binding.kind === 'MEASURE' ? measureIds : dimensionIds).has(binding.fieldId)) continue;
    const key = JSON.stringify([obs.reportId, obs.pageId, obs.visualId]);
    const list = fields.get(key) ?? [];
    list.push(binding);
    fields.set(key, list);
  }
  const reports: LineageReport[] = boundReports.map((r) => ({
    id: r.id,
    name: r.name,
    coverage: r.provenance.coverageState,
    visuals: estate.reportPages
      .filter((p) => p.reportId === r.id)
      .flatMap((p) =>
        estate.reportVisuals
          .filter((v) => v.reportPageId === p.id)
          .flatMap((v) => {
            const bindings = fields.get(JSON.stringify([r.id, p.id, v.id]));
            return bindings
              ? [
                  {
                    pageId: p.id,
                    pageName: p.displayName,
                    id: v.id,
                    name: v.title ?? v.name,
                    type: v.visualType,
                    fields: bindings,
                  },
                ]
              : [];
          }),
      ),
  }));
  const id = 'source:' + ledgerSource.id;
  const preparation = {
    id: 'dataflow:demo-sales-preparation',
    kind: 'Dataflow' as const,
    name: 'Prepare sales',
    connector: 'Fabric dataflow',
    upstream: [id],
  };
  const sources = {
    assets: finance
      ? [
          {
            id,
            kind: 'Source' as const,
            name: ledgerSource.database + ' · ' + ledgerSource.server,
            connector: ledgerSource.connector,
            upstream: [],
          },
          preparation,
        ]
      : [],
    inputs: finance ? [preparation.id] : [],
    tables: [...new Set([...measures, ...dimensions].map((d) => d.tableName))].map((name) => ({
      name,
      sourceIds: finance && ledgerTables.includes(name) ? [preparation.id] : [],
    })),
    relationships: finance ? financeLinks : [],
    gaps: finance ? [] : ['This synthetic model has no upstream or relationship evidence.'],
  };
  const checksum = createHash('sha256')
    .update(JSON.stringify([sources, measures, dimensions, reports]))
    .digest('hex');
  return buildLineage(index, checksum, sources, measures, dimensions, reports);
}
