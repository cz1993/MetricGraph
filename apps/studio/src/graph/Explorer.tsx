import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRightRegular,
  ArrowDownLeftRegular,
  ChevronRightRegular,
  DismissRegular,
  InfoRegular,
} from '@fluentui/react-icons';
import type { GraphViewModel } from '@metricgraph/contracts';
import { shortestExplanationPath, type Direction } from '@metricgraph/graph';
import { queries } from '../api.js';
import { Link, useSearchParams } from '../router.js';
import {
  CoverageBadge,
  ErrorState,
  ExplanationPath,
  LoadingState,
  moveTab,
  revealSelectedTab,
  StatusBadge,
} from '../components.js';
import { GraphCanvas } from '../GraphCanvas.js';
import { DiagramSymbol } from '../DiagramSymbol.js';
import type { Controls } from './controls.js';
import {
  buildScene,
  recordState,
  textProperty,
  type WorkspaceContainerSelection,
} from './scene.js';
import { kindLabel, symbolFor } from './marks.js';
import { estate, sampleView } from './sample.js';
import './explorer.css';

const lenses = [
  ['BUSINESS', 'Business', 'KPI definitions, data products and their implementations'],
  ['DEPENDENCIES', 'Dependencies', 'Measures and the formulas they depend on'],
  ['USAGE_IMPACT', 'Usage impact', 'Reports and related measures that a change may affect'],
  ['RECONCILIATION', 'Reconciliation', 'Similar, conflicting and alternative implementations'],
  ['SANDBOX', 'Sandbox', 'Temporary metrics, their sources and promotion paths'],
] as const;

export default function Explorer() {
  const [params, navigate] = useSearchParams();
  const focus = params.get('focus') || estate;
  const [lens, , description] = lenses.find(([key]) => key === params.get('lens')) ?? lenses[0];
  const depth = Math.min(3, Math.max(1, Math.trunc(Number(params.get('depth')) || 2)));
  const dir = params.get('direction');
  const direction = dir === 'UPSTREAM' || dir === 'DOWNSTREAM' ? dir : 'BOTH';
  const graph = useQuery({
    queryKey: ['graph', focus, lens, depth, direction],
    queryFn: () => queries.graph(focus, lens, depth, direction),
    select: (data) => sampleView(data, focus, lens, depth, direction),
  });
  const model = graph.data;
  const active = model?.nodes.find((n) => n.id === model.focusNodeId);
  function explore(target: string, nextLens: string, levels: number, nextDirection: Direction) {
    navigate({ focus: target, lens: nextLens, depth: String(levels), direction: nextDirection });
  }
  return (
    <div className="page graph-page">
      <header className="map-heading">
        <h1>Graph Explorer</h1>
        {model ? (
          <div className="map-counts">
            <span>
              {model.nodes.length} {model.nodes.length === 1 ? 'record' : 'records'}
            </span>
            <span>
              {model.edges.length} {model.edges.length === 1 ? 'relationship' : 'relationships'}
            </span>
            <CoverageBadge state={model.coverage.state} />
          </div>
        ) : null}
      </header>
      <div className="map-toolbar">
        <div className="lens-tabs key-tray" role="tablist" aria-label="Graph lens">
          {lenses.map(([key, name, hint]) => (
            <button
              key={key}
              role="tab"
              type="button"
              ref={lens === key ? revealSelectedTab : undefined}
              aria-selected={lens === key}
              tabIndex={lens === key ? 0 : -1}
              onKeyDown={moveTab}
              title={hint}
              onClick={() => explore(focus, key, depth, 'BOTH')}
            >
              {name}
            </button>
          ))}
        </div>
        <label>
          Depth
          <select
            value={depth}
            onChange={(e) => explore(focus, lens, Number(e.target.value), direction)}
          >
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'hop' : 'hops'}
              </option>
            ))}
          </select>
        </label>
      </div>
      {focus !== estate || direction !== 'BOTH' ? (
        <div className="map-trail">
          <Link to="/graph">Estate overview</Link>
          <ChevronRightRegular />
          <strong>
            {active?.id === estate && focus !== estate
              ? 'Outside the demo sample. Showing the estate overview.'
              : (active?.label ?? 'Focused view')}
          </strong>
          {direction !== 'BOTH' ? (
            <button onClick={() => explore(focus, lens, depth, 'BOTH')}>
              Show both directions
            </button>
          ) : null}
        </div>
      ) : null}
      {graph.isLoading ? (
        <LoadingState label="Loading relationships" />
      ) : graph.error ? (
        <ErrorState error={graph.error} retry={() => void graph.refetch()} />
      ) : model ? (
        <GraphView
          key={[focus, lens, depth, direction].join('/')}
          model={model}
          description={description}
          explore={explore}
          reanchor={(id) => explore(id, lens, depth, 'BOTH')}
        />
      ) : null}
    </div>
  );
}

