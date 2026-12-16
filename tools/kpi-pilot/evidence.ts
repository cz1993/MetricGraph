import type { GraphNode, GraphEdge, ReportConnection } from '@metricgraph/contracts';
import { demoEvidence, syntheticEstate, syntheticProvenance } from '@metricgraph/test-fixtures';
import type { ModelEvidence } from '@metricgraph/domain';
import type { GraphStore } from '@metricgraph/graph';
import { scenario } from './cases.js';

// These extra synthetic records describe the registry and graph planes unavailable to the old planner.
export function registryFixture(id: string, description: string) {
  const { request, context, authorized } = scenario(id, description);
  const data: ModelEvidence = structuredClone(demoEvidence(context.model.id)!);
  const r = data.registry;
  const contract = r.contractVersions.find((c) => c.id === 'gross-2026');
  if (contract) {
    const binding = r.implementationBindings.find((b) => b.id === 'binding-gross')!;
    const review = r.bindingReviews[0]!;
    r.variants.push({
      ...syntheticEstate.variants.find((v) => v.lifecycle === 'APPROVED')!,
      id: 'gross-west',
      kpiConceptId: 'kpi-gross-sales',
      name: 'West exception',
      scopePredicate: { region: 'West' },
      validFrom: '2026-07-01',
      validTo: null,
      changedClauses: ['exclusions'],
    });
    if (id === 'tie') r.variants.push({ ...r.variants.at(-1)!, id: 'gross-tied' });
    if (['west', 'boundary'].includes(id)) binding.variantId = review.variantId = 'gross-west';
    if (id === 'equivalent') binding.conformance = review.conformance = 'EQUIVALENT';
    if (id === 'period') {
      r.projections.push({
        ...syntheticEstate.projections[0]!,
        id: 'gross-ytd',
        kpiConceptId: 'kpi-gross-sales',
        type: 'YTD',
        name: 'Gross Sales YTD',
      });
      binding.projectionId = review.projectionId = 'gross-ytd';
    }
    if (id === 'historic') {
      r.contractVersions.push({
        ...contract,
        id: 'gross-2025',
        validFrom: '2025-01-01',
        validTo: '2025-12-31',
      });
      binding.contractVersionId = review.contractVersionId = 'gross-2025';
      review.validFrom = '2025-01-01';
    }
    if (id === 'changed') data.model.metadataChecksum = 'a'.repeat(64);
    if (id === 'unit') review.unit = 'Percent';
    if (id === 'inactive') r.regionPaths[1]!.active = false;
    if (id === 'many') r.regionPaths[0]!.cardinality = 'MANY_TO_MANY';
  }
  return { request, data, authorized };
}

export function impactFixture(id: string) {
  const time = syntheticEstate.observedAt;
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  function node(key: string, kind: string) {
    nodes.push({
      id: key,
      kind,
      label: key,
      sourceRecordId: key,
      sourceRecordVersion: time,
      properties: {},
      layout: { x: 0, y: 0, z: 0 },
      projectionCheckpoint: 1,
      createdAt: time,
      updatedAt: time,
    });
  }
  function edge(key: string, sourceNodeId: string, targetNodeId: string, type: string) {
    edges.push({
      id: key,
      sourceNodeId,
      targetNodeId,
      type,
      properties: type === 'DISPLAYS' ? { direct: true } : {},
      provenance: syntheticProvenance(key),
      projectionCheckpoint: 1,
      createdAt: time,
      updatedAt: time,
    });
  }
  const focus = 'measure-gross-sales';
  node(focus, 'ObservedMeasure');
  node('finance', 'SemanticModel');
  for (const label of ['direct', 'indirect', 'shared', 'similar', 'conflict'])
    node('report-' + label, 'Report');
  for (const label of ['derived', 'peer', 'different']) node(label, 'ObservedMeasure');
  edge('display-direct', 'report-direct', focus, 'DISPLAYS');
  edge('display-indirect', 'report-indirect', 'derived', 'DISPLAYS');
  edge('depends', 'derived', focus, 'DEPENDS_ON');
  edge('defined', focus, 'finance', 'DEFINED_IN');
  edge('shared', 'report-shared', 'finance', 'BINDS_TO');
  edge('comparison', focus, 'peer', 'SIMILAR_TO');
  edge('display-similar', 'report-similar', 'peer', 'DISPLAYS');
  edge('conflict', 'different', focus, 'CONFLICTS_WITH');
  edge('display-conflict', 'report-conflict', 'different', 'DISPLAYS');
  if (id === 'cycle') edge('cycle', focus, 'derived', 'DEPENDS_ON');
  if (id === 'partial') edges[0]!.provenance.coverageState = 'PARTIAL';
  if (id === 'broken')
    nodes.splice(
      nodes.findIndex((n) => n.id === 'report-direct'),
      1,
    );
  const store: GraphStore = {
    nodes,
    edges,
    limitations: id === 'stale' ? ['Stale projection.'] : [],
  };
  const kinds: Record<string, ReportConnection['kind']> = {
    indirect: 'DEPENDENCY',
    cycle: 'DEPENDENCY',
    shared: 'SHARED_MODEL',
    similar: 'SIMILAR',
    conflict: 'CONFLICT',
  };
  return { store, focus, kind: kinds[id] ?? 'DIRECT', limit: id === 'capped' ? 1 : 100 };
}
