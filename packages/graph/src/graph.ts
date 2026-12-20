import type {
  ReportConnection,
  GraphEdge,
  GraphNode,
  GraphViewModel,
  Identifier,
} from '@metricgraph/contracts';

// Shared by the synthetic API and the browser-only graph snapshot.
export const demoLensEdges: Record<string, string[]> = {
  BUSINESS: ['IMPLEMENTS', 'HAS_VERSION', 'VARIANT_OF', 'PROJECTS', 'SCOPED_TO', 'OWNED_BY'],
  DEPENDENCIES: ['IMPLEMENTS', 'DEPENDS_ON', 'CONFLICTS_WITH'],
  USAGE_IMPACT: [
    'DEFINED_IN',
    'BINDS_TO',
    'SIMILAR_TO',
    'DEPENDS_ON',
    'IMPLEMENTS',
    'DISPLAYS',
    'CONSUMED_BY',
    'CONFLICTS_WITH',
  ],
  RECONCILIATION: ['IMPLEMENTS', 'SIMILAR_TO', 'CONFLICTS_WITH'],
  SANDBOX: ['DERIVED_FROM', 'PROMOTED_TO', 'SCOPED_TO'],
};

export interface GraphStore {
  nodes: GraphNode[];
  edges: GraphEdge[];
  limitations?: string[];
  truncated?: boolean;
}

export type Direction = 'BOTH' | 'UPSTREAM' | 'DOWNSTREAM';