function GraphView({
  model,
  description,
  explore,
  reanchor,
}: {
  model: GraphViewModel;
  description: string;
  explore: (focus: string, lens: string, depth: number, direction: Direction) => void;
  reanchor: (id: string) => void;
}) {
  const scene = useMemo(() => buildScene(model), [model]);
  const [selectedId, setSelectedId] = useState(model.focusNodeId);
  const controls = useRef<Controls | null>(null);
  const inspector = useRef<HTMLElement>(null);
  const selected = scene.index.get(selectedId) ?? -1;
  const node = scene.nodes[selected],
    record = node?.record,
    workspace = node?.workspace;
  const neighbors = scene.links.filter((e) => e.from === selected || e.to === selected);
  const path =
    record && record.id !== model.focusNodeId
      ? shortestExplanationPath(model, model.focusNodeId, record.id)
      : model.explanationPaths[0];
  const state = recordState(record);
  function select(index: number) {
    setSelectedId(scene.nodes[index]?.id ?? '');
    const panel = inspector.current;
    if (panel) {
      if (panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
      panel.scrollTop = 0;
    }
  }
  function visit(index: number) {
    select(index);
    controls.current?.focus(index);
  }
  const groups = scene.nodes.length - model.nodes.length;
  return (
    <>
      <div className="map-layout">
        <GraphCanvas scene={scene} selected={selected} onSelect={select} controls={controls} />
        <aside
          ref={inspector}
          tabIndex={-1}
          className="panel map-inspector"
          aria-label="Node inspector"
        >
          {node ? (
            <div key={node.id} className="map-record">
              <div className="map-selected">
                <DiagramSymbol {...symbolFor(node)} />
                <span className="detail-label">
                  Selected · {workspace ? 'Workspace container' : kindLabel(node.kind)}
                </span>
                <button
                  aria-label="Clear selection"
                  title="Clear selection"
                  onClick={() => select(-1)}
                >
                  <DismissRegular />
                </button>
              </div>
              <h2 aria-live="polite">{node.label}</h2>
              {workspace ? (
                <WorkspaceSummary workspace={workspace} />
              ) : record ? (
                <>
                  <div className="map-badges">
                    <StatusBadge
                      tone={
                        /CONFLICT/.test(state)
                          ? 'danger'
                          : /APPROVED|GOVERNED/.test(state)
                            ? 'success'
                            : 'neutral'
                      }
                    >
                      {state.replaceAll('_', ' ')}
                    </StatusBadge>
                    {typeof record.properties.coverage === 'string' ? (
                      <CoverageBadge state={record.properties.coverage} />
                    ) : null}
                  </div>
                  {record.kind === 'KPIConcept' ? (
                    <Link
                      className="text-link"
                      to={'/catalog/' + encodeURIComponent(record.sourceRecordId)}
                    >
                      Open KPI <ArrowUpRightRegular />
                    </Link>
                  ) : record.kind === 'ObservedMeasure' ? (
                    <Link
                      className="text-link"
                      to={'/measures?focus=' + encodeURIComponent(record.sourceRecordId)}
                    >
                      Open measure <ArrowUpRightRegular />
                    </Link>
                  ) : null}
                  {record.id !== estate ? (
                    <div className="map-expand">
                      {record.id !== model.focusNodeId ? (
                        <button
                          type="button"
                          className="map-anchor"
                          onClick={() => reanchor(record.id)}
                        >
                          Explore from here
                        </button>
                      ) : null}
                      <button
                        type="button"
                        aria-label="Expand upstream"
                        title="Follow the selected node to its inputs"
                        onClick={() => explore(record.id, 'DEPENDENCIES', 3, 'DOWNSTREAM')}
                      >
                        <ArrowUpRightRegular />
                        Upstream
                      </button>
                      <button
                        type="button"
                        aria-label="Expand downstream"
                        title="Show impact on consumers"
                        onClick={() => explore(record.id, 'USAGE_IMPACT', 3, 'UPSTREAM')}
                      >
                        <ArrowDownLeftRegular />
                        Downstream
                      </button>
                    </div>
                  ) : null}
                </>
              ) : null}
              {record && record.id === estate ? (
                <p className="map-description">{description}. Select a connection to explore it.</p>
              ) : null}
              <h3>
                {workspace ? 'Reports' : 'Connections'} <span>{neighbors.length}</span>
              </h3>
              {neighbors.length ? (
                neighbors.map(({ from, to, type }, k) => {
                  const index = from === selected ? to : from;
                  const other = scene.nodes[index]!;
                  return (
                    <button className="map-neighbor" key={k} onClick={() => visit(index)}>
                      <DiagramSymbol {...symbolFor(other)} />
                      <span>
                        <strong>{other.label}</strong>
                        <small>
                          {from === selected ? '→' : '←'} {type.replaceAll('_', ' ').toLowerCase()}
                        </small>
                      </span>
                      <ChevronRightRegular />
                    </button>
                  );
                })
              ) : (
                <p className="map-description">
                  No connections in this view. Try another lens or increase the depth.
                </p>
              )}
              {record ? (
                <details open={record.id === estate}>
                  <summary>Record details</summary>
                  <dl className="inspector-facts">
                    {Object.entries(record.properties).map(([key, value]) => (
                      <div key={key}>
                        <dt>{key.replaceAll('_', ' ').replace(/([a-z])([A-Z])/g, '$1 $2')}</dt>
                        <dd>
                          {textProperty(value, value == null ? 'Unknown' : 'Recorded evidence')}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              ) : null}
              {record && path ? (
                <details>
                  <summary>Explanation</summary>
                  <ExplanationPath items={path.narrative.split(' → ')} />
                </details>
              ) : null}
              {record?.id === model.focusNodeId && model.reportConnections?.length ? (
                <details>
                  <summary>Report paths</summary>
                  {model.reportConnections.map((r) => (
                    <p key={r.reportId}>
                      {r.kind.replaceAll('_', ' ')} · {r.reportId}
                    </p>
                  ))}
                </details>
              ) : null}
            </div>
          ) : (
            <div className="map-record">
              <h2>Explore connections</h2>
              <span className="detail-label">Network</span>
              <p className="map-description">
                Select a node on the map or choose one from Find node. Drag to orbit without
                changing the selection.
              </p>
              <button
                className="button-link"
                onClick={() => visit(scene.index.get(model.focusNodeId) ?? 0)}
              >
                Return to focus
              </button>
            </div>
          )}
        </aside>
      </div>
      <div className="map-coverage">
        <span>
          Snapshot {model.coverage.freshness.slice(0, 10)}
          {groups ? ', ' + groups + ' workspace group' + (groups === 1 ? '' : 's') : ''}
        </span>
        {model.coverage.limitations.length ? (
          <details>
            <summary>
              <InfoRegular /> Coverage limits ({model.coverage.limitations.length})
            </summary>
            {model.coverage.limitations.map((item, i) => (
              <p key={i}>{item}</p>
            ))}
          </details>
        ) : null}
      </div>
    </>
  );
}

function WorkspaceSummary({ workspace: w }: { workspace: WorkspaceContainerSelection }) {
  const entries = [
    ['Workspace ID', w.workspaceId],
    ['Reports', w.reportCount],
    ['Certified', w.certifiedReports],
    ['Promoted', w.promotedReports],
    ['Unendorsed', w.unendorsedReports],
    ['Unknown endorsement', w.unknownEndorsements],
    ['Unconfirmed lineage', w.orphanedReports],
    ['Metadata coverage', w.completeCoverageReports + '/' + w.reportCount + ' complete'],
    ['Data products', w.purposes.join(', ') || 'Unknown'],
    ['Semantic models', w.semanticModels.join(', ') || 'Unknown'],
  ] as const;
  return (
    <>
      <StatusBadge tone={w.orphanedReports > 0 ? 'warning' : 'info'}>
        {w.governanceStatus}
      </StatusBadge>
      <h3>Governance audit signals</h3>
      <ExplanationPath items={w.auditSignals} />
      <details>
        <summary>Workspace details</summary>
        <dl className="inspector-facts">
          {entries.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </>
  );
}
