import type { LineageIndexItem, ModelLineage, LineageMeasure } from '@metricgraph/contracts';
import { sourceImpact, traceMeasure, visualPairs } from '@metricgraph/graph';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRightRegular,
  ArrowSwapRegular,
  BranchRegular,
  DatabaseRegular,
  TableRegular,
  DataBarVerticalRegular,
  CalculatorRegular,
} from '@fluentui/react-icons';
import { useState, type ReactNode } from 'react';
import { api } from '../api.js';
import { Link, useLocation, useSearchParams } from '../router.js';
import { PageHeader, LoadingState, ErrorState, StatusBadge, EmptyState } from '../components.js';
import { Ontology } from './Ontology.js';
import { startReview, type ReviewDraft } from './fabric-definition.js';
import './lineage.css';

function selection(model: LineageIndexItem) {
  return { scopeId: model.scopeId, modelId: model.modelId };
}
function path(model: ModelLineage, measureId: string, ontology = false) {
  return (
    (ontology ? '/ontology?' : '/lineage?') +
    new URLSearchParams({ ...selection(model), measureId }).toString()
  );
}

export default function LineagePage() {
  const ontology = useLocation().pathname === '/ontology';
  const [params, setParams] = useSearchParams();
  const [drafts, setDrafts] = useState<Map<string, ReviewDraft>>(new Map());
  const index = useQuery({
    queryKey: ['lineage'],
    queryFn: () => api<{ items: LineageIndexItem[] }>('/api/v1/lineage'),
    staleTime: 0,
  });
  const all = index.data?.items ?? [];
  const origin = ontology ? null : params.get('source');
  const manyScopes = new Set(all.map((m) => m.scopeId)).size > 1;
  const origins = [
    ...new Map(
      all.flatMap((m) =>
        m.sources.map(
          (s) =>
            [
              JSON.stringify([m.scopeId, s.id]),
              { ...s, scopeId: m.scopeId, scopeName: m.scopeName },
            ] as const,
        ),
      ),
    ).values(),
  ];
  const items = origin
    ? all.filter(
        (m) => m.scopeId === params.get('scopeId') && m.sources.some((s) => s.id === origin),
      )
    : all;
  const filter = origin ? { source: origin } : ({} as Record<string, string>);
  const selected = items.find(
    (m) =>
      (!params.has('scopeId') || m.scopeId === params.get('scopeId')) &&
      (!params.has('modelId') || m.modelId === params.get('modelId')),
  );
  const snapshot = useQuery({
    queryKey: ['lineage', selected?.scopeId, selected?.modelId, selected?.observedAt],
    enabled: !!selected,
    queryFn: () =>
      api<ModelLineage>(
        '/api/v1/lineage/' +
          encodeURIComponent(selected!.modelId) +
          '?scopeId=' +
          encodeURIComponent(selected!.scopeId),
      ),
    staleTime: 0,
  });
  const model = snapshot.data;
  const key = JSON.stringify([model?.scopeId, model?.modelId, model?.checksum]);
  const draft = model ? (drafts.get(key) ?? startReview(model)) : null;
  const impact = model && origin ? sourceImpact(model, origin) : null;
  const measures = impact?.measures ?? model?.measures ?? [];
  const measureId = params.get('measureId') ?? measures[0]?.id ?? '';
  const failed = index.isError ? index : snapshot.isError ? snapshot : null;
  return (
    <div className="page lineage">
      <PageHeader
        title={ontology ? 'Fabric ontology' : 'Data lineage'}
        drawing={ontology ? 'catalog' : 'trace'}
        description={
          ontology
            ? 'Review entities, keys and metrics before you generate an ontology in Fabric.'
            : 'Trace a Power BI measure to its source fields and the report visuals that use it.'
        }
      />
      {failed ? (
        <ErrorState error={failed.error} retry={() => void failed.refetch()} />
      ) : index.isLoading ? (
        <LoadingState />
      ) : !all.length ? (
        <section className="panel ln-block">
          <EmptyState
            title="No lineage snapshots available"
            body="Run a workspace scan and check your access to its metadata."
          />
          <Link className="button-link" to="/connections">
            Open Connections
          </Link>
        </section>
      ) : (
        <>
          <div className="ln-controls">
            {!ontology && origins.length > 0 && (
              <label>
                Source system
                <select
                  value={origin ? JSON.stringify([params.get('scopeId'), origin]) : ''}
                  onChange={(e) => {
                    const match = origins.find(
                      (o) => JSON.stringify([o.scopeId, o.id]) === e.target.value,
                    );
                    setParams(
                      match
                        ? { scopeId: match.scopeId, source: match.id }
                        : selected
                          ? selection(selected)
                          : {},
                    );
                  }}
                >
                  <option value="">All visible sources</option>
                  {origins.map((o) => (
                    <option
                      key={JSON.stringify([o.scopeId, o.id])}
                      value={JSON.stringify([o.scopeId, o.id])}
                    >
                      {o.name}
                      {manyScopes ? ' · ' + o.scopeName : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Semantic model
              <select
                value={selected ? items.indexOf(selected) : ''}
                onChange={(e) =>
                  setParams({ ...selection(items[Number(e.target.value)]!), ...filter })
                }
              >
                {!selected && (
                  <option value="" disabled>
                    Choose an available model
                  </option>
                )}
                {items.map((m, i) => (
                  <option key={JSON.stringify(selection(m))} value={i}>
                    {m.name} · {m.workspaceName}
                    {manyScopes ? ' · ' + m.scopeName : ''}
                  </option>
                ))}
              </select>
            </label>
            {!ontology && model && (
              <label>
                Measure
                <select
                  disabled={!measures.length}
                  value={measureId}
                  onChange={(e) =>
                    setParams({ ...selection(model), ...filter, measureId: e.target.value })
                  }
                >
                  {!measures.some((m) => m.id === measureId) && (
                    <option value={measureId} disabled>
                      {measures.length ? 'Choose a measure' : 'No measures traced'}
                    </option>
                  )}
                  {measures.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} · {m.tableName}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {model && (
              <Link className="button-link" to={path(model, measureId, !ontology)}>
                <ArrowSwapRegular />
                {ontology ? 'Trace lineage' : 'Review ontology'}
              </Link>
            )}
          </div>
          {!selected ? (
            <p role="alert">This model is outside the available scan. Choose another model.</p>
          ) : !model || !draft ? (
            <LoadingState />
          ) : (
            <>
              <div className="ln-stamp">
                <span>
                  {model.synthetic ? 'Synthetic scan' : 'Scan'} ·{' '}
                  {new Date(model.observedAt).toLocaleString()} · {model.scopeName}
                </span>
                {model.gaps.length > 0 && (
                  <details>
                    <summary>{model.gaps.length} coverage gaps</summary>
                    <ul>
                      {model.gaps.map((g) => (
                        <li key={g}>{g}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
              {model.stale && (
                <p className="ln-warning" role="alert">
                  Stale snapshot. Refresh this scope before relying on these links.
                </p>
              )}
              {impact && (
                <details open className="ln-block panel">
                  <summary>
                    Source impact · {items.length} connected models · {impact.measures.length}{' '}
                    measures and {impact.visuals.length} visuals traced in {model.name}
                  </summary>
                  <p>
                    These are possible downstream uses through mapped tables. A model connection
                    without a table mapping adds no measures.
                  </p>
                  {impact.visuals.map(({ report, visual }) => (
                    <div className="ln-record" key={visual.id}>
                      <strong>
                        {report} / {visual.pageName}
                      </strong>
                      <span>
                        {visual.name} · {visual.type}
                      </span>
                      <small>
                        {visual.fields
                          .map(
                            (f) =>
                              model.dimensions.find((d) => d.id === f.fieldId)?.columnName ??
                              model.measures.find((m) => m.id === f.fieldId)?.name,
                          )
                          .join(' · ')}
                      </small>
                    </div>
                  ))}
                </details>
              )}
              {ontology ? (
                <Ontology
                  key={key}
                  model={model}
                  draft={draft}
                  update={(next) => setDrafts((prev) => new Map(prev).set(key, next))}
                  trace={(id) => path(model, id)}
                  selectedMeasure={measureId}
                />
              ) : (
                <Trace key={key + measureId} model={model} measureId={measureId} draft={draft} />
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

type Stage = 'Source' | 'Model fields' | 'Measure' | 'Power BI';
function Trace({
  model,
  measureId,
  draft,
}: {
  model: ModelLineage;
  measureId: string;
  draft: ReviewDraft;
}) {
  const [stage, inspect] = useState<Stage>('Measure');
  const m = model.measures.find((metric) => metric.id === measureId);
  const trace = traceMeasure(model, measureId);
  const sources = model.assets.filter((a) => a.kind === 'Source' && trace.sources.has(a.id));
  const unmapped = [...trace.tables].some(
    (name) => !model.tables.find((t) => t.name === name)?.sourceIds.length,
  );
  const visuals = new Set(trace.uses.map((p) => p.visual.id));
  const tables = [...trace.tables];
  const direct = trace.uses.filter((p) => p.measure.fieldId === measureId);
  const first = direct[0] ?? trace.uses[0];
  const unknown = (m?.unresolved ?? 0) + trace.measures.reduce((n, x) => n + x.unresolved, 0);
  const column = (fieldId: string) => model.dimensions.find((d) => d.id === fieldId);
  const name = (id: string) => model.assets.find((a) => a.id === id)?.name ?? 'Unresolved';
  function step(label: Stage, icon: ReactNode, title: string, detail: string) {
    return (
      <li>
        <button aria-pressed={stage === label} onClick={() => inspect(label)}>
          <span>
            {icon}
            {label}
          </span>
          <strong>{title}</strong>
          <small>{detail}</small>
        </button>
        {label !== 'Power BI' && <ArrowRightRegular aria-hidden />}
      </li>
    );
  }
  return (
    <>
      {m ? (
        <section className="panel ln-trace" aria-label="Source to visual lineage">
          <div className="ln-heading">
            <h2>{m.name}</h2>
            <StatusBadge
              tone={
                unknown || trace.cycle || unmapped || !sources.length || !first ? 'warning' : 'info'
              }
            >
              {trace.cycle
                ? 'Dependency cycle'
                : unknown
                  ? 'Unresolved DAX'
                  : !sources.length
                    ? 'Source mapping missing'
                    : unmapped
                      ? 'Partial source mapping'
                      : !first
                        ? 'No visual observed'
                        : 'Static lineage'}
            </StatusBadge>
          </div>
          <ol className="ln-path">
            {step(
              'Source',
              <DatabaseRegular />,
              sources[0]?.name ?? 'Unmapped',
              sources.length > 1
                ? `${sources.length} source connections`
                : (sources[0]?.connector ?? `${model.inputs.length} model inputs`),
            )}
            {step(
              'Model fields',
              <TableRegular />,
              tables.join(', ') || 'No column resolved',
              `${trace.dimensions.length} columns · ${trace.measures.length} measures`,
            )}
            {step('Measure', <CalculatorRegular />, m.name, m.tableName + ' · ' + model.name)}
            {step(
              'Power BI',
              <DataBarVerticalRegular />,
              first?.report.name ?? 'No matching visual',
              first
                ? `${direct.length ? '' : 'Indirect · '}${first.visual.pageName} · ${first.visual.name}`
                : `${model.reports.length} bound reports`,
            )}
          </ol>
          <div className="ln-inspector" aria-live="polite">
            {stage === 'Measure' && (
              <>
                <div className="ln-info">
                  <h3>Measure definition</h3>
                  <p>{m.description || 'No description in this model.'}</p>
                  <small>
                    {m.hidden ? 'Hidden' : 'Visible'} · {m.formatString ?? 'No format'} ·{' '}
                    {m.displayFolder ?? 'No folder'}
                  </small>
                </div>
                <div className="ln-code">
                  <small>DAX</small>
                  <pre>{m.expression || 'Expression unavailable'}</pre>
                </div>
              </>
            )}
            {stage === 'Source' && (
              <div className="ln-wide">
                <h3>Model inputs</h3>
                <p>
                  Table links are inferred from literal SQL connections or dataflow IDs in Power
                  Query. A model input may serve only some tables.
                </p>
                {model.assets.length === 0 && <p>No connection details were returned.</p>}
                {model.assets.map((a) => {
                  const origin = draft.origins.find((o) => o.id === a.id);
                  return (
                    <div key={a.id} className="ln-record">
                      <strong>{a.name}</strong>
                      <span>
                        {a.connector ?? a.kind}
                        {a.upstream.length
                          ? ' · reads from ' + a.upstream.map(name).join(', ')
                          : ''}{' '}
                        ·{' '}
                        {trace.sources.has(a.id)
                          ? 'Referenced by a measure input table'
                          : model.inputs.includes(a.id)
                            ? 'Model input only'
                            : 'Upstream item'}
                      </span>
                      {origin?.bookOfRecord && (
                        <small>
                          Proposed book of record · {origin.bookOfRecord} ·{' '}
                          {origin.evidence || 'Evidence pending'}
                        </small>
                      )}
                    </div>
                  );
                })}
                <Link className="table-link" to={path(model, measureId, true)}>
                  Review sources in Fabric ontology
                </Link>
              </div>
            )}
            {stage === 'Model fields' && (
              <div className="ln-wide">
                <h3>Calculation inputs</h3>
                <p>
                  Static references include nested measures. Select a measure to trace its inputs.
                </p>
                {[m, ...trace.measures].map((field) => (
                  <div className="ln-record" key={field.id}>
                    <Link className="table-link" to={path(model, field.id)}>
                      {field.tableName}.[{field.name}]
                    </Link>
                    <span>
                      {field.dependencies
                        .map((id) => {
                          const d = column(id);
                          return d
                            ? d.tableName + '.' + d.columnName
                            : '[' + model.measures.find((x) => x.id === id)?.name + ']';
                        })
                        .concat(field.tableDependencies.map((t) => t + ' (table)'))
                        .join(' · ') || 'No reference resolved'}
                      {field.unresolved > 0 ? ' · ' + field.unresolved + ' unresolved' : ''}
                    </span>
                  </div>
                ))}
                {tables.map((t) => (
                  <p key={t}>
                    {t} ←{' '}
                    {model.tables
                      .find((x) => x.name === t)
                      ?.sourceIds.map(name)
                      .join(', ') || 'No table mapping'}
                  </p>
                ))}
              </div>
            )}
            {stage === 'Power BI' && (
              <div className="ln-wide">
                <h3>Visual impact</h3>
                <p>
                  {visuals.size} distinct visuals · {direct.length} direct bindings ·{' '}
                  {trace.uses.length - direct.length} bindings through other measures
                </p>
                {trace.uses.map(({ report, visual, measure, dimensions }, i) => (
                  <div key={i} className="ln-record">
                    <strong>
                      {report.name} / {visual.pageName} / {visual.name}
                    </strong>
                    <span>
                      {visual.type} · {measure.role} ·{' '}
                      {measure.fieldId === measureId
                        ? 'Direct'
                        : 'Via ' + model.measures.find((x) => x.id === measure.fieldId)?.name}
                    </span>
                    <small>
                      {dimensions
                        .map((d) => column(d.fieldId)?.columnName + ' (' + d.role + ')')
                        .join(' · ') || 'No dimension observed'}
                    </small>
                  </div>
                ))}
                <p>
                  {model.reports.filter((r) => r.coverage === 'COMPLETE').length} of{' '}
                  {model.reports.length} reports have complete visual coverage. Page and report
                  filters are excluded from individual visual bindings.
                </p>
              </div>
            )}
          </div>
        </section>
      ) : (
        <p role="status">
          No matching measure in this model. Select a measure or inspect the source and visual
          records below.
        </p>
      )}
      <Bindings model={model} selected={m} />
      <details className="panel ln-block" open={!m}>
        <summary>
          Scan inventory · {model.assets.length} source items · {model.reports.length} reports
        </summary>
        {model.assets.map((a) => (
          <div className="ln-record" key={a.id}>
            <strong>{a.name}</strong>
            <span>
              {a.connector ?? a.kind}
              {a.upstream.length ? ' · reads from ' + a.upstream.map(name).join(', ') : ''}
            </span>
            <small>
              {model.tables
                .filter((t) => t.sourceIds.includes(a.id))
                .map((t) => t.name)
                .join(' · ') || 'No field mapping'}
            </small>
          </div>
        ))}
        {model.reports.map((r) => (
          <div className="ln-record" key={r.id}>
            <strong>{r.name}</strong>
            <span>
              {r.visuals.length} visuals with bindings · {r.coverage.toLowerCase()} coverage
            </span>
          </div>
        ))}
      </details>
    </>
  );
}

function Bindings({
  model,
  selected,
}: {
  model: ModelLineage;
  selected: LineageMeasure | undefined;
}) {
  const [filter, setFilter] = useState('');
  const [limit, show] = useState(20);
  const measures = new Map(model.measures.map((m) => [m.id, m]));
  const columns = new Map(model.dimensions.map((d) => [d.id, d.tableName + '.' + d.columnName]));
  const pairs = visualPairs(model).filter((p) =>
    [
      p.report.name,
      p.visual.pageName,
      p.visual.name,
      measures.get(p.measure.fieldId)?.name,
      ...p.dimensions.map((d) => columns.get(d.fieldId)),
    ]
      .join(' ')
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  return (
    <section className="panel ln-bindings">
      <div className="ln-heading">
        <div>
          <h2>Measures × dimensions</h2>
          <p>All model bindings by visual. Select a measure to trace it across sources.</p>
        </div>
        <input
          aria-label="Filter visual bindings"
          type="search"
          placeholder="Find a field or visual"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            show(20);
          }}
        />
      </div>
      {!pairs.length ? (
        <div className="ln-block">
          {filter ? 'No matching visual bindings.' : 'No direct measure bindings were observed.'}
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Measure</th>
                  <th>Dimensions and roles</th>
                  <th>Report and page</th>
                  <th>Visual</th>
                </tr>
              </thead>
              <tbody>
                {pairs.slice(0, limit).map(({ measure, visual, report, dimensions }, i) => (
                  <tr key={i} className={selected?.id === measure.fieldId ? 'ln-current' : ''}>
                    <td>
                      <Link className="table-link" to={path(model, measure.fieldId)}>
                        <BranchRegular aria-hidden />
                        {measures.get(measure.fieldId)?.name}
                      </Link>
                      <small>{measure.role}</small>
                    </td>
                    <td>
                      {dimensions.length
                        ? dimensions.map((d) => (
                            <div key={d.fieldId + d.role}>
                              {columns.get(d.fieldId)} <small>{d.role}</small>
                            </div>
                          ))
                        : 'None observed'}
                    </td>
                    <td>
                      {report.name}
                      <small>{visual.pageName}</small>
                    </td>
                    <td>
                      {visual.name}
                      <small>{visual.type}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {limit < pairs.length && (
            <button className="table-link ln-more" onClick={() => show(limit + 20)}>
              Show more · {limit} of {pairs.length}
            </button>
          )}
        </>
      )}
    </section>
  );
}
