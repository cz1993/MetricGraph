import {
  AddRegular,
  SubtractRegular,
  FullScreenMaximizeRegular,
  FullScreenMinimizeRegular,
  HandRightRegular,
  ArrowRotateClockwiseRegular,
  ArrowResetRegular,
  ZoomFitRegular,
  TargetRegular,
  SearchRegular,
  QuestionCircleRegular,
  DismissRegular,
} from '@fluentui/react-icons';
import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { attachControls, type Tool, type Controls } from './graph/controls.js';
import { minZoom, maxZoom } from './graph/camera.js';
import { kindLabel, legendFor, symbolFor } from './graph/marks.js';
import { DiagramSymbol } from './DiagramSymbol.js';
import type { Scene } from './graph/scene.js';

interface GraphProps {
  scene: Scene;
  selected: number;
  onSelect: (index: number) => void;
  controls: RefObject<Controls | null>;
}

export function GraphCanvas({ scene, selected, onSelect, controls }: GraphProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const onSelectRef = useRef(onSelect);
  const initial = useRef(scene);
  const [zoom, setZoom] = useState(100);
  const [hover, setHover] = useState(-1);
  const [tool, setTool] = useState<Tool>('orbit');
  const [expanded, setExpanded] = useState(false);
  const hint = useId();
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);
  useEffect(() => {
    if (!canvas.current) return;
    const controller = attachControls(canvas.current, initial.current, {
      select: (i) => onSelectRef.current(i),
      zoomChanged: setZoom,
      hoverChanged: setHover,
    });
    controls.current = controller;
    return () => {
      controller.dispose();
      controls.current = null;
    };
  }, [controls]);
  useEffect(() => {
    controls.current?.replaceScene(scene);
    controls.current?.update(selected, tool);
  }, [scene, selected, tool, controls]);
  useEffect(() => {
    if (!expanded || !stage.current) return;
    const siblings: HTMLElement[] = [];
    for (
      let el: HTMLElement | null = stage.current;
      el && el !== document.body;
      el = el.parentElement
    ) {
      for (const sibling of el.parentElement?.children ?? []) {
        if (sibling !== el && sibling instanceof HTMLElement && !sibling.inert) {
          sibling.inert = true;
          siblings.push(sibling);
        }
      }
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !help.current?.open) setExpanded(false);
    };
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('keydown', escape);
      for (const sibling of siblings) sibling.inert = false;
    };
  }, [expanded]);
  const current = scene.nodes[selected];
  const reading = scene.nodes[hover] ?? current;
  const legend = useMemo(() => legendFor(scene.nodes, !!scene.center), [scene]);
  const options = useMemo(
    () =>
      scene.nodes
        .toSorted((a, b) => a.label.localeCompare(b.label))
        .map((n) => (
          <option key={n.id} value={n.id}>
            {n.label} · {kindLabel(n.kind)}
          </option>
        )),
    [scene],
  );
  return (
    <section
      ref={stage}
      className={'graph-stage panel' + (expanded ? ' expanded' : '')}
      aria-label="3D network"
    >
      <div className="map-tools">
        <label className="node-finder">
          <SearchRegular aria-hidden />
          <select
            aria-label="Find node"
            value={current?.id ?? ''}
            onChange={(e) => {
              const index = scene.index.get(e.target.value) ?? -1;
              onSelect(index);
              if (index >= 0) controls.current?.focus(index);
            }}
          >
            <option value="">Find node…</option>
            {options}
          </select>
        </label>
        <div role="group" aria-label="Drag mode" className="drag-mode key-tray">
          <button
            type="button"
            aria-label="Orbit"
            title="Orbit"
            aria-pressed={tool === 'orbit'}
            onClick={() => setTool('orbit')}
          >
            <ArrowRotateClockwiseRegular />
            <span>Orbit</span>
          </button>
          <button
            type="button"
            aria-label="Pan"
            title="Pan"
            aria-pressed={tool === 'pan'}
            onClick={() => setTool('pan')}
          >
            <HandRightRegular />
            <span>Pan</span>
          </button>
        </div>
        <button
          type="button"
          aria-label="Graph controls"
          title="Graph controls"
          onClick={() => help.current?.showModal()}
        >
          <QuestionCircleRegular />
        </button>
        <button
          type="button"
          aria-label={expanded ? 'Exit expanded view' : 'Expand view'}
          title={expanded ? 'Exit expanded view' : 'Expand view'}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <FullScreenMinimizeRegular /> : <FullScreenMaximizeRegular />}
        </button>
      </div>
      <div className="map-plane">
        <canvas
          ref={canvas}
          role="img"
          tabIndex={0}
          aria-label={`Interactive 3D MetricGraph network with ${scene.nodes.length} nodes and ${scene.links.length} relationships${scene.center ? ' centered on ' + scene.nodes[scene.index.get(scene.center)!]?.label : ' including workspace groups'}`}
          aria-describedby={hint}
        />
        <span id={hint} className="map-sr">
          Drag or use arrow keys to orbit. Hold Shift to pan. Scroll or press plus and minus to
          zoom. F fits the graph. Home resets the view. Use Find node to inspect a node.
        </span>
      </div>
      <div className="camera-bar" role="group" aria-label="Camera">
        <div className="map-hint">
          {reading && (expanded || hover >= 0) ? (
            <>
              <DiagramSymbol {...symbolFor(reading)} />
              <strong>{reading.label}</strong> · {kindLabel(reading.kind)}
            </>
          ) : (
            <>
              <span>Drag to {tool === 'orbit' ? 'rotate' : 'pan'}</span>
              <span>Scroll to zoom</span>
            </>
          )}
        </div>
        <button
          type="button"
          title="Zoom out (−)"
          aria-label="Zoom out"
          disabled={zoom <= minZoom * 100}
          onClick={() => controls.current?.zoom(0.8)}
        >
          <SubtractRegular />
        </button>
        <span className="zoom-value">{zoom}%</span>
        <button
          type="button"
          title="Zoom in (+)"
          aria-label="Zoom in"
          disabled={zoom >= maxZoom * 100}
          onClick={() => controls.current?.zoom(1.25)}
        >
          <AddRegular />
        </button>
        <span className="map-divider" />
        <button
          type="button"
          title="Focus selection (Enter)"
          aria-label="Focus selection"
          disabled={!current}
          onClick={() => controls.current?.focus(selected)}
        >
          <TargetRegular />
        </button>
        <button
          type="button"
          title="Fit graph (F)"
          aria-label="Fit graph"
          onClick={() => controls.current?.fit()}
        >
          <ZoomFitRegular />
        </button>
        <button
          type="button"
          title="Reset view (Home)"
          aria-label="Reset view"
          onClick={() => controls.current?.reset()}
        >
          <ArrowResetRegular />
        </button>
      </div>
      <div className="graph-legend">
        {scene.center && (
          <>
            <span>
              <i className="flow-key" />
              Lineage
            </span>
            <span>
              <i className="relation-key" />
              Ontology
            </span>
          </>
        )}
        {legend.map(({ mark, tone, label }) => (
          <span key={label} className={mark === 'dot' ? 'measure-key' : undefined}>
            <DiagramSymbol mark={mark} tone={tone} />
            {label}
          </span>
        ))}
      </div>
      <dialog className="floating-panel graph-help" ref={help} aria-label="Graph controls">
        <form method="dialog">
          <button aria-label="Close graph controls">
            <DismissRegular />
          </button>
        </form>
        <h2>Explore the network</h2>
        <p>
          Drag anywhere to rotate, even over a node. Hold Shift, drag with the right mouse button or
          choose Pan to move the view. Hold Alt or Option while dragging a node to move just that
          node. Reset restores the layout.
        </p>
        <p>
          Scroll to zoom at your pointer. On touchscreens, drag with one finger to rotate. Use two
          fingers to pan and pinch.
        </p>
        <p>
          Select a node to read its connections. Focus selection centers the camera on it. Find node
          also centers your choice.
        </p>
        <p>
          With the map focused, use the arrow keys to rotate, Shift and arrows to pan, + or − to
          zoom, Enter to focus, F to fit and Home to reset.
        </p>
      </dialog>
    </section>
  );
}
