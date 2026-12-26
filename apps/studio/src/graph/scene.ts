import type { FlowLayout } from './flow-layout.js';
import type { GraphEdge, GraphNode, GraphViewModel } from '@metricgraph/contracts';

export type Point = { x: number; y: number; z: number };
export type DiagramNode = {
  id: string;
  label: string;
  kind: string;
  record?: GraphNode;
  workspace?: WorkspaceContainerSelection;
};
export type Connection = { from: number; to: number; type: string; detail?: string };
export interface Scene {
  center?: string;
  flat?: boolean;
  flow?: FlowLayout;
  nodes: DiagramNode[];
  links: Connection[];
  index: Map<string, number>;
  neighbors: Set<number>[];
  positions: Point[];
}
export function textProperty(value: unknown, fallback: string) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  return fallback;
}

export function recordState(node?: GraphNode) {
  return textProperty(node?.properties.status ?? node?.properties.conformance, 'Observed');
}

export interface WorkspaceContainerSelection {
  key: string;
  name: string;
  workspaceId: string;
  reportCount: number;
  certifiedReports: number;
  promotedReports: number;
  unendorsedReports: number;
  unknownEndorsements: number;
  orphanedReports: number;
  completeCoverageReports: number;
  semanticModels: string[];
  purposes: string[];
  governanceStatus: string;
  auditSignals: string[];
}

function workspaceSelections(nodes: GraphNode[], edges: GraphEdge[]) {
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const purposeByReportId = new Map(
    edges
      .filter((edge) => edge.type === 'PUBLISHES_REPORT')
      .flatMap((edge) => {
        const source = nodesById.get(edge.sourceNodeId);
        const target = nodesById.get(edge.targetNodeId);
        return source?.kind === 'DataProduct' && target?.kind === 'Report'
          ? ([[target.id, source.label]] as Array<[string, string]>)
          : [];
      }),
  );
  const groups = nodes
    .filter((node) => node.kind === 'Report')
    .reduce((result, node) => {
      const workspaceId = textProperty(node.properties.workspaceId, 'unknown-workspace');
      const name = textProperty(
        node.properties.workspaceName ?? node.properties.workspaceId,
        'Unknown workspace',
      );
      const key = workspaceId === 'unknown-workspace' ? 'unresolved:' + node.id : workspaceId;
      const current = result.get(key) ?? { key, name, workspaceId, reports: [] };
      current.reports.push(node);
      result.set(key, current);
      return result;
    }, new Map<string, { key: string; name: string; workspaceId: string; reports: GraphNode[] }>());

  return [...groups.values()].map(({ key, name, workspaceId, reports }) => {
    const endorsements = reports.map((node) =>
      textProperty(node.properties.endorsement, 'unknown').toLowerCase(),
    );
    const certifiedReports = endorsements.filter((value) => value === 'certified').length;
    const promotedReports = endorsements.filter((value) => value === 'promoted').length;
    const orphanedReports = reports.filter(
      (node) =>
        !node.properties.semanticModelId ||
        textProperty(node.properties.semanticModelId, '').includes('Missing datasetId'),
    ).length;
    const completeCoverageReports = reports.filter(
      (node) => textProperty(node.properties.coverage, '') === 'COMPLETE',
    ).length;
    const unendorsedReports = endorsements.filter((value) => value === 'none').length;
    const unknownEndorsements =
      reports.length - certifiedReports - promotedReports - unendorsedReports;
    const selection: WorkspaceContainerSelection = {
      key,
      name,
      workspaceId,
      reportCount: reports.length,
      certifiedReports,
      promotedReports,
      unendorsedReports,
      unknownEndorsements,
      orphanedReports,
      completeCoverageReports,
      semanticModels: [
        ...new Set(
          reports.map((node) => textProperty(node.properties.semanticModelName, 'Unknown model')),
        ),
      ],
      purposes: [
        ...new Set(reports.flatMap((node) => purposeByReportId.get(node.id) ?? [])),
      ].sort(),
      governanceStatus:
        orphanedReports > 0
          ? 'Incomplete lineage'
          : certifiedReports === reports.length
            ? 'Certified workspace reporting'
            : certifiedReports + promotedReports > 0
              ? 'Mixed endorsement posture'
              : unknownEndorsements
                ? 'Unconfirmed endorsement'
                : 'Unendorsed reporting surface',
      auditSignals: [
        `${reports.length} ${reports.length === 1 ? 'report' : 'reports'} in this view`,
        `${completeCoverageReports}/${reports.length} with complete metadata coverage`,
        orphanedReports
          ? `${orphanedReports} without confirmed model lineage`
          : 'All reports have semantic model lineage',
        certifiedReports || promotedReports
          ? `${certifiedReports} certified · ${promotedReports} promoted`
          : 'No Power BI report endorsement captured',
      ],
    };
    return { selection, reports };
  });
}

