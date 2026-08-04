import type { GraphEdge, GraphNode } from '@metricgraph/contracts';
import { graphEdges, graphNodes, syntheticProvenance } from '@metricgraph/test-fixtures';
import {
  blastRadius,
  boundedNeighborhood,
  connectedComponents,
  reachableNodeIds,
  shortestExplanationPath,
  topologicalOrder,
} from './graph.js';

describe('graph algorithms', () => {
  const store = { nodes: graphNodes, edges: graphEdges };

  it('returns a bounded directional neighborhood with provenance-rich edges', () => {
    const view = boundedNeighborhood(store, 'graph-kpi-net-revenue', { depth: 2, limit: 6 });
    expect(view.nodes.length).toBeLessThanOrEqual(6);
    expect(view.coverage.capped).toBe(true);
    expect(view.edges.every(({ provenance }) => provenance.evidenceState)).toBe(true);
    expect(() => boundedNeighborhood(store, 'missing')).toThrow('not found');
  });

  it('computes reachability and shortest explanation paths', () => {
    const reachable = reachableNodeIds(store, 'graph-report-executive', 'DOWNSTREAM');
    expect(reachable).toContain('graph-measure-finance');
    const path = shortestExplanationPath(store, 'graph-kpi-net-revenue', 'graph-report-executive');
    expect(path?.nodeIds[0]).toBe('graph-kpi-net-revenue');
    expect(path?.narrative).toContain('Net Revenue');
    expect(
      shortestExplanationPath(store, 'graph-kpi-net-revenue', 'graph-kpi-net-revenue'),
    ).toEqual(expect.objectContaining({ edgeIds: [] }));
    expect(shortestExplanationPath(store, 'graph-kpi-net-revenue', 'missing')).toBeNull();
  });

  it('finds components, topological order, and dependency cycles', () => {
    const isolated: GraphNode = {
      ...graphNodes[0]!,
      id: 'isolated',
      sourceRecordId: 'isolated',
      label: 'Isolated',
    };
    expect(
      connectedComponents({ nodes: [...graphNodes, isolated], edges: graphEdges }),
    ).toHaveLength(2);
    const dag = topologicalOrder(store);
    expect(dag.cycleNodeIds).toHaveLength(0);
    const cycleEdge: GraphEdge = {
      ...graphEdges[0]!,
      id: 'cycle',
      sourceNodeId: 'graph-helper-gross',
      targetNodeId: 'graph-measure-finance',
      type: 'DEPENDS_ON',
      provenance: syntheticProvenance('cycle'),
    };
    const cycle = topologicalOrder({ nodes: graphNodes, edges: [...graphEdges, cycleEdge] });
    expect(cycle.cycleNodeIds).toEqual(
      expect.arrayContaining(['graph-helper-gross', 'graph-measure-finance']),
    );
  });

  it('returns a downstream blast radius and coverage limitations', () => {
    const result = blastRadius(store, 'graph-measure-finance');
    expect(result.nodeIds).toContain('graph-report-executive');
    expect(result.reports.map(({ id }) => id)).toContain('graph-report-executive');
  });
});
