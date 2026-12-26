import type {
  GraphViewModel,
  GraphNode,
  GraphEdge,
  ModelLineage,
  LineageMeasure,
} from '@metricgraph/contracts';
import { traceMeasure } from './lineage.js';

// Drafts affect the review overlay only. They supply no scan evidence.
export interface NetworkReview {
  entities: { table: string; name: string; key: string; description: string; include: boolean }[];
  origins: { id: string; bookOfRecord: string; evidence: string }[];
  metrics: { id: string; description: string }[];
}
export interface NetworkBranches {
  upstream?: boolean;
  downstream?: boolean;
  expanded?: ReadonlySet<string>;
  layer: 'combined' | 'lineage' | 'ontology';
}
export const ontologyEdges = new Set([
  'DESCRIBES',
  'RELATES_TO',
  'INACTIVE_RELATIONSHIP',
  'GROUPS_VISUAL',
  'VISUAL_CONTEXT',
  'PROPOSED_AUTHORITY',
]);

// Edges run in data-flow order here. The registry's dependency links run the other way.
// Each half has its own budget, so an unusually wide calculation cannot hide all reports.
export function measureNetwork(
  model: ModelLineage,
  id: string,
  review: NetworkReview,
): GraphViewModel {
  const metrics = new Map(model.measures.map((m) => [m.id, m]));
  const columns = new Map(model.dimensions.map((d) => [d.id, d]));
  const tables = new Map(model.tables.map((t) => [t.name, t]));
  const assets = new Map(model.assets.map((a) => [a.id, a]));
  const center = metrics.get(id);
  if (!center) throw new Error('Choose a measure from this model.');
  const trace = traceMeasure(model, id);
  const limitations = new Set(model.gaps);
  if (model.stale) limitations.add('Stale snapshot. Run a new scan before relying on these paths.');
  if (trace.cycle) limitations.add('A cycle was detected in this calculation.');
  if (!model.assets.some((a) => a.kind === 'Source' && trace.sources.has(a.id)))
    limitations.add('No source path was established for this measure.');
  if (!trace.uses.length) limitations.add('No bound visual was observed for this measure.');
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const at = model.observedAt;
  const base = { createdAt: at, updatedAt: at, projectionCheckpoint: Date.parse(at) };
  const key = (kind: string, value: string) => kind + ':' + value;
  const root = key('ObservedMeasure', id);
  let capped = false;
  type Branch = 'upstream' | 'downstream' | 'ontology';
  const remaining = { upstream: 49, downstream: 49, ontology: 21 };
  function put(
    branch: Branch,
    kind: string,
    source: string,
    label: string,
    level: number,
    properties: Record<string, unknown>,
  ) {
    const identifier = key(kind, source);
    if (!nodes.has(identifier)) {
      if (identifier !== root && remaining[branch]-- <= 0) {
        capped = true;
        return;
      }
      nodes.set(identifier, {
        ...base,
        id: identifier,
        sourceRecordId: source,
        sourceRecordVersion: model.checksum,
        label,
        kind,
        properties,
        layout: {
          x: branch === 'upstream' ? -level : branch === 'downstream' ? level : 0,
          y: 0,
          z: 0,
        },
      });
    }
    return identifier;
  }
  function link(
    from: string | undefined,
    to: string | undefined,
    type: string,
    detail = '',
    inferred = false,
  ) {
    if (!from || !to || from === to || !nodes.has(from) || !nodes.has(to)) return;
    const edgeId = JSON.stringify([from, to, type, detail]);
    if (edges.size >= 480) {
      capped = true;
      return;
    }
    const draft = ontologyEdges.has(type);
    const provider = draft ? 'ONTOLOGY_REVIEW' : inferred ? 'STATIC_LINEAGE' : 'SCAN_SNAPSHOT';
    const partial = draft || inferred;
    edges.set(edgeId, {
      ...base,
      id: edgeId,
      sourceNodeId: from,
      targetNodeId: to,
      type,
      properties: detail ? { detail } : {},
      provenance: {
        provider,
        sourceId: model.modelId,
        parserVersion: 'metricgraph-lineage-v1',
        apiVersion: 'v1',
        evidenceState: partial ? 'INFERRED' : 'OBSERVED',
        confidence: partial ? 0 : 1,
        coverageState: partial ? 'PARTIAL' : 'COMPLETE',
        coverageLimitations: [],
        firstObservedAt: at,
        lastObservedAt: at,
      },
    });
  }
  function measure(m: LineageMeasure, branch: Branch, level: number) {
    return put(branch, 'ObservedMeasure', m.id, m.name, level, {
      model: model.name,
      ...(model.synthetic && model.sampleAmounts?.[m.id] !== undefined
        ? { sampleAmount: model.sampleAmounts[m.id] }
        : {}),
      table: m.tableName,
      expression: m.expression || 'Unavailable',
      description: review.metrics.find((x) => x.id === m.id)?.description || m.description || '',
      format: m.formatString,
      hidden: m.hidden,
      unresolved: m.unresolved,
      ...(m.id === id
        ? {
            inputColumns: trace.dimensions.length,
            visualCount: new Set(
              trace.uses.map((u) => JSON.stringify([u.report.id, u.visual.pageId, u.visual.id])),
            ).size,
          }
        : {}),
    });
  }
  measure(center, 'upstream', 0);

  // Walk only the referenced tables. An input observed for the whole model
  // must never create a path to an unrelated field.
  const queue: { kind: string; value: string; level: number }[] = [
    { kind: 'ObservedMeasure', value: id, level: 0 },
  ];
  const seen = new Set([root]);
  const origins = new Map(review.origins.map((o) => [o.id, o]));
  for (const { kind, value, level } of queue) {
    const target = key(kind, value);
    const next = level + 1;
    function input(source: string | undefined, type: string, inferred = false) {
      if (!source) return;
      link(source, target, type, '', inferred);
      if (seen.has(source)) return;
      seen.add(source);
      const item = nodes.get(source)!;
      queue.push({ kind: item.kind, value: item.sourceRecordId, level: next });
    }
    function table(name: string) {
      const t = tables.get(name);
      if (!t) return;
      input(
        put('upstream', 'ModelTable', name, name + ' table', next, {
          model: model.name,
          table: name,
          sourceMapping: t.sourceIds.length ? 'Power Query' : 'Unresolved',
        }),
        kind === 'ObservedMeasure' ? 'TABLE_INPUT' : 'CONTAINS_FIELD',
        kind === 'ObservedMeasure',
      );
    }
    if (kind === 'ObservedMeasure') {
      const m = metrics.get(value)!;
      for (const dep of m.dependencies) {
        const other = metrics.get(dep);
        const field = columns.get(dep);
        if (other) input(measure(other, 'upstream', next), 'CALCULATION_INPUT', true);
        else if (field)
          input(
            put('upstream', 'ModelColumn', dep, field.columnName, next, {
              table: field.tableName,
              column: field.columnName,
              type: field.dataType,
              hidden: field.hidden,
            }),
            'CALCULATION_INPUT',
            true,
          );
      }
      for (const name of m.tableDependencies) table(name);
    } else if (kind === 'ModelColumn') table(columns.get(value)!.tableName);
    else if (kind === 'ModelTable' || kind === 'SourceAsset') {
      const parents =
        kind === 'ModelTable' ? tables.get(value)!.sourceIds : assets.get(value)!.upstream;
      for (const parent of parents) {
        const asset = assets.get(parent);
        if (!asset) continue;
        const proposal = origins.get(parent);
        input(
          put('upstream', 'SourceAsset', asset.id, asset.name, next, {
            kind: asset.kind,
            connector: asset.connector,
            ...(asset.kind === 'Source'
              ? { proposedBookOfRecord: proposal?.bookOfRecord.trim() || 'Unassigned' }
              : {}),
          }),
          kind === 'ModelTable' ? 'SUPPLIES_TABLE' : 'FEEDS',
          kind === 'ModelTable',
        );
      }
      const origin = origins.get(value);
      if (
        kind === 'SourceAsset' &&
        assets.get(value)?.kind === 'Source' &&
        origin?.bookOfRecord.trim()
      ) {
        link(
          put('upstream', 'BookOfRecord', value, origin.bookOfRecord.trim(), next, {
            status: 'Proposed',
            connection: assets.get(value)!.name,
            evidence: origin.evidence || 'Pending review',
          }),
          target,
          'PROPOSED_AUTHORITY',
        );
      }
    }
  }

  // Keep every intermediate calculation on paths to actual visual bindings.
  // Do not pull in the other inputs of a consuming measure as downstream impacts.
  const { consumers, reverse } = trace;
  const needed = new Set(trace.uses.map((u) => u.measure.fieldId));
  for (const current of needed)
    if (current !== id)
      for (const dep of metrics.get(current)?.dependencies ?? [])
        if (consumers.has(dep)) needed.add(dep);
  const uses = new Map<string, typeof trace.uses>();
  for (const pair of trace.uses) {
    const list = uses.get(pair.measure.fieldId) ?? [];
    list.push(pair);
    uses.set(pair.measure.fieldId, list);
  }
  const reached = new Map([[id, 0]]);
  const contexts: { table: string; visual: string; detail: string }[] = [];
  for (const [dep, depth] of reached) {
    const from = key('ObservedMeasure', dep);
    for (const { report, visual, measure: binding, dimensions } of uses.get(dep) ?? []) {
      const target = put(
        'downstream',
        'ReportVisual',
        JSON.stringify([report.id, visual.pageId, visual.id]),
        visual.name,
        depth + 1,
        {
          report: report.name,
          page: visual.pageName,
          visual: visual.name,
          visualType: visual.type,
          coverage: report.coverage,
          dimensions:
            dimensions
              .map((d) => {
                const c = columns.get(d.fieldId);
                return c ? c.tableName + '.' + c.columnName + ' (' + d.role + ')' : 'Unresolved';
              })
              .join(', ') || 'None observed',
        },
      );
      link(from, target, 'BOUND_TO_VISUAL', binding.role);
      if (target)
        for (const d of dimensions) {
          const c = columns.get(d.fieldId);
          if (c)
            contexts.push({
              table: c.tableName,
              visual: target,
              detail: c.columnName + ' · ' + d.role,
            });
        }
    }
    for (const child of reverse.get(dep) ?? []) {
      if (!needed.has(child) || seen.has(key('ObservedMeasure', child))) continue;
      const target = measure(metrics.get(child)!, 'downstream', depth + 1);
      link(from, target, 'CALCULATION_INPUT', '', true);
      if (target && !reached.has(child)) reached.set(child, depth + 1);
    }
  }

  const proposals = new Map(review.entities.map((e) => [e.table, e]));
  function entity(name: string, level: number) {
    const existing = key('OntologyEntity', name);
    if (nodes.has(existing)) return existing;
    const e = proposals.get(name);
    if (!e) return;
    const fields = model.dimensions.filter((d) => d.tableName === name);
    return put('ontology', 'OntologyEntity', name, e.name || name, level, {
      table: name,
      status: e.include ? 'Draft entity' : 'Excluded from schema',
      description: e.description,
      proposedKey: columns.get(e.key)?.columnName || 'Unassigned',
      properties: fields.map((d) => d.columnName).join(', ') || 'None observed',
      role: trace.tables.has(name)
        ? 'Calculation input'
        : level === 3
          ? 'Visual context'
          : 'Related entity',
    });
  }
  for (const name of trace.tables) link(entity(name, 1), root, 'DESCRIBES', 'Calculation input');
  for (const rel of model.relationships) {
    if (!trace.tables.has(rel.fromTable) && !trace.tables.has(rel.toTable)) continue;
    link(
      entity(rel.fromTable, 2),
      entity(rel.toTable, 2),
      rel.active ? 'RELATES_TO' : 'INACTIVE_RELATIONSHIP',
      rel.fromTable + '.' + rel.fromColumn + ' → ' + rel.toTable + '.' + rel.toColumn,
    );
  }
  for (const context of contexts) {
    link(entity(context.table, 3), context.visual, 'GROUPS_VISUAL', context.detail);
  }
  const records = [...nodes.values()];
  const links = [...edges.values()];
  if (capped)
    limitations.add(
      'This graph reached its display limit. Center another measure to inspect that branch.',
    );
  if (!model.synthetic)
    limitations.add('Static dependencies and ontology proposals require review.');
  return {
    focusNodeId: root,
    nodes: records,
    edges: links,
    coverage: {
      state: limitations.size ? 'PARTIAL' : 'COMPLETE',
      freshness: at,
      limitations: [...limitations],
      capped,
      nodeCount: records.length,
      edgeCount: links.length,
    },
    explanationPaths: [],
  };
}

