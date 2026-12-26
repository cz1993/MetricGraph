import type { GraphNode, GraphViewModel } from '@metricgraph/contracts';
import type { Connection } from './scene.js';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Card extends Rect {
  center: boolean;
  kind: string;
}
export interface FlowLayout {
  width: number;
  height: number;
  cards: Map<string, Card>;
  lanes: (Rect & { label: string; tone: string })[];
  entitiesOnly: boolean;
}
export const midX = (r: Rect) => r.x + r.width / 2;
export const midY = (r: Rect) => r.y + r.height / 2;
const bottom = (r: Rect) => r.y + r.height;
const right = (r: Rect) => r.x + r.width;

function groupBy(nodes: GraphNode[], key: (n: GraphNode) => string) {
  const groups = new Map<string, GraphNode[]>();
  for (const node of nodes) {
    const k = key(node);
    const list = groups.get(k) ?? [];
    list.push(node);
    groups.set(k, list);
  }
  return groups;
}

// Each row and port refers to a scan node. Lay out the complete branches once
// so that folding one side leaves the center and the other side in place.
export function flowLayout(
  graph: GraphViewModel,
  layer: 'combined' | 'lineage' | 'ontology',
): FlowLayout {
  const root = graph.nodes.find((n) => n.id === graph.focusNodeId)!;
  const ofKind = (kind: string) => graph.nodes.filter((n) => n.kind === kind);
  const cards: FlowLayout['cards'] = new Map();
  const lanes: FlowLayout['lanes'] = [];
  function put(n: GraphNode, x: number, y: number, width: number, height: number) {
    cards.set(n.id, { center: n === root, kind: n.kind, x, y, width, height });
  }
  function stack(
    list: GraphNode[],
    x: number,
    width: number,
    cy: number,
    pitch: number,
    height: number,
  ) {
    list.forEach((n, i) =>
      put(n, x, cy + (i - (list.length - 1) / 2) * pitch - height / 2, width, height),
    );
  }
  const entities = ofKind('OntologyEntity');
  if (layer === 'ontology') {
    const inputs = entities.filter((n) => n.properties.role === 'Calculation input');
    const context = entities.filter((n) => !inputs.includes(n));
    const height = Math.max(374, Math.max(inputs.length, context.length) * 92 + 66);
    const cy = height / 2 + 12;
    put(root, 446, cy - 43, 208, 86);
    stack(inputs, 78, 218, cy, 92, 66);
    stack(context, 804, 218, cy, 92, 66);
    for (const [i, label] of [
      'Calculation inputs',
      'Measure',
      'Related entities & visual context',
    ].entries())
      lanes.push({
        label,
        x: [0, 370, 730][i]!,
        width: [370, 360, 370][i]!,
        y: 0,
        height,
        tone: i === 1 ? 'blue' : 'cyan',
      });
    return { cards, lanes, width: 1100, height, entitiesOnly: true };
  }

  const tables = ofKind('ModelTable');
  const fields = groupBy(ofKind('ModelColumn'), (n) => String(n.properties.table));
  const groups = new Set([...tables.map((n) => n.sourceRecordId), ...fields.keys()]);
  const sources = ofKind('SourceAsset').sort((a, b) => a.layout.x - b.layout.x);
  const books = ofKind('BookOfRecord');
  const measures = ofKind('ObservedMeasure').filter((n) => n !== root);
  const inputs = measures.filter((n) => n.layout.x < 0).sort((a, b) => a.layout.x - b.layout.x);
  const consumers = measures.filter((n) => n.layout.x > 0).sort((a, b) => a.layout.x - b.layout.x);
  const visuals = ofKind('ReportVisual');
  // Align direct bindings with the focus, leaving the rows above and below
  // for measures that lead to an observed visual.
  const firstDirect = visuals.findIndex((n) => n.layout.x === 1);
  if (firstDirect >= 0 && visuals.length % 2)
    visuals.splice(Math.floor(visuals.length / 2), 0, visuals.splice(firstDirect, 1)[0]!);
  const split = Math.ceil(consumers.length / 2);
  const consumerRows = firstDirect >= 0 ? 2 * split + 1 : consumers.length;
  const modelHeight = groups.size * 58 + ofKind('ModelColumn').length * 41 - 14;
  const sourceHeight = books.length * 88 + sources.length * 72;
  const body = Math.max(
    278,
    modelHeight + 32,
    sourceHeight,
    inputs.length * 90 + 56,
    consumerRows * 88,
    visuals.length * 88,
  );
  const cy = 36 + body / 2;
  const hasEntities = layer === 'combined' && entities.length > 0;
  const entityRows = Math.ceil(entities.length / 5);
  const height = 36 + body + (hasEntities ? 20 + entityRows * 90 : 0);
  const lane = (x: number, end: number, label: string, tone: string) =>
    lanes.push({ x, y: 0, width: end - x, height: 36 + body, label, tone });
  lane(0, 164, 'Sources', 'amber');
  lane(164, 315, 'Model fields', 'slate');
  lane(315, 656, 'Calculations', 'blue');
  lane(656, 890, 'Dependent measures', 'blue');
  lane(890, 1100, 'Power BI visuals', 'violet');

  // Start beside the table with its direct input. Follow source arrows up
  // from the proposed authority to the item feeding the semantic model.
  let sourceBottom = cy + sourceHeight / 2;
  for (const n of [...books, ...sources]) {
    const h = n.kind === 'BookOfRecord' ? 80 : 64;
    // Leave room for the 12px return path between nonadjacent sources.
    put(n, 16, sourceBottom - h - 4, 144, h);
    sourceBottom -= h + 8;
  }
  let y = cy - modelHeight / 2;
  for (const name of groups) {
    const table = tables.find((n) => n.sourceRecordId === name);
    if (table) put(table, 178, y, 124, 44);
    y += 44;
    for (const field of fields.get(name) ?? []) {
      put(field, 178, y, 124, 41);
      y += 41;
    }
    y += 14;
  }
  stack(inputs, 328, 120, cy + 36, 86, 58);
  put(root, 474, cy - 43, 152, 86);
  // Leave the middle row open for direct bindings to visuals.
  if (firstDirect >= 0) {
    consumers.forEach((n, i) =>
      put(n, 682, cy - 30 + 88 * (i - split + (i >= split ? 1 : 0)), 179, 60),
    );
  } else stack(consumers, 682, 179, cy, 88, 60);
  stack(visuals, 914, 172, cy, 88, 68);
  if (hasEntities) {
    const start = 36 + body;
    lanes.push({
      x: 0,
      y: start,
      width: 1100,
      height: height - start,
      label: 'Ontology',
      tone: 'cyan',
    });
    // Carry visual order into the business layer to reduce line crossings.
    const order = new Map(visuals.map((v, i) => [v.id, i]));
    const rank = (n: GraphNode) => {
      if (n.properties.role === 'Calculation input') return -1;
      const visual = graph.edges.find((e) => e.sourceNodeId === n.id && e.type === 'GROUPS_VISUAL');
      return visual ? (order.get(visual.targetNodeId) ?? Infinity) : Infinity;
    };
    entities.sort((a, b) => rank(a) - rank(b));
    const columns = Math.min(5, entities.length);
    const pitch = Math.min(211, 910 / columns);
    const origin = columns === 1 ? 550 : Math.min(996 - (columns - 1) * pitch, 515);
    entities.forEach((n, i) =>
      put(
        n,
        origin + (i % columns) * pitch - 79,
        start + 23 + Math.floor(i / columns) * 90,
        158,
        56,
      ),
    );
  }
  return { width: 1100, height, cards, lanes, entitiesOnly: false };
}

