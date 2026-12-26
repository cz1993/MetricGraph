import { useMemo } from 'react';
import { AddRegular, SubtractRegular, ArrowUpRightRegular } from '@fluentui/react-icons';
import { RevenueEvidence, useRevenueEvidence } from './RevenueEvidence.js';
import { filterLabel } from '../revenue/evidence.js';
import { metricLayout } from './metric-layout.js';
import { networkView, measureNetwork, type NetworkBranches } from '@metricgraph/graph';
import type { GraphNode, GraphViewModel, LineageIndexItem } from '@metricgraph/contracts';
import { Link, useSearchParams } from '../router.js';
import { metricPath, selection, useLineageIndex, useModelReview } from '../lineage/model.js';
import { EmptyState, ErrorState, LoadingState } from '../components.js';

export function networkTarget(record?: GraphNode): Record<string, string> {
  const modelId = record?.properties.semanticModelId;
  const scopeId = record?.properties.scopeId;
  return record?.kind === 'ObservedMeasure' && typeof modelId === 'string'
    ? {
        lens: 'LINEAGE',
        modelId,
        measureId: record.sourceRecordId,
        ...(typeof scopeId === 'string' ? { scopeId } : {}),
      }
    : { lens: 'LINEAGE' };
}
// Node IDs can contain source names. Keep only snapshot-scoped positions in
// the URL, excluding steward proposals which can appear or disappear locally.
function pathNodes(full: GraphViewModel) {
  return full.nodes.filter((n) => n.kind !== 'BookOfRecord');
}

function readBranches(
  full: GraphViewModel,
  params: URLSearchParams,
  layer: NetworkBranches['layer'],
) {
  const [version, ...indices] = params.get('open')?.split('.') ?? [];
  const expanded = new Set<string>();
  if (params.get('root') !== '0') expanded.add(full.focusNodeId);
  if (version && version === full.nodes[0]!.sourceRecordVersion) {
    const nodes = pathNodes(full);
    for (const key of indices) {
      const node = nodes[Number(key)];
      if (node) expanded.add(node.id);
    }
  }
  return networkView(full, {
    layer,
    expanded,
    upstream: params.get('up') === '1',
    downstream: params.get('down') === '1',
  });
}

function allOpen(side: Set<string>, expanded: Set<string>) {
  return side.size > 0 && [...side].every((id) => expanded.has(id));
}

export function useMeasureLens(enabled: boolean) {
  const [params, navigate] = useSearchParams();
  const index = useLineageIndex(enabled);
  const all = enabled && !index.isError ? (index.data?.items ?? []) : [];
  const matches = all.filter(
    (m) =>
      (!params.has('scopeId') || params.get('scopeId') === m.scopeId) &&
      (!params.has('modelId') || params.get('modelId') === m.modelId),
  );
  const ambiguous = params.has('modelId') && matches.length > 1;
  const selected = ambiguous ? undefined : matches[0];
  const { model, draft, snapshot, key } = useModelReview(selected);
  const measureId = params.get('measureId') ?? model?.measures[0]?.id ?? '';
  const measure = model?.measures.find((m) => m.id === measureId);
  const layer: NetworkBranches['layer'] =
    params.get('layer') === 'ontology'
      ? 'ontology'
      : params.get('layer') === 'lineage' || params.get('ontology') === '0'
        ? 'lineage'
        : 'combined';
  const evidence = useRevenueEvidence(model, measureId, params);
  const sampleAmounts = evidence.data?.sampleAmounts;
  const full = useMemo(
    () =>
      model && draft && measure
        ? measureNetwork(sampleAmounts ? { ...model, sampleAmounts } : model, measure.id, draft)
        : undefined,
    [model, draft, measure, sampleAmounts],
  );
  const positions = useMemo(
    () => (full ? metricLayout(full.nodes, full.focusNodeId) : undefined),
    [full],
  );
  const graph = useMemo(
    () => (full ? readBranches(full, params, layer) : undefined),
    [full, params, layer],
  );
  const drill = graph?.drill;
  const upstream = !!drill && allOpen(drill.upstream, drill.expanded);
  const downstream = !!drill && allOpen(drill.downstream, drill.expanded);
  function change(m: LineageIndexItem, metric: string, nextLayer = layer, expanded?: Set<string>) {
    const next: Record<string, string> = {
      lens: 'LINEAGE',
      ...selection(m),
      ...(metric ? { measureId: metric } : {}),
      ...(params.get('view') === '3d' ? { view: '3d' } : {}),
      ...(nextLayer !== 'combined' ? { layer: nextLayer } : {}),
    };
    if (evidence.active && m.modelId === model?.modelId && metric === measureId) {
      for (const key of ['evidence', 'period', 'territory', 'snapshot']) {
        const value = params.get(key);
        if (value) next[key] = value;
      }
    }
    if (full && drill && expanded) {
      const combined = networkView(full, { layer: 'combined', expanded }).drill;
      const open = combined.expanded;
      if (!open.has(full.focusNodeId)) next.root = '0';
      open.delete(full.focusNodeId);
      for (const [side, flag] of [
        ['upstream', 'up'],
        ['downstream', 'down'],
      ] as const) {
        if (!allOpen(combined[side], open)) continue;
        next[flag] = '1';
        for (const id of combined[side]) open.delete(id);
      }
      if (open.size) {
        const indices = pathNodes(full).flatMap((node, i) => (open.has(node.id) ? [i] : []));
        next.open = [full.nodes[0]!.sourceRecordVersion, ...indices].join('.');
      }
    }
    navigate(next, { preserveScroll: !!expanded });
  }
  function toggle(id: string) {
    if (!model || !measure || !drill?.children.has(id)) return;
    const open = new Set(drill.expanded);
    if (!open.delete(id)) open.add(id);
    change(model, measure.id, layer, open);
  }
  function toggleSide(side: 'upstream' | 'downstream') {
    if (!model || !measure || !drill || !full) return;
    const open = new Set(drill.expanded);
    const close = allOpen(drill[side], open);
    open.add(full.focusNodeId);
    for (const id of drill[side]) {
      if (close) open.delete(id);
      else open.add(id);
    }
    change(model, measure.id, layer, open);
  }
  return {
    evidence,
    index,
    all,
    ambiguous,
    selected,
    snapshot,
    key,
    model,
    measure,
    graph,
    positions,
    full,
    change,
    toggle,
    toggleSide,
    upstream,
    downstream,
    layer,
  };
}
export type MeasureLens = ReturnType<typeof useMeasureLens>;

