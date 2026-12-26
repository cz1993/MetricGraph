import type { Camera, Size } from './camera.js';
import type { FlowLayout } from './flow-layout.js';

// Keep card text readable on a phone. Fit is an explicit request to see
// the whole diagram, including very large models.
export function flowScale(flow: FlowLayout, size: Size) {
  const fit = Math.min(size.width / flow.width, size.height / flow.height);
  const scale = Math.max(0.82, fit);
  return { scale, fit: fit / scale };
}

export function flowTransform(flow: FlowLayout, size: Size, view: Camera) {
  const k = flowScale(flow, size).scale * view.zoom;
  const x = size.width * (0.5 + view.dx) - (flow.width / 2 + view.pivot.x) * k;
  const y = size.height * (0.5 + view.dy) - (flow.height / 2 + view.pivot.y) * k;
  return `translate(${x}px, ${y}px) scale(${k})`;
}