// Curves turn only inside the gutters. A vertical attachment at the
// target distinguishes a visual's dimension from its measure binding.
export function flowPath(a: Card, b: Card, edge: Connection, layout: FlowLayout): string {
  const ax = midX(a),
    ay = midY(a),
    bx = midX(b),
    by = midY(b);
  const between = (x: number, y: number, toX: number, toY: number) => {
    const half = (x + toX) / 2;
    return `M${x},${y} C${half},${y} ${half},${toY} ${toX},${toY}`;
  };
  if (layout.entitiesOnly && a.kind === 'OntologyEntity' && b.kind === 'OntologyEntity') {
    if (ax !== bx) {
      const high = by < ay;
      const gutter = high
        ? Math.min(ay, by, layout.height / 2 - 74)
        : Math.max(ay, by, layout.height / 2 + 92);
      const offset = high ? -17 : 17;
      return ax < bx
        ? `M${right(a)},${ay + offset} H360 V${gutter} H735 V${by + offset} H${b.x - 3}`
        : `M${a.x},${ay + offset} H735 V${gutter} H360 V${by + offset} H${right(b) + 3}`;
    }
  }
  if (edge.type === 'GROUPS_VISUAL') {
    if (
      ax >= b.x &&
      ![...layout.cards.values()].some((c) => c.kind === 'ReportVisual' && c.y > b.y)
    )
      return `M${ax},${a.y} V${bottom(b) + 3}`;
    const first = by < layout.height / 2 - 63;
    const gutter = b.x - (first ? 36 : 18);
    return `M${ax},${a.y} v${first ? -19 : -10} H${gutter} V${by + 18} H${b.x - 3}`;
  }
  if (
    a.kind === 'OntologyEntity' &&
    b.kind === 'OntologyEntity' &&
    !layout.entitiesOnly &&
    Math.abs(ax - bx) > 225
  ) {
    return `M${ax},${bottom(a)} v15 H${bx} V${bottom(b) + 3}`;
  }
  if (edge.type === 'DESCRIBES' && !layout.entitiesOnly) {
    const gutter = b.x - 17;
    return `M${ax},${a.y} v-14 H${gutter} V${bottom(b) + 27} H${bx} V${bottom(b) + 3}`;
  }
  if (ax === bx) {
    if (Math.abs(by - ay) > 120) {
      const gutter = a.x - 12;
      return `M${a.x},${ay} H${gutter} V${by} H${b.x - 3}`;
    }
    return ay < by ? `M${ax},${bottom(a)} V${b.y - 3}` : `M${ax},${a.y} V${bottom(b) + 3}`;
  }
  if ((a.kind === 'ModelColumn' || a.kind === 'ModelTable') && b.center) {
    const aboveInputs = [...layout.cards.values()]
      .filter((c) => c.kind === 'ObservedMeasure' && c.x < b.x)
      .map((c) => c.y - 12);
    const track = Math.min(b.y - 36, ...aboveInputs);
    return `M${right(a)},${ay} H${right(a) + 14} V${track} H${bx - 33} V${b.y - 3}`;
  }
  if (a.center && b.kind === 'ReportVisual' && ay !== by) {
    return `M${right(a)},${ay} H870 V${by} H${b.x - 3}`;
  }
  if (a.kind === 'ObservedMeasure' && b.kind === 'ObservedMeasure' && !layout.entitiesOnly) {
    if (ay === by) return between(right(a), ay, b.x - 3, by);
    const shift = ay < by ? -15 : 15;
    if (a.center) return between(right(a), ay - shift, b.x - 3, by);
    return between(right(a), ay, b.x - 3, by + shift);
  }
  return ax < bx ? between(right(a), ay, b.x - 3, by) : between(a.x, ay, right(b) + 3, by);
}
