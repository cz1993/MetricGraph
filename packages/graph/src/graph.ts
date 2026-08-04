import type { GraphEdge, GraphNode, GraphViewModel, Identifier } from '@metricgraph/contracts';

export interface GraphStore {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export type Direction = 'BOTH' | 'UPSTREAM' | 'DOWNSTREAM';

function adjacency(store: GraphStore, direction: Direction): Map<Identifier, GraphEdge[]> {
  const result = new Map<Identifier, GraphEdge[]>();
  for (const edge of store.edges) {
    if (direction !== 'UPSTREAM') {
      const outgoing = result.get(edge.sourceNodeId) ?? [];
      outgoing.push(edge);
      result.set(edge.sourceNodeId, outgoing);
    }
    if (direction !== 'DOWNSTREAM') {
      const incoming = result.get(edge.targetNodeId) ?? [];
      incoming.push(edge);
      result.set(edge.targetNodeId, incoming);
    }
  }
  return result;
}

function otherNode(edge: GraphEdge, current: string): string {
  return edge.sourceNodeId === current ? edge.targetNodeId : edge.sourceNodeId;
}

export function boundedNeighborhood(
  store: GraphStore,
  focusNodeId: string,
  options: { depth?: number; direction?: Direction; limit?: number; edgeTypes?: string[] } = {},
): GraphViewModel {
  const depth = options.depth ?? 1;
  const direction = options.direction ?? 'BOTH';
  const limit = Math.min(150, Math.max(1, options.limit ?? 100));
  if (!store.nodes.some(({ id }) => id === focusNodeId)) {
    throw new Error(`Graph node ${focusNodeId} was not found.`);
  }
  const permittedEdgeTypes = options.edgeTypes ? new Set(options.edgeTypes) : null;
  const filteredStore = {
    nodes: store.nodes,
    edges: permittedEdgeTypes
      ? store.edges.filter(({ type }) => permittedEdgeTypes.has(type))
      : store.edges,
  };
  const edgesByNode = adjacency(filteredStore, direction);
  const selected = new Set<string>([focusNodeId]);
  let frontier = [focusNodeId];
  for (let level = 0; level < depth && frontier.length > 0 && selected.size < limit; level += 1) {
    const next: string[] = [];
    for (const current of frontier) {
      for (const edge of edgesByNode.get(current) ?? []) {
        const other = otherNode(edge, current);
        if (!selected.has(other) && selected.size < limit) {
          selected.add(other);
          next.push(other);
        }
      }
    }
    frontier = next;
  }
  const nodes = store.nodes.filter(({ id }) => selected.has(id));
  const edges = filteredStore.edges.filter(
    ({ sourceNodeId, targetNodeId }) => selected.has(sourceNodeId) && selected.has(targetNodeId),
  );
  return {
    focusNodeId,
    nodes,
    edges,
    coverage: {
      state: 'COMPLETE',
      freshness: nodes.reduce(
        (latest, node) => (node.updatedAt > latest ? node.updatedAt : latest),
        '1970-01-01T00:00:00.000Z',
      ),
      limitations: selected.size >= limit ? [`Graph response capped at ${limit} nodes.`] : [],
      nodeCount: nodes.length,
      edgeCount: edges.length,
      capped: selected.size >= limit,
    },
    explanationPaths: [],
  };
}

export function reachableNodeIds(
  store: GraphStore,
  startNodeId: string,
  direction: Direction = 'DOWNSTREAM',
  maxDepth = Number.POSITIVE_INFINITY,
): Set<string> {
  const edgesByNode = adjacency(store, direction);
  const visited = new Set<string>([startNodeId]);
  let frontier = [startNodeId];
  let depth = 0;
  while (frontier.length > 0 && depth < maxDepth) {
    const next: string[] = [];
    for (const current of frontier) {
      for (const edge of edgesByNode.get(current) ?? []) {
        const other = otherNode(edge, current);
        if (!visited.has(other)) {
          visited.add(other);
          next.push(other);
        }
      }
    }
    frontier = next;
    depth += 1;
  }
  return visited;
}

export interface ExplanationPath {
  nodeIds: string[];
  edgeIds: string[];
  narrative: string;
}

export function shortestExplanationPath(
  store: GraphStore,
  startNodeId: string,
  targetNodeId: string,
): ExplanationPath | null {
  if (startNodeId === targetNodeId) {
    return { nodeIds: [startNodeId], edgeIds: [], narrative: 'The selected items are identical.' };
  }
  const edgesByNode = adjacency(store, 'BOTH');
  const queue = [startNodeId];
  const previous = new Map<string, { nodeId: string; edge: GraphEdge }>();
  const visited = new Set([startNodeId]);
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    for (const edge of edgesByNode.get(current) ?? []) {
      const other = otherNode(edge, current);
      if (visited.has(other)) continue;
      visited.add(other);
      previous.set(other, { nodeId: current, edge });
      if (other === targetNodeId) {
        const nodeIds = [targetNodeId];
        const edgeIds: string[] = [];
        let cursor = targetNodeId;
        while (cursor !== startNodeId) {
          const step = previous.get(cursor);
          if (!step) return null;
          nodeIds.unshift(step.nodeId);
          edgeIds.unshift(step.edge.id);
          cursor = step.nodeId;
        }
        const nodeById = new Map(store.nodes.map((node) => [node.id, node]));
        const edgeById = new Map(store.edges.map((candidate) => [candidate.id, candidate]));
        const narrative = nodeIds
          .map((nodeId, index) => {
            const node = nodeById.get(nodeId);
            const edge = index === 0 ? null : edgeById.get(edgeIds[index - 1] ?? '');
            return `${edge ? `${edge.type.replaceAll('_', ' ').toLowerCase()} ` : ''}${node?.label ?? nodeId}`;
          })
          .join(' → ');
        return { nodeIds, edgeIds, narrative };
      }
      queue.push(other);
    }
  }
  return null;
}