function entityLinks(graph: GraphViewModel) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const bindings = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (edge.type !== 'BOUND_TO_VISUAL') continue;
    const ids = bindings.get(edge.targetNodeId) ?? new Set();
    ids.add(edge.sourceNodeId);
    bindings.set(edge.targetNodeId, ids);
  }
  return graph.edges.map((edge) => {
    if (edge.type !== 'GROUPS_VISUAL') return edge;
    const visual = byId.get(edge.targetNodeId)!;
    const via = [...(bindings.get(visual.id) ?? [])]
      .filter((id) => id !== graph.focusNodeId)
      .map((id) => byId.get(id)!.label);
    const detail = [
      edge.properties.detail,
      visual.properties.report,
      visual.properties.page,
      visual.label,
      ...(via.length ? ['via ' + via.join(', ')] : []),
    ].join(' · ');
    return {
      ...edge,
      id: 'context:' + edge.id,
      type: 'VISUAL_CONTEXT',
      targetNodeId: graph.focusNodeId,
      properties: { detail, visualId: visual.sourceRecordId },
    };
  });
}

// Display arrows stay in evidence order. Drill away from the measure instead:
// towards inputs on the left and uses on the right. Never follow an entity
// back into an unrelated visual or an input back into a sibling calculation.
function childrenOf(graph: GraphViewModel, links: GraphEdge[]) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const children = new Map<string, Set<string>>();
  const root = graph.focusNodeId;
  for (const { sourceNodeId: from, targetNodeId: to, type } of links) {
    const a = byId.get(from)!;
    const b = byId.get(to)!;
    const relation = type === 'RELATES_TO' || type === 'INACTIVE_RELATIONSHIP';
    const reverse = relation
      ? a.properties.role !== 'Calculation input'
      : type === 'GROUPS_VISUAL' || to === root || (from !== root && b.layout.x < 0);
    const parent = reverse ? to : from;
    const child = reverse ? from : to;
    const next = children.get(parent) ?? new Set();
    next.add(child);
    children.set(parent, next);
  }
  // A cross-link or a circular dependency between immediate neighbors
  // is evidence, but it cannot open a branch that is already at the root.
  for (const [id, branch] of children) {
    if (id === root) continue;
    for (const child of branch) if (children.get(root)?.has(child)) branch.delete(child);
    if (!branch.size) children.delete(id);
  }
  return children;
}

