import { demoLineage } from '@metricgraph/test-fixtures';
import { measureNetwork, networkView, type NetworkReview } from './measure-network.js';
import { reachableNodeIds } from './graph.js';

const center = 'measure-net-revenue';
const expanded = { upstream: true, downstream: true, layer: 'combined' } as const;
function setup() {
  const model = demoLineage('model-finance')!;
  const review: NetworkReview = {
    entities: model.tables.map((t) => ({
      name: t.name,
      table: t.name,
      key: '',
      description: '',
      include: true,
    })),
    metrics: [],
    origins: [
      { id: 'source:demo-ledger', bookOfRecord: 'Revenue register', evidence: 'Synthetic review' },
    ],
  };
  return { model, review };
}

it('keeps the calculation centered, preserving the source chain, proposal and exact visual context', () => {
  const { model, review } = setup();
  const before = structuredClone(model);
  const graph = measureNetwork(model, center, review);
  const full = networkView(graph, expanded);
  const direct = networkView(graph, { ...expanded, upstream: false, downstream: false });
  const solid = networkView(graph, { ...expanded, layer: 'lineage' });
  expect(full.focusNodeId).toBe('ObservedMeasure:' + center);
  expect(direct.focusNodeId).toEqual(full.focusNodeId);
  expect(direct.nodes.map((n) => n.label)).toContain('Primary KPI');
  expect(direct.nodes.map((n) => n.label)).not.toContain('Performance trend');
  expect(direct.nodes.some((n) => n.kind === 'SourceAsset')).toBe(false);
  expect(solid.nodes.some((n) => n.kind === 'OntologyEntity')).toBe(false);
  const upstream = reachableNodeIds(solid, solid.focusNodeId, 'UPSTREAM');
  expect(solid.nodes.filter((n) => upstream.has(n.id)).map((n) => n.label)).toEqual(
    expect.arrayContaining([
      'Gross Sales',
      'Returns',
      'Discounts',
      'Rebates',
      'Sales table',
      'Sales ledger · erp.example',
      'Prepare sales',
      'Revenue register',
    ]),
  );
  expect(solid.nodes.find((n) => n.kind === 'BookOfRecord')!.properties).toMatchObject({
    status: 'Proposed',
    evidence: 'Synthetic review',
  });
  const visuals = full.nodes.filter((n) => n.kind === 'ReportVisual');
  expect(visuals.map((n) => n.label)).toEqual([
    'Primary KPI',
    'Performance trend',
    'Dimensional detail',
  ]);
  expect(visuals[1]!.properties).toMatchObject({
    report: 'Finance Monthly',
    page: 'Summary',
    dimensions: 'Region.Region (Series)',
  });
  expect(full.edges).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        sourceNodeId: 'ObservedMeasure:measure-net-revenue-ytd',
        type: 'BOUND_TO_VISUAL',
        targetNodeId: visuals[1]!.id,
      }),
      expect.objectContaining({
        sourceNodeId: 'OntologyEntity:Sales',
        targetNodeId: 'OntologyEntity:Region',
        type: 'RELATES_TO',
      }),
      expect.objectContaining({
        sourceNodeId: 'OntologyEntity:Product',
        targetNodeId: visuals[2]!.id,
        type: 'GROUPS_VISUAL',
      }),
    ]),
  );
  expect(
    full.edges.some((e) => e.type === 'RELATES_TO' && e.targetNodeId === 'OntologyEntity:Product'),
  ).toBe(false);
  expect(full.nodes.filter((n) => n.kind === 'ModelColumn')).toHaveLength(4);
  expect(model).toEqual(before);
});

it('requires evidence for table origins, handles table-only DAX and keeps user edits in the review overlay', () => {
  const { model, review } = setup();
  const m = model.measures.find((m) => m.id === center)!;
  m.tableDependencies = ['Sales'];
  m.dependencies = [];
  const entity = review.entities.find((e) => e.table === 'Sales')!;
  entity.name = 'Transactions';
  entity.key = model.dimensions.find((d) => d.tableName === 'Sales')!.id;
  let graph = measureNetwork(model, center, review);
  expect(graph.nodes).toContainEqual(
    expect.objectContaining({ kind: 'OntologyEntity', label: 'Transactions' }),
  );
  expect(graph.nodes.some((n) => n.kind === 'SourceAsset')).toBe(true);
  expect(graph.nodes.some((n) => n.kind === 'ModelColumn')).toBe(false);
  review.origins[0]!.bookOfRecord = '';
  expect(measureNetwork(model, center, review).nodes.some((n) => n.kind === 'BookOfRecord')).toBe(
    false,
  );
  model.tables.find((t) => t.name === 'Sales')!.sourceIds = [];
  model.stale = true;
  graph = measureNetwork(model, center, review);
  expect(graph.nodes.some((n) => n.kind === 'SourceAsset')).toBe(false);
  expect(graph.coverage.limitations.join(' ')).toMatch(/Stale snapshot.*No source path/);
  expect(() => measureNetwork(model, 'invalid', review)).toThrow(/measure/);
});

it('bounds dense branches, separates identically named visuals by report and survives cycles', () => {
  const { model, review } = setup();
  const report = model.reports.find((r) => r.name === 'Executive Scorecard')!;
  model.reports = Array.from({ length: 130 }, (_, i) => ({ ...report, id: 'report-' + i }));
  model.measures.find((m) => m.id === 'measure-returns')!.dependencies.push(center);
  const view = networkView(measureNetwork(model, center, review), expanded);
  expect(view.coverage.capped).toBe(true);
  expect(view.coverage.limitations.join(' ')).toContain('cycle');
  expect(view.nodes.length).toBeLessThanOrEqual(120);
  expect(view.nodes.filter((n) => n.kind === 'ReportVisual').length).toBeGreaterThan(1);
  const ids = reachableNodeIds(view, view.focusNodeId, 'BOTH');
  expect(ids.size).toBe(view.nodes.length);
  expect(view.edges.every((e) => ids.has(e.sourceNodeId) && ids.has(e.targetNodeId))).toBe(true);
  expect(view.nodes.some((n) => n.kind === 'BookOfRecord')).toBe(true);
});

it('keeps evidence of visual roles in the ontology without turning them into table joins', () => {
  const { model, review } = setup();
  const graph = measureNetwork(model, center, review);
  const ontology = networkView(graph, { upstream: false, downstream: false, layer: 'ontology' });
  expect(ontology.nodes.map((n) => n.label).sort()).toEqual([
    'Date',
    'Net Revenue',
    'Product',
    'Region',
    'Sales',
  ]);
  const context = ontology.edges.find((e) => e.sourceNodeId === 'OntologyEntity:Product');
  expect(context).toMatchObject({
    targetNodeId: graph.focusNodeId,
    type: 'VISUAL_CONTEXT',
    properties: {
      detail: expect.stringContaining(
        'Close Control · Summary · Dimensional detail · via Net Revenue MTD',
      ),
    },
  });
  expect(ontology.edges.filter((e) => e.type === 'RELATES_TO')).toHaveLength(2);
  expect(
    ontology.edges.find(
      (e) => e.sourceNodeId === 'OntologyEntity:Date' && e.type === 'VISUAL_CONTEXT',
    )!.properties.detail,
  ).not.toContain('via ');
  expect(graph.edges.some((e) => e.type === 'VISUAL_CONTEXT')).toBe(false);
  const feeds = graph.edges.find((e) => e.type === 'FEEDS');
  expect(feeds).toMatchObject({
    sourceNodeId: 'SourceAsset:source:demo-ledger',
    targetNodeId: 'SourceAsset:dataflow:demo-sales-preparation',
  });
});
