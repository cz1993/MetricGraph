import type { Point } from './scene.js';

export interface Camera {
  yaw: number;
  pitch: number;
  zoom: number;
  dx: number;
  dy: number;
  pivot: Point;
}
export const home: Camera = {
  yaw: 0,
  pitch: 0,
  zoom: 1,
  dx: 0,
  dy: 0,
  pivot: { x: 0, y: 0, z: 0 },
};
export const minZoom = 0.4;
export const maxZoom = 8;
export type Size = { width: number; height: number };
export type ScreenPoint = { x: number; y: number };

export function rotate(p: Point, view: Camera) {
  const a = Math.cos(view.yaw),
    b = Math.sin(view.yaw);
  const c = Math.cos(view.pitch),
    d = Math.sin(view.pitch);
  const x = p.x - view.pivot.x,
    y = p.y - view.pivot.y,
    z = p.z - view.pivot.z;
  const side = x * a + z * b,
    depth = z * a - x * b;
  return { x: side, y: y * c - depth * d, z: depth * c + y * d };
}

export function project(p: Point, view: Camera, { width, height }: Size) {
  const v = rotate(p, view);
  const scale = view.zoom / (1 - v.z / 4);
  return {
    x: width * (0.5 + view.dx) + v.x * (width - 72) * 0.45 * scale,
    y: height * (0.5 + view.dy) + v.y * (height - 70) * 0.45 * scale,
    z: v.z,
  };
}

// Preserve the point beneath the cursor, or the moving midpoint of a pinch.
export function zoomAt(
  view: Camera,
  scale: number,
  anchor: ScreenPoint,
  size: Size,
  minimum = minZoom,
): Camera {
  const zoom = Math.min(maxZoom, Math.max(minimum, view.zoom * scale));
  const ratio = zoom / view.zoom;
  return {
    ...view,
    zoom,
    dx: view.dx * ratio + (anchor.x / size.width - 0.5) * (1 - ratio),
    dy: view.dy * ratio + (anchor.y / size.height - 0.5) * (1 - ratio),
  };
}

export function fitView(points: Point[], view: Camera, size: Size): Camera {
  const initial = { ...home, yaw: view.yaw, pitch: view.pitch };
  if (points.length < 2) return initial;
  const bounds = points.map((p) => project(p, initial, size));
  const xs = bounds.map((p) => p.x),
    ys = bounds.map((p) => p.y);
  const left = Math.min(...xs),
    top = Math.min(...ys),
    right = Math.max(...xs),
    bottom = Math.max(...ys);
  const zoom = Math.max(
    minZoom,
    Math.min(
      1.55,
      (size.width - 80) / Math.max(1, right - left),
      (size.height - 80) / Math.max(1, bottom - top),
    ),
  );
  return {
    ...initial,
    zoom,
    dx: (0.5 - (left + right) / size.width / 2) * zoom,
    dy: (0.5 - (top + bottom) / size.height / 2) * zoom,
  };
}

export function centerOn(view: Camera, pivot: Point, large: boolean): Camera {
  return { ...view, pivot, dx: 0, dy: 0, zoom: Math.max(view.zoom, large ? 1.7 : 1) };
}

export function interpolate(from: Camera, to: Camera, t: number): Camera {
  const lerp = (a: number, b: number) => a + (b - a) * t;
  return {
    yaw: lerp(from.yaw, to.yaw),
    pitch: lerp(from.pitch, to.pitch),
    zoom: lerp(from.zoom, to.zoom),
    dx: lerp(from.dx, to.dx),
    dy: lerp(from.dy, to.dy),
    pivot: {
      x: lerp(from.pivot.x, to.pivot.x),
      y: lerp(from.pivot.y, to.pivot.y),
      z: lerp(from.pivot.z, to.pivot.z),
    },
  };
}

// Undo the two camera rotations at the grabbed node's existing depth.
// Keep manual positions inside the same orbit as the initial network.
export function dragNode(point: Point, view: Camera, size: Size, dx: number, dy: number): Point {
  const scale = (1 - rotate(point, view).z / 4) / view.zoom;
  const x = (dx * scale) / ((size.width - 72) * 0.45),
    y = (dy * scale) / ((size.height - 70) * 0.45);
  const z = -y * Math.sin(view.pitch);
  const next = {
    x: point.x + x * Math.cos(view.yaw) - z * Math.sin(view.yaw),
    y: point.y + y * Math.cos(view.pitch),
    z: point.z + x * Math.sin(view.yaw) + z * Math.cos(view.yaw),
  };
  return Math.hypot(next.x, next.y, next.z) < 1.5 ? next : point;
}
