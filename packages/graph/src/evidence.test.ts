import { reconcileMeasures } from '@metricgraph/reconciliation';
import { syntheticEstate as estate } from '@metricgraph/test-fixtures';
import {
  boundedNeighborhood,
  projectRegistryGraph,
  shortestExplanationPath,
  reportConnections,
} from './index.js';

const cases = reconcileMeasures(estate.observedMeasures);
const store = projectRegistryGraph({ ...estate, reconciliationCases: cases }, 1);
const focus = 'projection:ObservedMeasure:measure-net-revenue';
const direct = store.edges.find((e) => e.type === 'DISPLAYS' && e.targetNodeId === focus)!;
const pair = {
  edges: [direct],
  nodes: store.nodes.filter((n) => [focus, direct.sourceNodeId].includes(n.id)),
};

it('does not promote candidates or approximate bindings to approvals', () => {
  const inferred = store.edges.filter((e) => e.properties.decision === 'PENDING');
  expect(inferred.length).toBeGreaterThan(0);
  expect(
    inferred.every((e) => e.provenance.evidenceState === 'INFERRED' && e.provenance.confidence < 1),
  ).toBe(true);
  expect(
    store.edges.find((e) => e.type === 'IMPLEMENTS' && e.sourceNodeId === focus)?.provenance
      .evidenceState,
  ).toBe('OBSERVED');
  const reviewed = projectRegistryGraph(
    {
      ...estate,
      reconciliationCases: ['CONFLICT', 'UNRELATED'].map((decision, i) => ({
        ...cases[i]!,
        decision: decision as 'CONFLICT' | 'UNRELATED',
        decidedBy: 'reviewer',
        decidedAt: estate.observedAt,
      })),
    },
    2,
  );
  expect(reviewed.edges.filter((e) => e.properties.decision)).toMatchObject([
    { type: 'CONFLICTS_WITH', properties: { decision: 'CONFLICT', decidedAt: estate.observedAt } },
  ]);
});
it('distinguishes usage from nearby reports in the research fixture', () => {
  const links = reportConnections(store, focus, 2);
  expect(links.filter((l) => l.kind === 'DIRECT').map((l) => l.reportId)).toEqual([
    'report-executive-scorecard',
  ]);
  expect(links.filter((l) => l.kind === 'SHARED_MODEL')).toHaveLength(21);
  expect(links.filter((l) => l.kind === 'SIMILAR')).toHaveLength(2);
  // This test deliberately reconciles across both samples. The two additional
  // WWI reports use competing definitions and must never count as direct uses.
  expect(
    links
      .filter((l) => l.kind === 'CONFLICT')
      .map((l) => l.reportId)
      .sort(),
  ).toEqual([
    'report-enterprise-0012',
    'wwi-finance-revenue-review',
    'wwi-sales-sales-performance',
  ]);
  expect(shortestExplanationPath(pair, focus, direct.sourceNodeId)?.narrative).toContain(
    'displayed by',
  );
});
it('only marks actual truncation and discards dangling observations', () => {
  expect(boundedNeighborhood(pair, focus, { limit: 2 }).coverage).toMatchObject({
    capped: false,
    state: 'COMPLETE',
  });
  expect(boundedNeighborhood(pair, focus, { limit: 1 }).coverage).toMatchObject({
    capped: true,
    state: 'PARTIAL',
  });
  expect(
    boundedNeighborhood({ ...pair, edges: [{ ...direct, sourceNodeId: 'unknown' }] }, focus)
      .coverage.state,
  ).toBe('PARTIAL');
  expect(shortestExplanationPath(pair, 'missing', 'missing')).toBeNull();
  expect(
    boundedNeighborhood(
      {
        ...pair,
        edges: [{ ...direct, provenance: { ...direct.provenance, coverageState: 'PARTIAL' } }],
      },
      focus,
    ).coverage.state,
  ).toBe('PARTIAL');
});
