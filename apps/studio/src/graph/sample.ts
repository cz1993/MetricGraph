import type { GraphViewModel } from '@metricgraph/contracts';
import { boundedNeighborhood, demoLensEdges, type Direction } from '@metricgraph/graph';

export const estate = 'graph-enterprise-estate';

// The demo estate is a representative sample. Other API responses have
// already been traversed on the server and must retain their scope and gaps.
export function sampleView(
  model: GraphViewModel,
  focus: string,
  lens: string,
  depth: number,
  direction: Direction,
): GraphViewModel {
  if (model.focusNodeId !== estate) return model;
  const anchor = model.nodes.find((n) => n.id === focus || n.sourceRecordId === focus);
  if (!anchor)
    return {
      ...model,
      coverage: {
        ...model.coverage,
        limitations: [
          'This item is outside the demo sample. Showing the estate overview.',
          ...model.coverage.limitations,
        ],
      },
    };
  const overview = anchor.id === estate;
  if (overview && lens === 'BUSINESS' && depth >= 2 && direction === 'BOTH') return model;
  let edges = model.edges;
  if (lens !== 'BUSINESS' || !overview) {
    const types = new Set(demoLensEdges[lens]);
    // Keep paths from the root to the products represented in this lens.
    const matching = edges.filter((e) => types.has(e.type));
    if (overview) {
      const members = new Set(matching.flatMap((e) => [e.sourceNodeId, e.targetNodeId]));
      const parents = edges.filter(
        (e) =>
          members.has(e.targetNodeId) &&
          ['GOVERNS_KPI', 'CONTAINS_MEASURE', 'PUBLISHES_REPORT'].includes(e.type),
      );
      const products = new Set(parents.map((e) => e.sourceNodeId));
      edges = [
        ...matching,
        ...parents,
        ...edges.filter((e) => e.type === 'HAS_DATA_PRODUCT' && products.has(e.targetNodeId)),
      ];
    } else edges = matching;
  }
  const view = boundedNeighborhood(
    { nodes: model.nodes, edges, limitations: model.coverage.limitations },
    anchor.id,
    { depth, direction, limit: 120 },
  );
  return {
    ...view,
    coverage: {
      ...view.coverage,
      state: model.coverage.state,
      freshness: model.coverage.freshness,
      capped: model.coverage.capped || view.coverage.capped,
    },
  };
}
