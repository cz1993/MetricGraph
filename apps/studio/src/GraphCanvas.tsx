import {
  AddRegular,
  ChevronDownRegular,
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
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type CSSProperties,
} from 'react';
import { NodeToggle, type Drill } from './graph/NodeToggle.js';
import { FlowDiagram } from './graph/FlowDiagram.js';
import { attachControls, type Tool, type Controls, type SavedView } from './graph/controls.js';
import { minZoom, maxZoom } from './graph/camera.js';
import { kindLabel, legendFor, symbolFor } from './graph/marks.js';
import { DiagramSymbol } from './DiagramSymbol.js';
import type { Scene } from './graph/scene.js';

interface GraphProps {
  scene: Scene;
  drill?: Drill | undefined;
  selected: number;
  showDetails?: () => void;
  onSelect: (index: number) => void;
  controls: RefObject<Controls | null>;
}

export function GraphCanvas({
  scene,
  selected,
  onSelect,
  controls,
  showDetails,
  drill,
}: GraphProps) {
  const canvas = useRef<HTMLCanvasElement | HTMLDivElement | null>(null);
  const flat = !!scene.flat;
  const mode = flat ? '2d' : '3d';
  const flow = scene.flow;
  const cameras = useRef<Partial<Record<'2d' | '3d', SavedView>>>({});
  const modeName = flat ? '2D' : '3D';
  const stage = useRef<HTMLElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const onSelectRef = useRef(onSelect);
  const initial = useRef(scene);
  const pending = useRef<string[]>([]);
  function toggle(id: string) {
    if (!drill) return;
    if (id !== scene.center && !drill.expanded.has(id)) {
      pending.current = [...(drill.children.get(id) ?? [])].filter(
        (child) => !scene.index.has(child),
      );
    }
    drill.toggle(id);
  }
  const [zoom, setZoom] = useState(100);
  const [hover, setHover] = useState(-1);
  const [tool, setTool] = useState<Tool>('orbit');
  const [expanded, setExpanded] = useState(false);
  const hint = useId();
  useEffect(() => {
    onSelectRef.current = onSelect;
    initial.current = scene;
  }, [onSelect, scene]);
  useEffect(() => {
    if (!canvas.current) return;
    const controller = attachControls(
      canvas.current,
      initial.current,
      {
        select: (i) => onSelectRef.current(i),
        zoomChanged: setZoom,
        hoverChanged: setHover,
      },
      cameras.current[mode],
    );
    controls.current = controller;
    return () => {
      cameras.current[mode] = controller.save();
      controller.dispose();
      controls.current = null;
    };
  }, [controls, mode]);
  useEffect(() => {
    controls.current?.replaceScene(scene);
    controls.current?.update(selected, flat ? 'pan' : tool);
    if (pending.current.length) {
      controls.current?.reveal(pending.current.filter((id) => scene.index.has(id)));
      pending.current = [];
    }
  }, [scene, selected, tool, controls, flat]);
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
  const description = `Interactive ${modeName} MetricGraph network with ${scene.nodes.length} nodes and ${scene.links.length} relationships${scene.center ? ' centered on ' + scene.nodes[scene.index.get(scene.center)!]?.label : ' including workspace groups'}`;
  const cameraBar = (
    <div className="camera-bar" role="group" aria-label="Camera">
      <div className="map-hint">
        {reading && (expanded || hover >= 0) ? (
          <>
            <DiagramSymbol {...symbolFor(reading)} />
            <strong>{reading.label}</strong> · {kindLabel(reading.kind)}
          </>
        ) : (
          <>
            <span>Drag to {!flat && tool === 'orbit' ? 'rotate' : 'pan'}</span>
            <span>Scroll to zoom</span>
          </>
        )}
      </div>
      <button
        type="button"
        title="Zoom out (−)"
        aria-label="Zoom out"
        disabled={zoom <= (flow ? 0.01 : minZoom) * 100}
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
  );
  return (
    <section
      ref={stage}
      className={'graph-stage panel' + (expanded ? ' expanded' : '')}
      aria-label={modeName + ' network'}
      style={
        flow
          ? ({
              '--sheet-height': (flow.height / flow.width) * 100 + 'cqw',
              '--sheet-min-height': flow.height * 0.82 + 'px',
            } as CSSProperties)
          : undefined
      }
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
        {flow && showDetails && !expanded && (
          <button
            type="button"
            className="show-details"
            aria-label="Show details"
            title="Show details below the graph"
            disabled={!current}
            onClick={showDetails}
          >
            <span>Details</span>
            <ChevronDownRegular />
          </button>
        )}
        {!flat && (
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
        )}
        {flow && (
          <>
            <div className="flow-legend">
              {!flow.entitiesOnly && (
                <span>
                  <i className="flow-key" />
                  Lineage
                </span>
              )}
              {scene.nodes.some((n) => n.kind === 'OntologyEntity') && (
                <span>
                  <i className="relation-key" />
                  Ontology
                </span>
              )}
            </div>
            {cameraBar}
          </>
        )}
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
        {flow && drill ? (
          <div
            className="flow-viewport"
            role="group"
            ref={(el) => {
              canvas.current = el;
            }}
            tabIndex={0}
            aria-label={description}
            aria-describedby={hint}
          >
            <FlowDiagram
              scene={scene}
              drill={{ ...drill, toggle }}
              selected={selected}
              hover={hover}
              focus={(i) => controls.current?.focus(i)}
              select={onSelect}
            />
          </div>
        ) : (
          <canvas
            ref={(el) => {
              canvas.current = el;
            }}
            role="img"
            tabIndex={0}
            aria-label={description}
            aria-describedby={hint}
          />
        )}
        {!flow &&
          drill &&
          scene.nodes.map((node, index) => (
            <NodeToggle key={node.id} node={node} index={index} drill={drill} />
          ))}
        <span id={hint} className="map-sr">
          {flat
            ? 'Drag or use arrow keys to pan.'
            : 'Drag or use arrow keys to orbit. Hold Shift to pan.'}{' '}
          Scroll or press plus and minus to zoom. F fits the graph. Home resets the view. Use Find
          node to inspect a node.{' '}
          {drill && 'Use a node’s plus or minus button to show or hide its next connections.'}
        </span>
      </div>
      {!flow && cameraBar}
      {!flow && (
        <div className="graph-legend">
          {scene.center &&
            scene.nodes.some((n) => n.kind !== 'OntologyEntity' && n.id !== scene.center) && (
              <span>
                <i className="flow-key" />
                Lineage
              </span>
            )}
          {scene.center && scene.nodes.some((n) => n.kind === 'OntologyEntity') && (
            <span>
              <i className="relation-key" />
              Ontology
            </span>
          )}
          {legend.map(({ mark, tone, label }) => (
            <span key={label} className={mark === 'dot' ? 'measure-key' : undefined}>
              <DiagramSymbol mark={mark} tone={tone} />
              {label}
            </span>
          ))}
        </div>
      )}
      <dialog className="floating-panel graph-help" ref={help} aria-label="Graph controls">
        <form method="dialog">
          <button aria-label="Close graph controls">
            <DismissRegular />
          </button>
        </form>
        <h2>Explore the network</h2>
        {drill && (
          <p>
            Use + on a node to reveal its next connections. Use − to fold that path. Shared records
            stay visible when another path is open. Use the controls above the graph to open an
            entire direction.
          </p>
        )}
        {flat ? (
          <>
            <p>
              Drag or use the arrow keys to pan. Scroll to zoom at your pointer. Touch the graph
              with two fingers to pan and pinch.
            </p>
            {flow && (
              <p>
                Read from sources on the left to report visuals on the right. Solid arrows follow
                data flow. Dashed lines show business context or a proposed book of record. Select a
                table or field to read its evidence below the graph.
              </p>
            )}
          </>
        ) : (
          <>
            {' '}
            <p>
              Drag anywhere to rotate, even over a node. Hold Shift, drag with the right mouse
              button or choose Pan to move the view. Hold Alt or Option while dragging a node to
              move just that node. Reset restores the layout.
            </p>
            <p>
              Scroll to zoom at your pointer. On touchscreens, drag with one finger to rotate. Use
              two fingers to pan and pinch.
            </p>
          </>
        )}
        <p>
          Select a node to read its connections. Focus selection centers the camera on it. Find node
          also centers your choice.
        </p>
        <p>
          With the map focused, use{' '}
          {flat ? 'the arrow keys to pan' : 'the arrow keys to rotate, Shift and arrows to pan'}, +
          or − to zoom, Enter to focus, F to fit and Home to reset.
        </p>
      </dialog>
    </section>
  );
}
