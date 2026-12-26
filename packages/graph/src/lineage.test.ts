import { demoLineage } from '@metricgraph/test-fixtures';
import {
  entityMetrics,
  sourceImpact,
  daxReferences,
  fieldIndex,
  traceMeasure,
  visualPairs,
} from './lineage.js';

it('distinguishes same-name columns, exact qualifiers, measures and DAX comments', () => {
  const lookup = fieldIndex([
    { id: 'x', table: "Today's Sales", name: 'Amount', kind: 'DIMENSION' },
    { id: 'y', table: 'Other', name: 'Amount', kind: 'DIMENSION' },
    { id: 'z', table: 'Sales', name: 'Cost', kind: 'DIMENSION' },
    { id: 'm', table: 'Metrics', name: 'Cost', kind: 'MEASURE' },
  ]);
  const result = daxReferences(
    `SUM('Today''s Sales'[Amount]) + [Cost] + SUM(Sales[Cost])
    + "[Bad] ""[Ghost]""" // [Fake]
    + Wrong[Cost] + [Amount] -- Other[Amount]
    /*[Amount]*/ + [Cost]`,
    lookup,
  );
  expect(result.references.map((r) => r.id)).toEqual(['x', 'm', 'z']);
  expect(result.unresolved).toBe(2);
  expect(daxReferences('', lookup).unresolved).toBe(1);
});

it('traces both directions across nested calculations without turning co-use into a dependency', () => {
  const model = demoLineage('model-finance')!;
  const netRevenue = ({ measure }: { measure: { id: string } }) =>
    measure.id === 'measure-net-revenue';
  expect(entityMetrics(model, 'Sales').find(netRevenue)).toMatchObject({
    input: true,
    context: false,
  });
  expect(entityMetrics(model, 'Date').find(netRevenue)).toMatchObject({
    input: false,
    context: true,
  });
  expect(entityMetrics(model, 'Region').find(netRevenue)).toBeUndefined();
  expect(entityMetrics(model, 'Finance').find(netRevenue)).toMatchObject({
    input: false,
    context: false,
  });
  const impact = sourceImpact(model, 'source:demo-ledger');
  expect(impact.measures.map((m) => m.name)).toContain('Net Revenue YTD');
  expect(impact.visuals.some((v) => v.report === 'Executive Scorecard')).toBe(true);
  expect(sourceImpact(model, 'unknown').measures).toEqual([]);
  const net = traceMeasure(model, 'measure-net-revenue');
  expect(net.cycle).toBe(false);
  expect(net.measures.map((m) => m.name)).toEqual(['Returns', 'Discounts & Rebates']);
  expect(net.dimensions.map((d) => d.columnName)).toEqual([
    'Gross Sales',
    'Returns',
    'Discounts',
    'Rebates',
  ]);
  expect(net.sources).toEqual(new Set(['source:demo-ledger', 'dataflow:demo-sales-preparation']));
  const pairs = visualPairs(model);
  const first = pairs.find((p) => p.measure.fieldId === 'measure-net-revenue')!;
  expect(first.report.name).toBe('Executive Scorecard');
  expect(first.dimensions).toMatchObject([
    { fieldId: 'dimension-model-finance-date', role: 'Category' },
  ]);
  expect(net.uses.some((p) => p.measure.fieldId === 'measure-net-revenue-ytd')).toBe(true);
  model.measures.find((m) => m.id === 'measure-returns')!.dependencies.push('measure-net-revenue');
  expect(traceMeasure(model, 'measure-net-revenue').cycle).toBe(true);
  expect(demoLineage('unknown')).toBeNull();
});
