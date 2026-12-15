import { createHash } from 'node:crypto';
import type {
  KpiRegistry,
  RegionPath,
  BindingReview,
  ImplementationBinding,
  KPIConcept,
  KPIContractVersion,
} from '@metricgraph/contracts';
import { syntheticEstate as estate } from './estate.js';

// Separate positive control. No changes to the original Net Revenue or Win Rate evidence.
const gross = estate.observedMeasures.find((m) => m.id === 'measure-gross-sales')!;
const customer = estate.observedDimensions.find((d) => d.id === 'dimension-model-finance-region')!;
const shipment = {
  ...customer,
  id: 'shipment-region',
  sourceId: 'Shipment.Destination',
  tableName: 'Shipment',
  columnName: 'Destination',
};
const source = estate.semanticModels.find((m) => m.id === gross.semanticModelId)!;
export const pilotModel = {
  ...source,
  metadataChecksum: createHash('sha256')
    .update(JSON.stringify([source, gross, customer, shipment]))
    .digest('hex'),
};
export const pilotConcept: KPIConcept = {
  ...estate.kpiConcepts[0]!,
  id: 'kpi-gross-sales',
  name: 'Gross Sales',
  aliases: ['Sales Before Returns'],
  businessQuestion: 'What are sales before returns and discounts?',
  ownerId: 'synthetic-owner',
  stewardId: 'synthetic-steward',
};
const contract: KPIContractVersion = {
  ...estate.contractVersions[0]!,
  id: 'gross-2026',
  kpiConceptId: pilotConcept.id,
  definition: 'Sum of gross sales before deductions.',
  unit: 'USD',
  format: gross.formatString!,
  grain: 'Transaction',
  timeBasis: 'Transaction date',
  limitations: [],
  approverId: 'synthetic-reviewer',
  filters: [],
  exclusions: [],
};
const binding: ImplementationBinding = {
  ...estate.implementationBindings[0]!,
  id: 'binding-gross',
  contractVersionId: contract.id,
  measureId: gross.id,
  conformance: 'EXACT',
  validationState: 'PASSED',
};
const evidence = {
  bindingId: binding.id,
  semanticModelId: source.id,
  sourceId: source.sourceId,
  sourceChecksum: pilotModel.metadataChecksum,
  validFrom: '2026-01-01',
  validTo: null,
  decidedAt: estate.observedAt,
  measureId: gross.id,
};
const review: BindingReview = {
  ...evidence,
  decisionId: 'synthetic-gross-review',
  expressionHash: gross.expressionHash,
  contractVersionId: contract.id,
  variantId: null,
  projectionId: null,
  grain: contract.grain,
  timeBasis: contract.timeBasis,
  unit: contract.unit,
  format: contract.format,
  conformance: 'EXACT',
};
const regionPaths: RegionPath[] = [customer, shipment].map((dim, i) => ({
  ...evidence,
  id: 'path-' + dim.id,
  decisionId: 'synthetic-review-' + dim.id,
  role: i ? 'SHIPMENT_DESTINATION' : 'CUSTOMER_REGION',
  dimensionId: dim.id,
  dimensionSourceId: dim.sourceId,
  active: true,
  direction: 'DIMENSION_TO_FACT',
  cardinality: 'ONE_TO_MANY',
}));

export function demoEvidence(modelId: string) {
  const finance = modelId === pilotModel.id;
  const model = finance ? pilotModel : estate.semanticModels.find((m) => m.id === modelId);
  if (!model) return null;
  const measures = estate.observedMeasures.filter((m) => m.semanticModelId === modelId);
  const ids = new Set(measures.map((m) => m.id));
  const dimensions = estate.observedDimensions.filter((d) => d.semanticModelId === modelId);
  if (finance) dimensions.push(shipment);
  const bindings = estate.implementationBindings.filter((b) => ids.has(b.measureId));
  const versionIds = new Set(bindings.map((b) => b.contractVersionId));
  const conceptIds = new Set(
    estate.contractVersions.filter((v) => versionIds.has(v.id)).map((v) => v.kpiConceptId),
  );
  const related = (v: { kpiConceptId: string }) => conceptIds.has(v.kpiConceptId);
  const registry: KpiRegistry = {
    kpiConcepts: estate.kpiConcepts.filter((c) => conceptIds.has(c.id)),
    contractVersions: estate.contractVersions.filter(related),
    variants: estate.variants.filter(related),
    projections: estate.projections.filter(related),
    contextSlices: estate.contextSlices.filter(related),
    implementationBindings: bindings,
    bindingReviews: [],
    regionPaths: [],
  };
  if (finance) {
    registry.kpiConcepts.push(pilotConcept);
    registry.contractVersions.push(contract);
    bindings.push(binding);
    registry.bindingReviews.push(review);
    registry.regionPaths.push(...regionPaths);
  }
  for (const concept of registry.kpiConcepts.filter((c) =>
    ['kpi-gross-sales', 'kpi-win-rate', 'kpi-net-revenue'].includes(c.id),
  )) {
    registry.contextSlices.push({
      id: 'synthetic-base-' + concept.id,
      createdAt: estate.observedAt,
      updatedAt: estate.observedAt,
      kpiConceptId: concept.id,
      dimensions: { region: ['East', 'West', 'North', 'South'] },
      label: 'Synthetic operating regions',
    });
  }
  return {
    model,
    measures,
    dimensions,
    registry,
    workspaceName: estate.workspaces.find((w) => w.workspaceId === model.workspaceId)?.displayName,
    reports: estate.reports.filter((r) => r.semanticModelId === modelId),
    usage: estate.usageObservations.filter((u) => ids.has(u.measureId)),
  };
}