function adjacency(store: GraphStore, direction: Direction): Map<Identifier, GraphEdge[]> {
  const result = new Map<Identifier, GraphEdge[]>();
  const ids = new Set(store.nodes.map((n) => n.id));
  for (const edge of store.edges) {
    if (!ids.has(edge.sourceNodeId) || !ids.has(edge.targetNodeId)) continue;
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
  options: {
    depth?: number;
    direction?: Direction;
    limit?: number;
    edgeTypes?: string[];
    effectiveDate?: string;
  } = {},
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
  let capped = store.truncated ?? false;
  const selected = new Set<string>([focusNodeId]);
  let frontier = [focusNodeId];
  for (let level = 0; level < depth && frontier.length > 0; level += 1) {
    const next: string[] = [];
    for (const current of frontier) {
      for (const edge of edgesByNode.get(current) ?? []) {
        const other = otherNode(edge, current);
        if (!selected.has(other)) {
          if (selected.size >= limit) {
            capped = true;
            continue;
          }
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
  const limitations = new Set(store.limitations);
  if (capped) limitations.add('Graph response truncated by the retrieval limit.');
  if (options.effectiveDate)
    limitations.add(
      'Historical graph evidence is unavailable. Showing the observed snapshot only.',
    );
  const known = new Set(store.nodes.map((n) => n.id));
  if (
    filteredStore.edges.some(
      (e) =>
        (selected.has(e.sourceNodeId) && !known.has(e.targetNodeId)) ||
        (selected.has(e.targetNodeId) && !known.has(e.sourceNodeId)),
    )
  )
    limitations.add('An observation has a missing endpoint.');
  const times = nodes.map((n) =>
    typeof n.properties.observedAt === 'string' ? n.properties.observedAt : n.updatedAt,
  );
  if (nodes.some((n) => n.properties.coverage && n.properties.coverage !== 'COMPLETE'))
    limitations.add('Source coverage is incomplete.');
  for (const { provenance } of edges) {
    if (provenance.coverageState !== 'COMPLETE') limitations.add('Source coverage is incomplete.');
    for (const gap of provenance.coverageLimitations) limitations.add(gap);
    if (provenance.provider !== 'RELATIONAL_REGISTRY') times.push(provenance.lastObservedAt);
  }
  return {
    focusNodeId,
    nodes,
    edges,
    reportConnections: reportConnections({ nodes, edges }, focusNodeId, depth),
    coverage: {
      state: limitations.size ? 'PARTIAL' : 'COMPLETE',
      freshness: times.sort()[0]!,
      limitations: [...limitations],
      nodeCount: nodes.length,
      edgeCount: edges.length,
      capped,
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
  direction: Direction = 'BOTH',
): ExplanationPath | null {
  if (
    !store.nodes.some((n) => n.id === startNodeId) ||
    !store.nodes.some((n) => n.id === targetNodeId)
  )
    return null;
  if (startNodeId === targetNodeId) {
    return { nodeIds: [startNodeId], edgeIds: [], narrative: 'The selected items are identical.' };
  }
  const edgesByNode = adjacency(store, direction);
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
            return `${edge ? `${edgeVerb(edge, nodeId)} ` : ''}${node?.label ?? nodeId}`;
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
  const nodeIds = [
    ...reachableNodeIds(
      {
        ...store,
        edges: store.edges.filter(
          (e) =>
            e.type === 'DEPENDS_ON' ||
            (e.type === 'DISPLAYS' && e.properties.direct === true) ||
            e.type === 'OWNED_BY',
        ),
      },
      sourceNodeId,
      'UPSTREAM',
      6,
    ),
  ];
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

function edgeVerb(edge: GraphEdge, target: string): string {
  if (edge.targetNodeId === target) return edge.type.replaceAll('_', ' ').toLowerCase();
  const verbs: Record<string, string> = {
    DISPLAYS: 'displayed by',
    DEPENDS_ON: 'required by',
    DEFINED_IN: 'defines',
    BINDS_TO: 'bound by',
    IMPLEMENTS: 'implemented by',
    HAS_VERSION: 'version of',
    SCOPED_TO: 'scope of',
    SLICES_BY: 'slices',
    SIMILAR_TO: 'similar to',
    CONFLICTS_WITH: 'conflicts with',
  };
  return verbs[edge.type] ?? 'reverse of ' + edge.type.toLowerCase().replaceAll('_', ' ');
}

// Only report -> display -> (dependency)* -> metric establishes usage.
export function reportConnections(store: GraphStore, focus: string, depth = 3): ReportConnection[] {
  const nodes = new Map(store.nodes.map((n) => [n.id, n]));
  if (nodes.get(focus)?.kind !== 'ObservedMeasure') return [];
  const adjacent = adjacency(store, 'BOTH');
  const links = new Map<string, ReportConnection>();
  const priority = ['DIRECT', 'DEPENDENCY', 'SHARED_MODEL', 'CONFLICT', 'SIMILAR'];
  const record = (edge: GraphEdge, kind: ReportConnection['kind'], path: string[]) => {
    const report = nodes.get(edge.sourceNodeId);
    if (report?.kind !== 'Report' || path.length >= depth) return;
    const old = links.get(report.id);
    if (!old || priority.indexOf(old.kind) > priority.indexOf(kind))
      links.set(report.id, { reportId: report.sourceRecordId, kind, edgeIds: [edge.id, ...path] });
  };
  const queue = [{ id: focus, path: [] as string[] }];
  const seen = new Set([focus]);
  for (const { id, path } of queue) {
    for (const edge of adjacent.get(id) ?? []) {
      if (edge.targetNodeId !== id || edge.provenance.evidenceState === 'INFERRED') continue;
      if (edge.type === 'DISPLAYS' && edge.properties.direct === true)
        record(edge, path.length ? 'DEPENDENCY' : 'DIRECT', path);
      if (
        edge.type === 'DEPENDS_ON' &&
        path.length + 1 < Math.min(depth, 6) &&
        !seen.has(edge.sourceNodeId) &&
        nodes.get(edge.sourceNodeId)?.kind === 'ObservedMeasure'
      ) {
        seen.add(edge.sourceNodeId);
        queue.push({ id: edge.sourceNodeId, path: [edge.id, ...path] });
      }
    }
  }
  for (const edge of adjacent.get(focus) ?? []) {
    const other = otherNode(edge, focus);
    const model =
      edge.type === 'DEFINED_IN' &&
      edge.sourceNodeId === focus &&
      nodes.get(other)?.kind === 'SemanticModel';
    const comparison =
      ['SIMILAR_TO', 'CONFLICTS_WITH'].includes(edge.type) &&
      nodes.get(other)?.kind === 'ObservedMeasure';
    if (!model && !comparison) continue;
    for (const usage of adjacent.get(other) ?? []) {
      if (usage.targetNodeId !== other) continue;
      if (model && usage.type === 'BINDS_TO') record(usage, 'SHARED_MODEL', [edge.id]);
      if (comparison && usage.type === 'DISPLAYS' && usage.properties.direct === true)
        record(usage, edge.type === 'SIMILAR_TO' ? 'SIMILAR' : 'CONFLICT', [edge.id]);
    }
  }
  return [...links.values()];
}