export function connectedComponents(store: GraphStore): string[][] {
  const edgesByNode = adjacency(store, 'BOTH');
  const unseen = new Set(store.nodes.map(({ id }) => id));
  const components: string[][] = [];
  while (unseen.size > 0) {
    const seed = unseen.values().next().value as string;
    const component: string[] = [];
    const queue = [seed];
    unseen.delete(seed);
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) continue;
      component.push(current);
      for (const edge of edgesByNode.get(current) ?? []) {
        const other = otherNode(edge, current);
        if (unseen.delete(other)) queue.push(other);
      }
    }
    components.push(component.toSorted());
  }
  return components.toSorted((left, right) => right.length - left.length);
}

export interface TopologicalResult {
  order: string[];
  cycleNodeIds: string[];
}

export function topologicalOrder(store: GraphStore, edgeTypes = ['DEPENDS_ON']): TopologicalResult {
  const permitted = new Set(edgeTypes);
  const edges = store.edges.filter(({ type }) => permitted.has(type));
  const indegree = new Map(store.nodes.map(({ id }) => [id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    indegree.set(edge.targetNodeId, (indegree.get(edge.targetNodeId) ?? 0) + 1);
    const targets = outgoing.get(edge.sourceNodeId) ?? [];
    targets.push(edge.targetNodeId);
    outgoing.set(edge.sourceNodeId, targets);
  }
  const queue = [...indegree.entries()]
    .filter(([, degree]) => degree === 0)
    .map(([id]) => id)
    .toSorted();
  const order: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;
    order.push(current);
    for (const target of outgoing.get(current) ?? []) {
      const degree = (indegree.get(target) ?? 0) - 1;
      indegree.set(target, degree);
      if (degree === 0) queue.push(target);
    }
    queue.sort();
  }
  const cycleNodeIds = [...indegree.entries()]
    .filter(([, degree]) => degree > 0)
    .map(([id]) => id)
    .toSorted();
  return { order, cycleNodeIds };
}

export function blastRadius(
  store: GraphStore,
  sourceNodeId: string,
): {
  nodeIds: string[];
  reports: GraphNode[];
  owners: GraphNode[];
  coverageLimitations: string[];
} {
  const nodeIds = [...reachableNodeIds(store, sourceNodeId, 'UPSTREAM')];
  const included = new Set(nodeIds);
  return {
    nodeIds,
    reports: store.nodes.filter(({ id, kind }) => included.has(id) && kind === 'Report'),
    owners: store.nodes.filter(({ id, kind }) => included.has(id) && kind === 'Owner'),
    coverageLimitations: store.edges
      .filter(
        ({ sourceNodeId: source, targetNodeId: target }) =>
          included.has(source) || included.has(target),
      )
      .flatMap(({ provenance }) => provenance.coverageLimitations),
  };
}
