import { syntheticEstate as estate } from '@metricgraph/test-fixtures';

export const groups = {
  clear: [
    ['exact', 'Show Gross Sales.'],
    ['alias', 'Show Sales Before Returns.'],
    ['equivalent', 'Show Gross Sales using the reviewed equivalent.'],
    ['period', 'Show Gross Sales YTD.'],
    ['confirmed', 'Show Gross Sales for Finance.'],
    ['east', 'Show Gross Sales in East.'],
    ['west', 'Show Gross Sales in West.'],
    ['historic', 'Show Gross Sales for 2025.'],
    ['empty-import', 'Show Gross Sales.'],
    ['irrelevant-import', 'Show Gross Sales.'],
  ],
  ambiguity: [
    ['missing-date', 'Show Gross Sales.'],
    ['missing-scope', 'Show Gross Sales.'],
    ['west-unbound', 'Show Gross Sales in West.'],
    ['tie', 'Show Gross Sales in West.'],
    ['before', 'Show Gross Sales in West on June 30.'],
    ['boundary', 'Show Gross Sales in West on July 1.'],
    ['region', 'Show Gross Sales by region.'],
    ['customer', 'Show Gross Sales by customer region.'],
    ['shipment', 'Show Gross Sales by shipment destination.'],
    ['inactive', 'Show Gross Sales by shipment destination.'],
  ],
  impact: [
    ['direct', 'Which report directly displays Gross Sales?'],
    ['indirect', 'Which report depends on Gross Sales indirectly?'],
    ['shared', 'Which report shares the Gross Sales model?'],
    ['similar', 'Which report displays a similar metric to Gross Sales?'],
    ['conflict', 'Which report displays a conflicting Gross Sales metric?'],
    ['cycle', 'Which report depends indirectly on Gross Sales despite a cycle?'],
    ['capped', 'Can all Gross Sales usage be listed within one node?'],
    ['partial', 'Is Gross Sales usage complete with partial coverage?'],
    ['broken', 'Which reports display Gross Sales with a missing endpoint?'],
    ['stale', 'Is the list of reports displaying Gross Sales current?'],
  ],
  unsupported: [
    ['unknown', 'Show advertising spend by campaign.'],
    ['wrong-tenant', 'Show Gross Sales.'],
    ['wrong-model', 'Show Gross Sales in the Executive model.'],
    ['drift', 'Show Gross Sales.'],
    ['changed', 'Show Gross Sales.'],
    ['revoked', 'Show Gross Sales.'],
    ['unit', 'Show Gross Sales.'],
    ['approximate', 'Show Net Revenue by region for Finance.'],
    ['many', 'Show Gross Sales by customer region.'],
    ['invalid-period', 'Show Gross Sales MTD.'],
  ],
} as const;

export const cases = Object.entries(groups).flatMap(([group, rows]) =>
  rows.map(([id, description]) => ({ group, id, description })),
);
export function scenario(id: string, description: string) {
  const model = estate.semanticModels.find(
    (m) => m.id === (id === 'wrong-model' ? 'model-executive' : 'model-finance'),
  )!;
  const measures = estate.observedMeasures.filter((m) => m.semanticModelId === model.id);
  const ids = new Set(measures.map((m) => m.id));
  const dimensions = estate.observedDimensions.filter((d) => d.semanticModelId === model.id);
  const region = dimensions.find((d) => d.columnName === 'Region')!;
  if (region)
    dimensions.push({
      ...region,
      id: 'shipment-region',
      sourceId: 'Shipment.Destination',
      tableName: 'Shipment',
      columnName: 'Destination',
    });
  const context = {
    model,
    measures,
    dimensions,
    reports: estate.reports.filter((r) => r.semanticModelId === model.id),
    usage: estate.usageObservations.filter((u) => ids.has(u.measureId)),
  };
  const integrationEvidence =
    id === 'drift'
      ? {
          schemaDrift: [
            {
              layer: 'semantic_model',
              driftType: 'measure_change',
              severity: 'critical' as const,
              table: 'Finance',
              column: 'Gross Sales',
              downstreamImpact: [],
              confidence: 1,
              workspace: 'Finance',
            },
          ],
        }
      : id.endsWith('-import')
        ? {
            ontology: {
              ontologyItem: 'Import',
              version: '1',
              source: 'test',
              entities: id === 'empty-import' ? [] : [{ name: 'Aircraft', properties: [] }],
              relationships: [],
              businessRules: [],
            },
          }
        : {};
  const request = {
    description,
    semanticModelId: model.id,
    confirmedModel: true as const,
    integrationEvidence,
    ...(id === 'missing-date'
      ? {}
      : {
          effectiveDate:
            id === 'historic'
              ? '2025-12-31'
              : id === 'before'
                ? '2026-06-30'
                : id === 'boundary'
                  ? '2026-07-01'
                  : '2026-08-04',
        }),
    ...(id === 'missing-scope'
      ? {}
      : { businessContext: { region: description.includes('West') ? 'West' : 'East' } }),
  };
  return { context, request, authorized: !['wrong-tenant', 'revoked'].includes(id) };
}