export function graphNodeVolume(kind: string) {
  if (kind === 'DataProduct') return 64;
  if (kind === 'KPIConcept') return 36;
  if (kind === 'Workspace') return 27;
  if (kind === 'KPIContractVersion' || kind === 'KPIVariant') return 12;
  if (kind === 'Report' || kind === 'SemanticModel') return 8;
  if (kind === 'ObservedMeasure') return 1;
  return 4;
}

// The API bounds a neighborhood to 150 records. Lay it out once, independently
// of the canvas size, camera and selected node. Keep source metadata immutable.
export function buildScene(
  model: GraphViewModel,
  network?: Map<string, Point>,
  flat = false,
  flow?: FlowLayout,
): Scene {
  const nodes: DiagramNode[] = model.nodes.map((record) => ({
    id: record.id,
    label: record.label,
    kind: record.kind,
    record,
  }));
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const links: Connection[] = [];
  for (const edge of model.edges) {
    const from = index.get(edge.sourceNodeId),
      to = index.get(edge.targetNodeId);
    if (from !== undefined && to !== undefined)
      links.push({
        from,
        to,
        type: edge.type,
        ...(typeof edge.properties.detail === 'string' ? { detail: edge.properties.detail } : {}),
      });
  }
  for (const { selection, reports } of network
    ? []
    : workspaceSelections(model.nodes, model.edges)) {
    const id = 'workspace::' + selection.key;
    const from = nodes.length;
    nodes.push({ id, label: selection.name, kind: 'Workspace', workspace: selection });
    index.set(id, from);
    for (const report of reports)
      links.push({ from, to: index.get(report.id)!, type: 'CONTAINS_REPORT' });
  }
  const neighbors = nodes.map(() => new Set<number>());
  for (const { from, to } of links) {
    neighbors[from]!.add(to);
    neighbors[to]!.add(from);
  }
  const positions = flow
    ? nodes.map((n) => {
        const box = flow.cards.get(n.id)!;
        return {
          x: box.x + box.width / 2 - flow.width / 2,
          y: box.y + box.height / 2 - flow.height / 2,
          z: 0,
        };
      })
    : network
      ? nodes.map((n) => network.get(n.id)!)
      : layout(nodes, links, neighbors, index.get(model.focusNodeId) ?? 0, flat);
  return {
    nodes,
    links,
    neighbors,
    positions,
    index,
    ...(network ? { center: model.focusNodeId } : {}),
    ...(flat ? { flat: true } : {}),
    ...(flow ? { flow } : {}),
  };
}

