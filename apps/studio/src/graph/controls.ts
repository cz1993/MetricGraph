import {
  centerOn,
  dragNode,
  fitView,
  home,
  interpolate,
  zoomAt,
  type Camera,
  type ScreenPoint,
} from './camera.js';
import { flowScale, flowTransform, revealCards } from './flow-camera.js';
import { networkRenderer } from './render.js';
import type { Scene } from './scene.js';

export type Tool = 'orbit' | 'pan';
type Input = {
  select: (index: number) => void;
  zoomChanged: (zoom: number) => void;
  hoverChanged: (index: number) => void;
};
export type Controls = ReturnType<typeof attachControls>;

export interface SavedView {
  camera: Camera;
  focusedCard: string | undefined;
  moved: Map<string, Scene['positions'][number]>;
}
export function attachControls(canvas: HTMLElement, scene: Scene, input: Input, saved?: SavedView) {
  const moved = saved?.moved ?? new Map<string, Scene['positions'][number]>();
  const positions = scene.nodes.map((n, i) => moved.get(n.id) ?? scene.positions[i]!);
  const rendererForScene = () =>
    canvas instanceof HTMLCanvasElement
      ? networkRenderer(canvas, { ...scene, positions })
      : undefined;
  let renderer = rendererForScene();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let view = saved?.camera ?? { ...home };
  let focusedCard = saved?.focusedCard;
  let flight: { from: Camera; to: Camera; start: number } | undefined;
  let selected = -1,
    hover = -1,
    frame = 0,
    reportedZoom = -1;
  let size = { width: 0, height: 0 };
  let tool: Tool = 'orbit';
  const pointers = new Map<number, ScreenPoint>();
  let drag:
    | { start: ScreenPoint; pan: boolean; moving: boolean; target: number; moveNode: boolean }
    | undefined;

  function draw(now: number) {
    frame = 0;
    if (size.width < 100 || size.height < 100) return;
    if (flight) {
      const t = reduced.matches ? 1 : Math.min(1, Math.max(0, (now - flight.start) / 260));
      view = interpolate(flight.from, flight.to, 1 - (1 - t) ** 3);
      if (t === 1) {
        view = flight.to;
        flight = undefined;
      } else invalidate();
    }
    if (scene.flow) {
      const content = canvas.firstElementChild as HTMLElement;
      content.style.transform = flowTransform(scene.flow, size, view);
    } else renderer?.paint(view, size, selected, hover);
    const percent = Math.round(view.zoom * 100);
    if (percent !== reportedZoom) {
      reportedZoom = percent;
      input.zoomChanged(percent);
    }
  }
  function invalidate() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function preview(i: number) {
    if (hover === i) return;
    hover = i;
    canvas.classList.toggle('over-mark', i >= 0);
    input.hoverChanged(i);
    invalidate();
  }
  function interrupt() {
    flight = undefined;
    preview(-1);
  }
  function go(to: Camera) {
    interrupt();
    if (reduced.matches) view = to;
    else flight = { from: view, to, start: performance.now() };
    invalidate();
  }
  // Find node and keyboard focus can move the entire measure off a small screen.
  // Follow the same card across layouts, or return to the measure if it is hidden.
  function restoreCard() {
    if (!focusedCard) return;
    if (!scene.index.has(focusedCard)) {
      focusedCard = scene.center;
      view = { ...view, dx: 0, dy: 0 };
    }
    // The ontology band shifts the measure above the middle of the sheet.
    if (focusedCard) view = { ...view, pivot: positions[scene.index.get(focusedCard)!]! };
  }
  function focus(index: number) {
    const point = positions[index];
    if (!point) return;
    if (scene.flow) focusedCard = scene.nodes[index]!.id;
    go(centerOn(view, point, !scene.flow && scene.nodes.length > 20));
  }
  function fit() {
    focusedCard = undefined;
    go(
      scene.flow
        ? { ...home, zoom: flowScale(scene.flow, size).fit }
        : fitView(positions, view, size),
    );
  }
  function reset() {
    focusedCard = undefined;
    moved.clear();
    positions.splice(0, positions.length, ...scene.positions);
    go({
      ...home,
      yaw: view.yaw - Math.atan2(Math.sin(view.yaw), Math.cos(view.yaw)),
      pitch: view.pitch - Math.atan2(Math.sin(view.pitch), Math.cos(view.pitch)),
    });
  }
  function zoom(factor: number, at: ScreenPoint = { x: size.width / 2, y: size.height / 2 }) {
    interrupt();
    view = zoomAt(view, factor, at, size, scene.flow ? 0.01 : undefined);
    invalidate();
  }
  function move(dx: number, dy: number, pan: boolean) {
    interrupt();
    if (pan || scene.flat) {
      view = { ...view, dx: view.dx + dx / size.width, dy: view.dy + dy / size.height };
    } else {
      const speed = Math.PI / Math.sqrt(Math.max(1, view.zoom));
      view = {
        ...view,
        yaw: view.yaw + (dx / size.width) * speed,
        pitch: view.pitch - (dy / size.height) * speed,
      };
    }
    invalidate();
  }
  function local(e: MouseEvent) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function hit(e: PointerEvent) {
    if (renderer) return renderer.hit(local(e));
    const card = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-node]') : null;
    return card ? Number(card.dataset.node) : -1;
  }
  function down(e: PointerEvent) {
    if (pointers.size >= 2 || e.button > 2) return;
    if (e.target instanceof Element && e.target.closest('[data-drill]')) return;
    e.preventDefault();
    interrupt();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    const start = local(e);
    pointers.set(e.pointerId, start);
    drag = {
      start,
      pan: tool === 'pan' || e.button !== 0 || e.shiftKey,
      moving: pointers.size === 2,
      target: e.button === 0 ? hit(e) : -1,
      moveNode: !scene.flow && e.altKey && pointers.size === 1,
    };
    canvas.classList.add('dragging');
  }
  function motion(e: PointerEvent) {
    const p = local(e),
      prev = pointers.get(e.pointerId);
    if (!prev || !drag) {
      if (!pointers.size && e.pointerType !== 'touch') preview(hit(e));
      return;
    }
    if (!drag.moving && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < 4) return;
    drag.moving = true;
    pointers.set(e.pointerId, p);
    if (pointers.size === 2) {
      const other = [...pointers.values()].find((point) => point !== p)!;
      const length = Math.hypot(prev.x - other.x, prev.y - other.y);
      if (length > 2) {
        zoom(Math.hypot(p.x - other.x, p.y - other.y) / length, {
          x: (prev.x + other.x) / 2,
          y: (prev.y + other.y) / 2,
        });
      }
      move((p.x - prev.x) / 2, (p.y - prev.y) / 2, true);
    } else if (drag.moveNode && drag.target >= 0) {
      positions[drag.target] = dragNode(
        positions[drag.target]!,
        view,
        size,
        p.x - prev.x,
        p.y - prev.y,
      );
      moved.set(scene.nodes[drag.target]!.id, positions[drag.target]!);
      invalidate();
    } else move(p.x - prev.x, p.y - prev.y, drag.pan);
  }
  function release(e: PointerEvent) {
    if (!pointers.delete(e.pointerId) || !drag) return;
    if (pointers.size) {
      drag.moving = true;
      return;
    }
    const { target, moving, start } = drag;
    drag = undefined;
    canvas.classList.remove('dragging');
    if (e.type !== 'pointerup' || moving || target < 0) return;
    const p = local(e);
    if (Math.hypot(p.x - start.x, p.y - start.y) < 4) input.select(target);
  }
  function cancel() {
    interrupt();
    for (const id of pointers.keys())
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    pointers.clear();
    drag = undefined;
    canvas.classList.remove('dragging');
    preview(-1);
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.height : 1;
    const factor = e.ctrlKey ? 0.009 : 0.0016;
    zoom(Math.exp(-Math.max(-0.6, Math.min(0.6, e.deltaY * unit * factor))), local(e));
  }
  function keyboard(e: KeyboardEvent) {
    if (e.metaKey || e.altKey || e.ctrlKey || (e.target !== canvas && e.key === 'Enter')) return;
    switch (e.key) {
      case 'ArrowLeft':
        move(-35, 0, e.shiftKey || tool === 'pan');
        break;
      case 'ArrowRight':
        move(35, 0, e.shiftKey || tool === 'pan');
        break;
      case 'ArrowUp':
        move(0, -35, e.shiftKey || tool === 'pan');
        break;
      case 'ArrowDown':
        move(0, 35, e.shiftKey || tool === 'pan');
        break;
      case '+':
      case '=':
        zoom(1.25);
        break;
      case '-':
        zoom(0.8);
        break;
      case '0':
      case 'Home':
        reset();
        break;
      case 'f':
      case 'F':
        fit();
        break;
      case 'Enter':
        focus(selected);
        break;
      case 'Escape':
        cancel();
        interrupt();
        break;
      default:
        return;
    }
    e.preventDefault();
  }
  function resize() {
    size = { width: canvas.clientWidth, height: canvas.clientHeight };
    if (size.width < 100 || size.height < 100) return;
    if (!(canvas instanceof HTMLCanvasElement)) {
      invalidate();
      return;
    }
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.width * ratio);
    canvas.height = Math.round(size.height * ratio);
    canvas.getContext('2d')!.setTransform(ratio, 0, 0, ratio, 0, 0);
    invalidate();
  }
  function refresh() {
    renderer?.refresh();
    invalidate();
  }
  function leave(e: PointerEvent) {
    if (e.relatedTarget instanceof Element && e.relatedTarget.closest('[data-drill]')) return;
    preview(-1);
  }
  function prevent(e: Event) {
    e.preventDefault();
  }
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  canvas.addEventListener('pointerdown', down, options);
  canvas.addEventListener('pointermove', motion, options);
  canvas.addEventListener('pointerup', release, options);
  canvas.addEventListener('pointercancel', release, options);
  canvas.addEventListener('lostpointercapture', release, options);
  canvas.addEventListener('pointerleave', leave, options);
  canvas.addEventListener('contextmenu', prevent, options);
  canvas.addEventListener('wheel', wheel, { ...options, passive: false });
  canvas.addEventListener('keydown', keyboard, options);
  window.addEventListener('blur', cancel, options);
  document.fonts.addEventListener('loadingdone', refresh, options);
  const bounds = new ResizeObserver(resize);
  bounds.observe(canvas);
  const theme = new MutationObserver(refresh);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  restoreCard();
  resize();
  return {
    focus,
    save: (): SavedView => ({ camera: flight?.to ?? view, focusedCard, moved }),
    fit,
    reset,
    zoom,
    reveal(ids: string[]) {
      if (!scene.flow || !ids.length) return;
      const next = revealCards(scene.flow, size, view, ids);
      if (next !== view) go(next);
    },
    replaceScene(next: Scene) {
      if (next === scene) return;
      cancel();
      scene = next;
      positions.splice(
        0,
        positions.length,
        ...scene.nodes.map((n, i) => moved.get(n.id) ?? scene.positions[i]!),
      );
      restoreCard();
      renderer = rendererForScene();
      invalidate();
    },
    update(index: number, mode: Tool) {
      selected = index;
      tool = mode;
      invalidate();
    },
    dispose() {
      listeners.abort();
      bounds.disconnect();
      theme.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
