import type {
  ImplementationBinding,
  KPIConcept,
  KPIContractVersion,
  LineageReport,
  ObservedDimension,
  Report,
  ReportPage,
  ReportVisual,
  SemanticModel,
  UsageObservation,
  WwiSummary,
  Provenance,
} from '@metricgraph/contracts';
import type { DimensionUsageObservation } from '../estate.js';
import snapshot from './snapshot.json' with { type: 'json' };
import { buildModels, makeMeasures } from './models.js';
import { keyMetrics } from './metrics.js';

const { observedAt } = snapshot;
export const wwiData = snapshot.data as unknown as WwiSummary;
export const wwiModels = buildModels(wwiData, observedAt, snapshot.reports as LineageReport[][]);
const base = { createdAt: observedAt, updatedAt: observedAt };
const evidence = (sourceId: string): Provenance => ({
  provider: 'WWI_DEMO',
  sourceId,
  parserVersion: 'wwi-v1',
  apiVersion: 'v1',
  evidenceState: 'OBSERVED',
  confidence: 1,
  coverageState: 'COMPLETE',
  coverageLimitations: [],
  firstObservedAt: observedAt,
  lastObservedAt: observedAt,
});

// Project the PBIR read-back into the same catalog, matrix and usage records as
// the wider demo. Page and visual names in PBIR are local to their parent.
function registry() {
  const semanticModels: SemanticModel[] = [],
    reports: Report[] = [],
    reportPages: ReportPage[] = [],
    reportVisuals: ReportVisual[] = [];
  const observedMeasures = (['finance', 'sales', 'operations'] as const).flatMap((m) =>
    makeMeasures(m, observedAt),
  );
  const observedDimensions: ObservedDimension[] = [],
    usageObservations: UsageObservation[] = [],
    dimensionUsageObservations: DimensionUsageObservation[] = [];
  const kpiConcepts: KPIConcept[] = [],
    contractVersions: KPIContractVersion[] = [],
    implementationBindings: ImplementationBinding[] = [];
  for (const model of wwiModels) {
    const { modelId, workspaceId, name } = model;
    semanticModels.push({
      ...base,
      id: modelId,
      workspaceId,
      sourceId: modelId,
      name,
      description: 'Wide World Importers · local Power BI project',
      endorsement: null,
      sensitivityLabel: null,
      ownerId: null,
      metadataChecksum: model.checksum,
      provenance: evidence(modelId),
    });
    for (const d of model.dimensions)
      observedDimensions.push({
        ...base,
        ...d,
        semanticModelId: modelId,
        sourceId: d.tableName + '.' + d.columnName,
        provenance: evidence(d.id),
      });
    for (const r of model.reports) {
      const provenance = evidence(r.id);
      reports.push({
        ...base,
        id: r.id,
        sourceId: r.id,
        name: r.name,
        workspaceId,
        semanticModelId: modelId,
        format: 'PBIR',
        endorsement: null,
        sensitivityLabel: null,
        ownerId: null,
        provenance,
      });
      const pages = new Set<string>();
      for (const v of r.visuals) {
        const pageId = r.id + '-' + v.pageId,
          visualId = pageId + '-' + v.id;
        if (!pages.has(pageId)) {
          reportPages.push({
            ...base,
            id: pageId,
            sourceId: v.pageId,
            reportId: r.id,
            name: v.pageId,
            displayName: v.pageName,
            hidden: false,
            ordinal: pages.size,
            provenance,
          });
          pages.add(pageId);
        }
        reportVisuals.push({
          ...base,
          id: visualId,
          sourceId: v.id,
          reportPageId: pageId,
          name: v.id,
          title: v.name,
          visualType: v.type,
          hidden: false,
          provenance,
        });
        for (const [i, f] of v.fields.entries()) {
          const usage = {
            ...base,
            id: visualId + '-' + i,
            reportId: r.id,
            pageId,
            visualId,
            visualRole: f.role,
            direct: true,
            provenance,
          };
          if (f.kind === 'MEASURE')
            usageObservations.push({
              ...usage,
              measureId: f.fieldId,
              usageClass: 'PRIMARY_QUANTITATIVE',
            });
          else dimensionUsageObservations.push({ ...usage, dimensionId: f.fieldId });
        }
      }
    }
    for (const m of model.measures) {
      if (!keyMetrics.has(m.name) || kpiConcepts.some((k) => k.name === 'WWI · ' + m.name))
        continue;
      const id = 'kpi-' + m.id,
        contract = 'contract-' + m.id;
      const domain = model.name.slice(4);
      const time: Record<string, string> = {
        Sales: 'Invoice date',
        Orders: 'Order date',
        Receivables: 'Posting date',
        Inventory: 'Stock snapshot',
        Movements: 'Movement date',
        Purchases: 'Purchase order date',
      };
      const grain: Record<string, string> = {
        Sales: 'Invoice line',
        Orders: 'Order line',
        Receivables: 'Customer transaction',
        Inventory: 'Stock item',
        Movements: 'Stock movement',
        Purchases: 'Purchase order line',
      };
      kpiConcepts.push({
        ...base,
        id,
        name: 'WWI · ' + m.name,
        domain,
        aliases: [],
        businessQuestion: 'How does Wide World Importers calculate ' + m.name + '?',
        ownerId: '',
        stewardId: '',
        lifecycle: 'IN_REVIEW',
        criticality: m.name === 'Net Revenue' ? 'CRITICAL' : 'HIGH',
      });
      contractVersions.push({
        ...base,
        id: contract,
        kpiConceptId: id,
        version: 1,
        definition: m.description ?? m.name + ' in ' + name + '. ' + m.expression,
        numerator: null,
        denominator: null,
        inclusions: [name + ' · ' + m.tableName],
        exclusions: [],
        filters: [],
        grain: grain[m.tableName]!,
        timeBasis: time[m.tableName]!,
        unit: m.formatString?.includes('%')
          ? 'Percent'
          : m.formatString?.includes('$')
            ? 'USD'
            : 'Count',
        format: m.formatString!,
        limitations: ['Local WWI sample. Power BI execution and steward approval pending.'],
        approverId: null,
        lifecycle: 'IN_REVIEW',
        immutable: false,
        validFrom: wwiData.start,
        validTo: null,
        systemFrom: observedAt,
        systemTo: null,
      });
      implementationBindings.push({
        ...base,
        id: 'binding-' + m.id,
        contractVersionId: contract,
        variantId: null,
        projectionId: null,
        measureId: m.id,
        conformance: 'UNKNOWN',
        validationState: 'NOT_RUN',
      });
    }
  }
  return {
    semanticModels,
    observedMeasures,
    observedDimensions,
    reports,
    reportPages,
    reportVisuals,
    usageObservations,
    dimensionUsageObservations,
    kpiConcepts,
    contractVersions,
    implementationBindings,
  };
}
export const wwiRegistry = registry();