// Start neighboring branches in separate sectors. A short, deterministic
// relaxation spaces out the marks before the first frame, never during a drag.
function layout(
  nodes: DiagramNode[],
  links: Connection[],
  neighbors: Set<number>[],
  root: number,
  flat: boolean,
): Point[] {
  if (nodes.length < 2) return nodes.map(() => ({ x: 0, y: 0, z: 0 }));
  const visited = new Set([root]);
  const branches = nodes.map(() => [] as number[]);
  const queue = [root];
  for (let i = 0; i < nodes.length; i++) {
    if (i === queue.length) {
      const start = nodes.findIndex((_, j) => !visited.has(j));
      branches[root]!.push(start);
      visited.add(start);
      queue.push(start);
    }
    const parent = queue[i]!;
    for (const child of neighbors[parent]!) {
      if (visited.has(child)) continue;
      visited.add(child);
      branches[parent]!.push(child);
      queue.push(child);
    }
  }
  const weights = nodes.map(() => 1);
  for (const i of queue.toReversed()) {
    weights[i] = Math.max(
      1,
      branches[i]!.reduce((total, j) => total + weights[j]!, 0),
    );
  }
  const depth = Math.max(1, ...nodes.map((n) => Math.abs(n.record?.layout.z ?? 0)));
  const pos = nodes.map((node, i) => ({
    x: 0,
    y: 0,
    z:
      flat || i === root
        ? 0
        : ((node.record?.layout.z ?? 0) / depth) * 0.36 + Math.sin(i * 2.4) * 0.27,
  }));
  function spread(i: number, start: number, arc: number, level: number) {
    let angle = start;
    for (const j of branches[i]!) {
      const slice = (arc * weights[j]!) / weights[i]!;
      const a = angle + slice / 2;
      pos[j]!.x = Math.cos(a) * level;
      pos[j]!.y = Math.sin(a) * level;
      spread(j, angle, slice, level + 1);
      angle += slice;
    }
  }
  spread(root, -2.74, Math.PI * 2, 1);
  const sizes = nodes.map((n) => 0.28 + 0.1 * Math.cbrt(graphNodeVolume(n.kind)));
  const forces = nodes.map(() => ({ x: 0, y: 0 }));
  for (let step = 0; step < 70; step++) {
    for (const [i, p] of pos.entries()) {
      forces[i]!.x = -p.x * 0.07;
      forces[i]!.y = -p.y * 0.07;
    }
    for (let i = 0; i < pos.length; i++) {
      const a = pos[i]!;
      for (let j = i + 1; j < pos.length; j++) {
        const b = pos[j]!,
          x = a.x - b.x,
          y = a.y - b.y;
        const d2 = x * x + y * y + 0.0001;
        const strength = (sizes[i]! + sizes[j]!) / d2;
        forces[i]!.x += x * strength;
        forces[i]!.y += y * strength;
        forces[j]!.x -= x * strength;
        forces[j]!.y -= y * strength;
      }
    }
    for (const { from, to } of links) {
      const a = pos[from]!,
        b = pos[to]!;
      const x = a.x - b.x,
        y = a.y - b.y;
      const spring = Math.sqrt(x * x + y * y) * 0.18;
      forces[from]!.x -= spring * x;
      forces[from]!.y -= spring * y;
      forces[to]!.x += spring * x;
      forces[to]!.y += spring * y;
    }
    for (const [i, p] of pos.entries()) {
      if (i === root) continue;
      const f = forces[i]!;
      const gain = Math.min(0.18, (0.78 * (1 - step / 70)) / Math.max(0.001, Math.hypot(f.x, f.y)));
      p.x += f.x * gain;
      p.y += f.y * gain;
    }
  }
  // Pack the home projection with space for the largest symbols. Bake the
  // result back into 3D once. No collision solver runs while the user orbits.
  if (nodes.length < 5) {
    const xs = pos.map((p) => p.x),
      ys = pos.map((p) => p.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2,
      cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const span = Math.max(1, ...pos.map((p) => Math.hypot(p.x - cx, p.y - cy)));
    for (const p of pos) {
      p.x = ((p.x - cx) * 0.65) / span;
      p.y = ((p.y - cy) * 0.65) / span;
    }
  } else {
    const xMax = Math.max(1, ...pos.map((p) => Math.abs(p.x)));
    const yMax = Math.max(1, ...pos.map((p) => Math.abs(p.y)));
    for (const p of pos) {
      p.x = p.x / xMax;
      p.y = p.y / yMax;
    }
    const radii = nodes.map((n) =>
      n.kind === 'DataProduct' ? 0.245 : 0.047 + 0.021 * Math.cbrt(graphNodeVolume(n.kind)),
    );
    for (let step = 0; step < 36; step++) {
      for (let i = 0; i < pos.length; i++) {
        const a = pos[i]!;
        for (let j = i + 1; j < pos.length; j++) {
          const b = pos[j]!,
            x = a.x - b.x,
            y = a.y - b.y;
          const d = Math.sqrt(x * x + y * y);
          const spacing = radii[i]! + radii[j]!;
          if (d >= spacing || !d) continue;
          const delta = (spacing - d) / d;
          const share = i === root ? 0 : j === root ? 1 : 0.5;
          a.x += x * delta * share;
          a.y += y * delta * share;
          b.x -= x * delta * (1 - share);
          b.y -= y * delta * (1 - share);
        }
        const bound = Math.max(1, Math.abs(a.x), Math.abs(a.y), Math.hypot(a.x, a.y) / 1.12);
        a.x /= bound;
        a.y /= bound;
      }
    }
  }
  for (const p of pos) {
    p.x *= 1 - p.z / 4;
    p.y *= 1 - p.z / 4;
  }
  return pos;
}
