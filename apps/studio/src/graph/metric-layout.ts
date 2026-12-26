import type { GraphNode } from '@metricgraph/contracts';
import type { Point } from './scene.js';

// The central measure is fixed at the origin. Each layer occupies its own band
// in the home projection, with depth available when the viewer orbits.
export function metricLayout(nodes: GraphNode[], root: string): Map<string, Point> {
  const bands = new Map<string, GraphNode[]>();
  const max = (items: GraphNode[]) => Math.max(1, ...items.map((n) => Math.abs(n.layout.x)));
  const upstream = nodes.filter((n) => n.kind === 'ObservedMeasure' && n.layout.x < 0);
  const downstream = nodes.filter((n) => n.kind === 'ObservedMeasure' && n.layout.x > 0);
  const sources = nodes.filter((n) => n.kind === 'SourceAsset');
  const sourceEnd = max(sources);
  const sourceStart = Math.min(sourceEnd, ...sources.map((n) => -n.layout.x));
  for (const n of nodes) {
    const depth = n.layout.x;
    const band =
      n.kind === 'ObservedMeasure' || n.kind === 'SourceAsset'
        ? n.kind + depth
        : n.kind === 'OntologyEntity' && n.properties.role === 'Visual context'
          ? 'context'
          : n.kind;
    const list = bands.get(band) ?? [];
    list.push(n);
    bands.set(band, list);
  }
  const positions = new Map<string, Point>();
  for (const [band, list] of bands) {
    const count = list.length;
    // Put the direct visual on the same row as the center measure.
    if (band === 'ReportVisual' && count % 2 === 1 && list[0]?.layout.x === 1) {
      list.splice(Math.floor(count / 2), 0, list.shift()!);
    }
    for (const [i, node] of list.entries()) {
      const depth = node.layout.x;
      const t = count === 1 ? 0 : (2 * i) / (count - 1) - 1;
      let x = 0,
        y = 0,
        z = 0;
      if (node.id !== root)
        switch (node.kind) {
          case 'OntologyEntity':
            x = band === 'context' ? 0.43 + 0.55 * t : 0.13 + 0.58 * t;
            y = band === 'context' ? 0.96 : -0.84 - 0.2 * (1 - t * t);
            z = -0.34;
            break;
          case 'BookOfRecord':
            x = -0.98;
            y = 0.65 + 0.3 * t;
            z = 0.35;
            break;
          case 'SourceAsset':
            x = -0.98 + ((sourceEnd + depth) / Math.max(1, sourceEnd - sourceStart)) * 0.17;
            y = -0.41 + 0.46 * t;
            z = -0.19;
            break;
          case 'ModelTable':
            x = -0.73;
            y = 0.05 + 0.64 * t;
            z = 0.17;
            break;
          case 'ModelColumn':
            x = -0.515;
            y = 0.08 + 0.66 * t;
            z = -0.24;
            break;
          case 'ReportVisual':
            x = 0.86;
            y = t * 0.615;
            z = 0.2;
            break;
          case 'ObservedMeasure':
            if (depth < 0) {
              x = -0.22 - (0.21 * (-depth - 1)) / Math.max(1, max(upstream) - 1);
              y = 0.18 + 0.36 * t;
              z = 0.32;
            } else {
              x = 0.395 + (0.245 * (depth - 1)) / Math.max(1, max(downstream) - 1);
              y = 0.46 * t;
              z = -0.28;
            }
            break;
        }
      const wrap = count > 6 && node.kind !== 'OntologyEntity';
      if (wrap) {
        const cols = Math.ceil(count / 6);
        x += ((i % cols) - (cols - 1) / 2) * 0.076;
        y = (Math.floor(i / cols) / 5 - 0.5) * 1.46;
        z += 0.1 * (i % cols);
      }
      positions.set(node.id, { x: x * (1 - z / 4), y: y * (1 - z / 4), z });
    }
  }
  return positions;
}
