import { ontologyEdges } from '@metricgraph/graph';
import { project, rotate, type Camera, type Size, type ScreenPoint } from './camera.js';
import { graphNodeVolume, type Scene, type Point } from './scene.js';
import { symbolFor } from './marks.js';
import { layers, type Mark, type Tone } from '../DiagramSymbol.js';

type Dot = Point & { r: number; index: number };
type Box = ScreenPoint & { width: number; height: number; index: number };
type Caption = Box & { name: string; subtitle?: string };
const paths = new Map<string, Path2D>();
function drawSymbol(g: CanvasRenderingContext2D, p: Dot, mark: Mark, color: string, paper: string) {
  g.save();
  g.translate(p.x, p.y);
  if (mark === 'globe') g.rotate((-24 * Math.PI) / 180);
  g.scale(p.r / 20, p.r / 20);
  g.translate(-20, -20);
  g.lineJoin = 'round';
  const alpha = g.globalAlpha;
  for (const layer of layers(mark)) {
    let path = paths.get(layer.path);
    if (!path) {
      path = new Path2D(layer.path);
      paths.set(layer.path, path);
    }
    g.globalAlpha = alpha * (layer.opacity ?? 1);
    if (layer.fill) {
      g.fillStyle = layer.fill === 'ink' ? color : paper;
      g.fill(path);
    }
    g.strokeStyle = layer.light ? paper : color;
    g.lineWidth = layer.width ?? 1;
    g.stroke(path);
  }
  g.restore();
}

function drawAxes(g: CanvasRenderingContext2D, view: Camera, size: Size, ink: string) {
  if (size.width < 520 || size.height < 345) return;
  const x = 48,
    y = size.height - 42;
  g.save();
  g.strokeStyle = g.fillStyle = ink;
  g.font = '10px ui-monospace, monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 1;
  const origin = { ...view, pivot: { x: 0, y: 0, z: 0 } };
  for (const [name, point] of Object.entries({
    X: { x: 0.707, y: 0.408, z: 0.577 },
    Y: { x: -0.707, y: 0.408, z: 0.577 },
    Z: { x: 0, y: -0.816, z: 0.577 },
  })) {
    const axis = rotate(point, origin);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + axis.x * 30, y + axis.y * 30);
    g.stroke();
    g.fillText(name, x + axis.x * 41, y + axis.y * 41);
  }
  g.restore();
}

function edge(g: CanvasRenderingContext2D, a: Dot, b: Dot, arrow: boolean) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    length = Math.hypot(dx, dy);
  if (length <= a.r + b.r) return;
  const x = dx / length,
    y = dy / length;
  const endX = b.x - x * (b.r + 2),
    endY = b.y - y * (b.r + 2);
  g.moveTo(a.x + a.r * x, a.y + a.r * y);
  g.lineTo(endX, endY);
  if (arrow && length > a.r + b.r + 15) {
    g.lineTo(endX - 6 * x + 3 * y, endY - 6 * y - 3 * x);
    g.moveTo(endX, endY);
    g.lineTo(endX - 6 * x - 3 * y, endY - 6 * y + 3 * x);
  }
}

function inkFor(canvas: HTMLCanvasElement) {
  const css = getComputedStyle(canvas);
  const color = (name: string) => css.getPropertyValue('--map-' + name).trim();
  const tones: Tone[] = ['ink', 'blue', 'cyan', 'slate', 'amber', 'red', 'violet'];
  return {
    font: css.fontFamily,
    paper: color('paper'),
    edge: color('edge'),
    label: color('label'),
    focus: color('focus'),
    tones: Object.fromEntries(tones.map((name) => [name, color(name)])) as Record<Tone, string>,
  };
}

function overlaps(a: Box, b: Box) {
  return (
    a.x < b.x + b.width + 3 &&
    a.x + a.width + 3 > b.x &&
    a.y < b.y + b.height + 3 &&
    a.y + a.height + 3 > b.y
  );
}

