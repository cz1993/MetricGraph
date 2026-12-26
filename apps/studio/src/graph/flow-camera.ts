import type { Camera, Size } from './camera.js';
import type { FlowLayout } from './flow-layout.js';

// Keep card text readable on a phone. Fit is an explicit request to see
// the whole diagram, including very large models.
export function flowScale(flow: FlowLayout, size: Size) {
  const fit = Math.min(size.width / flow.width, size.height / flow.height);
  const scale = Math.max(0.82, fit);
  return { scale, fit: fit / scale };
}

function placement(flow: FlowLayout, size: Size, view: Camera) {
  const k = flowScale(flow, size).scale * view.zoom;
  const x = size.width * (0.5 + view.dx) - (flow.width / 2 + view.pivot.x) * k;
  const y = size.height * (0.5 + view.dy) - (flow.height / 2 + view.pivot.y) * k;
  return { x, y, k };
}

export function flowTransform(flow: FlowLayout, size: Size, view: Camera) {
  const { x, y, k } = placement(flow, size, view);
  return `translate(${x}px, ${y}px) scale(${k})`;
}

// Pan only as far as needed when a drill opens outside a narrow viewport.
// At high zoom the next card can be larger than the whole screen.
export function revealCards(flow: FlowLayout, size: Size, view: Camera, ids: string[]) {
  const cards = ids.map((id) => flow.cards.get(id)!);
  const { x, y, k } = placement(flow, size, view);
  function shift(start: number, end: number, limit: number) {
    if (end - start > limit) return (limit - start - end) / 2;
    return Math.max(-start, Math.min(0, limit - end));
  }
  const left = Math.max(0, Math.min(...cards.map((c) => c.x)) - 14);
  const right = Math.min(flow.width, Math.max(...cards.map((c) => c.x + c.width)) + 14);
  const top = Math.max(0, Math.min(...cards.map((c) => c.y)) - 12);
  const bottom = Math.min(flow.height, Math.max(...cards.map((c) => c.y + c.height)) + 12);
  const dx = shift(x + left * k, x + right * k, size.width);
  const dy = shift(y + top * k, y + bottom * k, size.height);
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return view;
  return { ...view, dx: view.dx + dx / size.width, dy: view.dy + dy / size.height };
}