function walk(root: string, children: Map<string, Set<string>>, expanded: ReadonlySet<string>) {
  const visible = new Set([root]);
  for (const id of visible) {
    if (!expanded.has(id)) continue;
    for (const child of children.get(id) ?? []) visible.add(child);
  }
  return visible;
}

// Compute reachability again after every fold. This retains a shared input
// while another open branch reaches it and prunes only orphaned expansions.
export function networkView(graph: GraphViewModel, show: NetworkBranches) {
  const root = graph.focusNodeId;
  const all = childrenOf(graph, graph.edges);
  const requested = new Set(show.expanded ?? [root]);
  const upstream = new Set<string>();
  const downstream = new Set<string>();
  for (const n of graph.nodes) {
    if (n.id === root || !all.has(n.id)) continue;
    const side = n.layout.x > 0 ? 'downstream' : 'upstream';
    (side === 'upstream' ? upstream : downstream).add(n.id);
    if (show[side]) requested.add(n.id);
  }
  const reached = walk(root, all, requested);
  const expanded = new Set([...requested].filter((id) => all.has(id) && reached.has(id)));

  // Only ontology mode projects visual roles onto the center. Switching
  // layers must not change which technical paths the user has opened.
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const permitted = (id: string) =>
    show.layer === 'combined' ||
    id === root ||
    (byId.get(id)?.kind === 'OntologyEntity') === (show.layer === 'ontology');
  const links = show.layer === 'ontology' ? entityLinks(graph) : graph.edges;
  const children =
    show.layer === 'combined'
      ? all
      : childrenOf(
          graph,
          links.filter((e) => permitted(e.sourceNodeId) && permitted(e.targetNodeId)),
        );
  if (show.layer !== 'combined') {
    for (const side of [upstream, downstream]) {
      for (const id of side) if (!children.has(id)) side.delete(id);
    }
  }
  const visible = show.layer === 'combined' ? reached : walk(root, children, expanded);
  const nodes = graph.nodes.filter((n) => visible.has(n.id));
  const edges = links.filter(({ sourceNodeId: a, targetNodeId: b }) => {
    if (!visible.has(a) || !visible.has(b)) return false;
    // A shared node can survive a fold. Hide just the closed path's edge.
    // Links between immediate neighbors have no separate drill control.
    const forward = children.get(a)?.has(b);
    const reverse = children.get(b)?.has(a);
    return (!forward && !reverse) || (forward && expanded.has(a)) || (reverse && expanded.has(b));
  });
  return {
    ...graph,
    nodes,
    edges,
    drill: { expanded, children, upstream, downstream },
    coverage: { ...graph.coverage, nodeCount: nodes.length, edgeCount: edges.length },
  };
}
