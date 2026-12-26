import { useMemo } from 'react';
import { AddRegular, SubtractRegular, ArrowUpRightRegular } from '@fluentui/react-icons';
import { metricLayout } from './metric-layout.js';
import { networkView, measureNetwork, type NetworkBranches } from '@metricgraph/graph';
import type { GraphNode, LineageIndexItem } from '@metricgraph/contracts';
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
  const upstream = params.get('up') !== '0',
    downstream = params.get('down') !== '0';
  const layer: NetworkBranches['layer'] =
    params.get('layer') === 'ontology'
      ? 'ontology'
      : params.get('layer') === 'lineage' || params.get('ontology') === '0'
        ? 'lineage'
        : 'combined';
  const full = useMemo(
    () => (model && draft && measure ? measureNetwork(model, measure.id, draft) : undefined),
    [model, draft, measure],
  );
  const positions = useMemo(
    () => (full ? metricLayout(full.nodes, full.focusNodeId) : undefined),
    [full],
  );
  const graph = useMemo(
    () => (full ? networkView(full, { upstream, downstream, layer }) : undefined),
    [full, upstream, downstream, layer],
  );
  function change(m: LineageIndexItem, metric: string, overrides: Partial<NetworkBranches> = {}) {
    const next = { upstream, downstream, layer, ...overrides };
    navigate({
      lens: 'LINEAGE',
      ...selection(m),
      ...(metric ? { measureId: metric } : {}),
      ...(params.get('view') === '3d' ? { view: '3d' } : {}),
      ...(!next.upstream ? { up: '0' } : {}),
      ...(!next.downstream ? { down: '0' } : {}),
      ...(next.layer !== 'combined' ? { layer: next.layer } : {}),
    });
  }
  return {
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
                      disabled={
                        !lens.full?.nodes.some((n) =>
                          side === 'upstream' ? n.layout.x < -1 : n.layout.x > 1,
                        )
                      }
                      aria-expanded={open}
                      aria-label={(open ? 'Collapse ' : 'Expand ') + side}
                      onClick={() => change(model, measure.id, { [side]: !open })}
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
                  onClick={() => change(model, measure.id, { layer: item })}
                >
                  {item[0]!.toUpperCase() + item.slice(1)}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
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
      ) : layer === 'ontology' && lens.graph?.nodes.length === 1 ? (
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