// Keep the symbols and names facing the reader. Positions and hit boxes
// always refer to the same completed frame, even during a fast gesture.
export function networkRenderer(canvas: HTMLCanvasElement, scene: Scene) {
  const g = canvas.getContext('2d')!;
  let ink = inkFor(canvas);
  const styles = scene.nodes.map(symbolFor);
  const toggles = new Map<number, HTMLElement>();
  for (const button of canvas.parentElement?.querySelectorAll<HTMLElement>('[data-drill]') ?? [])
    toggles.set(Number(button.dataset.drill), button);
  const center = scene.center ? scene.index.get(scene.center) : undefined;
  const network = center !== undefined;
  if (center !== undefined) styles[center] = { mark: 'facet', tone: 'blue' };
  const rank = scene.nodes.map(
    (n, i) => Math.cbrt(graphNodeVolume(n.kind)) * 5 + Math.min(12, scene.neighbors[i]!.size),
  );
  const order = scene.nodes.map((_, i) => i).sort((a, b) => rank[b]! - rank[a]!);
  let dots: Dot[] = [];
  let boxes: Caption[] = [];
  let previousView: Camera | undefined;
  let previousSize: Size | undefined;
  const measures = new Map<string, number>();
  let lastFont = '';
  function measure(label: string) {
    if (!measures.has(label)) measures.set(label, g.measureText(label).width);
    return measures.get(label)!;
  }
  function caption(box: Caption, reading: boolean) {
    boxes.push(box);
    const { x, y, height, name } = box;
    const button = toggles.get(box.index);
    const width = box.width - (button ? 27 : 0);
    if (button) {
      button.style.left = x + width + 13 + 'px';
      button.style.top = y + height / 2 + 'px';
      button.style.visibility = 'visible';
    }
    g.fillStyle = reading ? ink.focus : ink.paper;
    g.beginPath();
    g.roundRect(x, y, width, height, 5);
    g.fill();
    g.fillStyle = reading ? ink.paper : ink.label;
    g.fillText(name, x + width / 2, y + (box.subtitle ? 11 : height / 2 + 0.5));
    if (box.subtitle) {
      g.save();
      g.font = '550 11px ' + ink.font;
      g.fillStyle = reading ? ink.paper : ink.tones[styles[box.index]!.tone];
      g.fillText(box.subtitle, x + width / 2, y + 27, width - 10);
      g.restore();
    }
  }
  function paint(view: Camera, size: Size, selected: number, hover: number) {
    const { width, height } = size;
    const active = hover >= 0 ? hover : selected;
    const nearby = scene.neighbors[active];
    const compact = width < 510;
    const unit =
      (network && scene.nodes.length <= 25
        ? compact
          ? 4.6
          : Math.min(7.2, height / 57)
        : scene.nodes.length <= 18
          ? compact
            ? 5
            : 7.6
          : Math.max(2.9, Math.min(6.8, width / 135, height / 94))) *
      Math.min(1.7, Math.sqrt(view.zoom));
    g.clearRect(0, 0, width, height);
    dots = scene.positions.map((p, index) => {
      const pos = project(p, view, size);
      const r = network
        ? unit *
          (index === center ? 2.7 : scene.nodes[index]!.kind === 'ObservedMeasure' ? 1.15 : 1.68)
        : Math.max(
            3,
            Math.cbrt(graphNodeVolume(scene.nodes[index]!.kind)) *
              unit *
              Math.max(0.65, 1 + pos.z * 0.22),
          );
      return { ...pos, r, index };
    });
    const sorted = dots
      .filter((d) => d.x >= -d.r && d.x <= width + d.r && d.y >= -d.r && d.y <= height + d.r)
      .sort((a, b) => a.z - b.z);
    const emphasis =
      hover >= 0 ||
      (selected >= 0 && selected !== (center ?? scene.index.get('graph-enterprise-estate')));
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const lit = scene.links.filter(({ from, to }) => from === active || to === active);
    if (network) {
      for (const { from, to, type } of scene.links) {
        const highlighted = from === active || to === active;
        const relation = ontologyEdges.has(type);
        g.strokeStyle =
          type === 'PROPOSED_AUTHORITY'
            ? ink.tones.amber
            : relation
              ? ink.tones.cyan
              : scene.nodes[to]?.kind === 'ReportVisual'
                ? ink.tones.violet
                : ink.tones.blue;
        g.lineWidth = highlighted ? 1.9 : 1.35;
        g.globalAlpha = highlighted ? 1 : emphasis ? 0.36 : 0.72;
        g.setLineDash(relation ? [5, 4] : []);
        g.beginPath();
        edge(g, dots[from]!, dots[to]!, true);
        g.stroke();
      }
    } else {
      g.strokeStyle = ink.edge;
      g.lineWidth = 1;
      g.globalAlpha = emphasis ? 0.19 : 0.37;
      for (const dashed of [false, true]) {
        g.setLineDash(dashed ? [4, 4] : []);
        g.beginPath();
        for (const { from, to, type } of scene.links) {
          if ((type === 'SIMILAR_TO' || type === 'CONTAINS_REPORT') !== dashed) continue;
          edge(g, dots[from]!, dots[to]!, false);
        }
        g.stroke();
      }
      g.globalAlpha = 0.94;
      g.lineWidth = 1.8;
      for (const { from, to, type } of lit) {
        g.strokeStyle =
          type === 'CONFLICTS_WITH'
            ? ink.tones.red
            : type === 'SIMILAR_TO'
              ? ink.tones.amber
              : ink.focus;
        g.setLineDash(type === 'SIMILAR_TO' || type === 'CONTAINS_REPORT' ? [5, 4] : []);
        g.beginPath();
        edge(g, dots[from]!, dots[to]!, true);
        g.stroke();
      }
    }
    g.setLineDash([]);
    const priority = [
      ...new Set([
        hover,
        selected,
        center ?? -1,
        ...(network
          ? order.filter((i) =>
              ['SourceAsset', 'BookOfRecord', 'ReportVisual', 'OntologyEntity'].includes(
                scene.nodes[i]!.kind,
              ),
            )
          : []),
        ...(nearby ?? []),
        ...order,
      ]),
    ].filter((i) => i >= 0);
    for (const p of sorted) {
      const i = p.index;
      if (i === selected || i === hover) continue;
      g.globalAlpha =
        emphasis && i !== center && !nearby?.has(i)
          ? network
            ? 0.61
            : 0.38
          : Math.min(1, 0.91 + p.z * 0.18);
      const { tone, mark } = styles[i]!;
      drawSymbol(g, p, mark, ink.tones[tone], ink.paper);
    }
    g.globalAlpha = 1;
    for (const i of new Set([selected, hover])) {
      if (i < 0) continue;
      const p = dots[i]!,
        { tone, mark } = styles[i]!;
      g.fillStyle = ink.paper;
      g.strokeStyle = ink.focus;
      g.lineWidth = 1.7;
      g.beginPath();
      g.arc(p.x, p.y, p.r + 4, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      drawSymbol(g, p, mark, ink.tones[tone], ink.paper);
    }
    if (!network && !scene.flat) drawAxes(g, view, size, ink.edge);

    const reserved: Box[] = sorted.map(({ x, y, r, index }) => ({
      x: x - r,
      y: y - r,
      width: r * 2,
      height: r * 2,
      index,
    }));
    if (!network && !scene.flat && width >= 520 && height >= 345)
      reserved.push({ index: -1, x: 0, y: height - 88, width: 95, height: 88 });
    const limit = network
      ? Math.min(70, Math.max(12, Math.round((width * height) / 9700)))
      : Math.min(24, Math.max(4, Math.round(((width * height) / 30000) * Math.sqrt(view.zoom))));
    g.font = '650 ' + (compact ? 11 : 13) + 'px ' + ink.font;
    if (g.font !== lastFont) {
      measures.clear();
      lastFont = g.font;
    }
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    // Highlight the caption under the cursor in place. Expanding its text or
    // flipping it to the other side of a node would move the click target.
    const held =
      previousView === view && previousSize === size
        ? boxes.find((box) => box.index === hover)
        : undefined;
    previousView = view;
    previousSize = size;
    boxes = [];
    for (const button of toggles.values()) button.style.visibility = 'hidden';
    for (const i of priority) {
      if (boxes.length >= limit) break;
      if (held && held.index === i) {
        caption(held, true);
        continue;
      }
      const p = dots[i]!;
      if (p.x < 0 || p.x > width || p.y < 0 || p.y > height) continue;
      const reading = i === hover || i === selected;
      if (!network && emphasis && !reading && !nearby?.has(i) && view.zoom < 1.45) continue;
      const item = scene.nodes[i]!;
      if (!reading && item.workspace?.workspaceId === 'unknown-workspace') continue;
      const label =
        network && item.kind === 'SourceAsset' && !reading
          ? item.label.split(' · ')[0]!
          : network && item.kind === 'ObservedMeasure' && item.record!.layout.x < 0
            ? '[' + item.label + ']'
            : reading
              ? item.label
              : item.kind === 'DataProduct'
                ? item.label.replace(/ data product$/i, '')
                : item.label;
      const maxWidth = Math.min(
        width - 18,
        reading ? 285 : compact ? 116 : network ? Math.max(86, Math.min(168, width * 0.2)) : 166,
      );
      let name = label.slice(0, 64);
      if (measure(name) > maxWidth - 12 || label.length > 64) {
        let end = name.length;
        while (end > 1 && measure(name.slice(0, end) + '…') > maxWidth - 12) end--;
        name = name.slice(0, end) + '…';
      }
      const report = item.record?.properties.report;
      const subtitle =
        network && !compact && item.kind === 'BookOfRecord'
          ? 'Proposed book of record'
          : network && !compact && item.kind === 'ReportVisual' && typeof report === 'string'
            ? report.length > 26
              ? report.slice(0, 25) + '…'
              : report
            : undefined;
      const w =
          Math.ceil(
            Math.max(
              measure(name),
              subtitle ? Math.min(maxWidth - 12, measure(subtitle) * 0.87) : 0,
            ),
          ) +
          12 +
          (toggles.has(i) ? 27 : 0),
        h = subtitle ? 37 : toggles.has(i) ? 26 : compact ? 19 : 22;
      const offset = p.r + (reading ? 9 : 5);
      const candidates = [
        ...(network && item.kind === 'BookOfRecord'
          ? [
              [p.x - w / 2, p.y + offset],
              [p.x - w / 2, p.y + offset + 16],
            ]
          : []),
        ...(network && item.kind === 'OntologyEntity' && p.y > height * 0.7
          ? [[p.x - w / 2, p.y + offset]]
          : []),
        ...(network && item.kind === 'ReportVisual' && p.y >= height * 0.43
          ? [[p.x - w / 2, p.y + offset]]
          : []),
        [p.x - w / 2, p.y - offset - h],
        [p.x - w / 2, p.y + offset],
        [p.x + offset, p.y - h / 2],
        [p.x - offset - w, p.y - h / 2],
        [p.x - 6, p.y - offset - h],
        [p.x - w + 6, p.y - offset - h],
        [p.x - 6, p.y + offset],
        [p.x - w + 6, p.y + offset],
      ];
      let match: Box | undefined;
      for (const [x, y] of candidates) {
        const box = {
          index: i,
          x: Math.max(5, Math.min(width - w - 5, Math.round(x!))),
          y: Math.round(y!),
          width: w,
          height: h,
        };
        if (
          box.y < 4 ||
          box.y + h > height - 4 ||
          overlaps(box, { x: p.x - p.r, y: p.y - p.r, width: p.r * 2, height: p.r * 2, index: i })
        )
          continue;
        if (boxes.some((b) => overlaps(b, box))) continue;
        if (reading) match ??= box;
        if (!reserved.some((b) => overlaps(b, box))) {
          match = box;
          break;
        }
      }
      if (match) caption({ ...match, name, ...(subtitle ? { subtitle } : {}) }, reading);
    }
  }
  function hit({ x, y }: ScreenPoint) {
    const box = boxes.find(
      (b) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height,
    );
    if (box) return box.index;
    let index = -1,
      best = Infinity;
    for (const p of dots) {
      const distance = Math.hypot(x - p.x, y - p.y);
      const score = distance / p.r;
      if (distance < Math.max(12, p.r + 3) && score < best) {
        index = p.index;
        best = score;
      }
    }
    return index;
  }
  return {
    paint,
    hit,
    refresh: () => {
      ink = inkFor(canvas);
      measures.clear();
    },
  };
}
