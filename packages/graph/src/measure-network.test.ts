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

it('opens one step at a time and retains only reachable expansions on a shared path', () => {
  const { model, review } = setup();
  const full = measureNetwork(model, center, review);
  const view = (expanded?: Set<string>) =>
    networkView(full, { layer: 'combined', ...(expanded ? { expanded } : {}) });
  const start = view();
  expect(start.nodes.map((n) => n.label)).toEqual([
    'Net Revenue',
    'Gross Sales',
    'Returns',
    'Discounts & Rebates',
    'Primary KPI',
    'Net Revenue YTD',
    'Net Revenue MTD',
    'Sales',
  ]);
  expect(start.edges).toHaveLength(7);
  expect(
    start.edges.every(
      (e) => e.targetNodeId === full.focusNodeId || e.sourceNodeId === full.focusNodeId,
    ),
  ).toBe(true);
  const find = (label: string, kind?: string) =>
    full.nodes.find((n) => n.label === label && (!kind || n.kind === kind))!.id;
  const gross = find('Gross Sales'),
    table = find('Sales table'),
    flow = find('Prepare sales'),
    ledger = find('Sales ledger · erp.example');
  const ytd = find('Net Revenue YTD'),
    returns = find('Returns', 'ObservedMeasure'),
    field = find('Returns', 'ModelColumn');
  const open = new Set([full.focusNodeId, gross, ytd, 'unknown', ledger]);
  const first = view(open);
  expect(first.nodes.map((n) => n.label)).toEqual(
    expect.arrayContaining(['Performance trend', 'Sales table']),
  );
  expect(
    first.nodes.some(
      (n) => n.id === flow || n.kind === 'BookOfRecord' || n.label === 'Dimensional detail',
    ),
  ).toBe(false);
  expect(first.drill.expanded).toEqual(new Set([full.focusNodeId, gross, ytd]));
  for (const id of [table, flow, returns, field]) open.add(id);
  expect(view(open).nodes.some((n) => n.kind === 'BookOfRecord')).toBe(true);
  open.delete(gross);
  expect(view(open).nodes.some((n) => n.kind === 'BookOfRecord')).toBe(true);
  open.delete(returns);
  const folded = view(open);
  expect(folded.drill.expanded).toEqual(new Set([full.focusNodeId, ytd]));
  expect(folded.nodes.some((n) => n.kind === 'SourceAsset' || n.kind === 'ModelTable')).toBe(false);
  expect(folded.nodes.some((n) => n.label === 'Performance trend')).toBe(true);
  expect(view(new Set()).nodes.map((n) => n.id)).toEqual([full.focusNodeId]);
});

it('keeps visual dimensions and relationship expansion distinct from technical paths', () => {
  const { model, review } = setup();
  const full = measureNetwork(model, center, review);
  const open = new Set([full.focusNodeId, 'OntologyEntity:Sales']);
  const view = () => networkView(full, { layer: 'combined', expanded: open });
  expect(
    view()
      .nodes.filter((n) => n.kind === 'OntologyEntity')
      .map((n) => n.label)
      .sort(),
  ).toEqual(['Date', 'Region', 'Sales']);
  expect(
    view()
      .nodes.filter((n) => n.kind === 'ReportVisual')
      .map((n) => n.label),
  ).toEqual(['Primary KPI']);
  const primary = view().nodes.find((n) => n.label === 'Primary KPI')!;
  expect(view().edges.some((e) => e.type === 'GROUPS_VISUAL')).toBe(false);
  open.add(primary.id);
  expect(view().edges.some((e) => e.type === 'GROUPS_VISUAL')).toBe(true);
  open.delete('OntologyEntity:Sales');
  expect(view().edges.some((e) => e.type === 'RELATES_TO')).toBe(false);
  expect(
    view()
      .nodes.filter((n) => n.kind === 'OntologyEntity')
      .map((n) => n.label)
      .sort(),
  ).toEqual(['Date', 'Sales']);
  expect(
    networkView(full, { layer: 'lineage', expanded: open }).drill.children.has(primary.id),
  ).toBe(false);
  expect(
    networkView(full, { layer: 'ontology', expanded: open }).nodes.some(
      (n) => n.kind === 'ReportVisual',
    ),
  ).toBe(false);
});