export function MeasureToolbar({ lens }: { lens: MeasureLens }) {
  const {
    all,
    selected,
    index,
    snapshot,
    model,
    measure,
    change,
    upstream,
    downstream,
    layer,
    ambiguous,
  } = lens;
  const failed = index.isError ? index : snapshot.isError ? snapshot : null;
  if (index.isLoading) return <LoadingState label="Loading scanned models" />;
  if (failed) return <ErrorState error={failed.error} retry={() => void failed.refetch()} />;
  if (!all.length)
    return (
      <EmptyState
        title="No lineage snapshots available"
        body="Run a workspace scan or check your access to this scope."
      />
    );
  const manyScopes = new Set(all.map((m) => m.scopeId)).size > 1;
  return (
    <>
      <div className="network-toolbar">
        <label>
          Semantic model
          <select
            value={selected ? all.indexOf(selected) : ''}
            onChange={(e) => change(all[Number(e.target.value)]!, '')}
          >
            {!selected && (
              <option value="" disabled>
                Choose a model
              </option>
            )}
            {all.map((m, i) => (
              <option key={i} value={i}>
                {m.name} · {m.workspaceName}
                {manyScopes ? ' · ' + m.scopeName : ''}
              </option>
            ))}
          </select>
        </label>
        {model && (
          <label>
            Center measure
            <select
              value={measure?.id ?? ''}
              disabled={!model.measures.length}
              onChange={(e) => change(model, e.target.value)}
            >
              {!measure && (
                <option value="" disabled>
                  Choose a measure
                </option>
              )}
              {model.measures.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} · {m.tableName}
                </option>
              ))}
            </select>
          </label>
        )}
        {model && measure && (
          <>
            {layer !== 'ontology' && (
              <div className="network-switches" role="group" aria-label="Visible branches">
                {(['upstream', 'downstream'] as const).map((side) => {
                  const open = side === 'upstream' ? upstream : downstream;
                  return (
                    <button
                      type="button"
                      key={side}
                      title={
                        side === 'upstream'
                          ? 'Show or hide field mappings, sources and proposed books of record'
                          : 'Show or hide Power BI visuals reached through other measures'
                      }
                      disabled={!lens.graph?.drill[side].size}
                      aria-expanded={open}
                      aria-label={(open ? 'Collapse ' : 'Expand ') + side}
                      onClick={() => lens.toggleSide(side)}
                    >
                      {open ? <SubtractRegular /> : <AddRegular />}
                      {side === 'upstream' ? 'Upstream' : 'Downstream'}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="key-tray network-layers" role="group" aria-label="Graph content">
              {(['combined', 'lineage', 'ontology'] as const).map((item) => (
                <button
                  type="button"
                  key={item}
                  aria-pressed={layer === item}
                  onClick={() => change(model, measure.id, item, lens.graph?.drill.expanded)}
                >
                  {item[0]!.toUpperCase() + item.slice(1)}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <RevenueEvidence lens={lens} />
      {!selected ? (
        <p role="alert">
          {ambiguous
            ? 'This model occurs in multiple scopes. Choose a scope and model.'
            : 'This model is outside the available scan. Choose another model.'}
        </p>
      ) : !model ? (
        <LoadingState label="Loading metric evidence" />
      ) : !measure ? (
        <p role="status">
          {model.measures.length
            ? 'This measure is unavailable. Choose another measure.'
            : 'No measures were observed in this model.'}
        </p>
      ) : layer === 'ontology' &&
        lens.graph &&
        !lens.graph.drill.children.has(lens.graph.focusNodeId) ? (
        <p role="status">
          No related entities were found. Check the coverage limits or choose another measure.
        </p>
      ) : null}
      {model?.stale ? (
        <p role="alert" className="network-stale">
          Stale snapshot · Refresh this scope before relying on the displayed paths.
        </p>
      ) : null}
    </>
  );
}

export function NetworkDetails({ record, lens }: { record: GraphNode; lens: MeasureLens }) {
  const { model, measure, change, graph } = lens;
  if (!model || !measure || !graph) return null;
  const isMeasure = record.kind === 'ObservedMeasure';
  const isRoot = record.id === graph.focusNodeId;
  const fields = record.properties;
  const entity =
    record.kind === 'OntologyEntity' || record.kind === 'ModelTable'
      ? record.sourceRecordId
      : undefined;
  const focusMeasure = isMeasure ? record.sourceRecordId : measure.id;
  return (
    <>
      <div className="network-info">
        {isMeasure ? (
          <>
            <p>
              {model.name} · {String(fields.table)}
            </p>
            {isRoot && (
              <p>
                {String(fields.inputColumns)} input columns · {String(fields.visualCount)} Power BI
                visuals
              </p>
            )}
            {typeof fields.sampleAmount === 'number' && (
              <p>
                {lens.evidence.data ? filterLabel(lens.evidence.data.filter) : 'All dates'} ·{' '}
                {(fields.sampleAmount / 100).toLocaleString('en-US', {
                  style: 'currency',
                  currency: 'USD',
                })}{' '}
                · SQL sample
              </p>
            )}
            <pre>{String(fields.expression)}</pre>
            {Number(fields.unresolved) > 0 && (
              <p>{String(fields.unresolved)} unresolved references</p>
            )}
            {typeof fields.description === 'string' && fields.description && (
              <p>{fields.description}</p>
            )}
            {!isRoot && (
              <button className="button-link" onClick={() => change(model, record.sourceRecordId)}>
                Center this measure
              </button>
            )}
          </>
        ) : (
          <>
            {Object.entries(fields)
              .filter(([key, v]) => !['coverage', 'status'].includes(key) && v != null && v !== '')
              .map(([key, v]) => (
                <p key={key}>
                  <strong>{key.replace(/([a-z])([A-Z])/g, '$1 $2')}</strong>
                  {String(v)}
                </p>
              ))}
          </>
        )}
      </div>
      <div className="network-actions">
        {model.synthetic && model.modelId.startsWith('wwi-') && (
          <Link
            className="text-link"
            to={
              record.kind === 'ReportVisual'
                ? '/revenue?tab=reports&model=' +
                  model.modelId +
                  '&visual=' +
                  encodeURIComponent(String(fields.visual))
                : lens.evidence.revenuePath
            }
          >
            {record.kind === 'ReportVisual' ? 'Inspect report binding' : 'Reconcile Net Revenue'}{' '}
            <ArrowUpRightRegular />
          </Link>
        )}
        {graph.drill.children.has(record.id) && (
          <button
            type="button"
            className="button-link"
            aria-expanded={graph.drill.expanded.has(record.id)}
            onClick={() => lens.toggle(record.id)}
          >
            {graph.drill.expanded.has(record.id) ? 'Collapse node' : 'Expand node'}
          </button>
        )}
        <Link className="text-link" to={metricPath(model, focusMeasure, 'lineage')}>
          Trace lineage <ArrowUpRightRegular />
        </Link>
        <Link className="text-link" to={metricPath(model, focusMeasure, 'ontology', entity)}>
          Review ontology <ArrowUpRightRegular />
        </Link>
      </div>
    </>
  );
}
