import { useRef, useState } from 'react';
import {
  ArrowDownloadRegular,
  ArrowUploadRegular,
  OpenRegular,
  ArrowRightRegular,
} from '@fluentui/react-icons';
import type { ModelLineage } from '@metricgraph/contracts';
import { entityMetrics, traceMeasure } from '@metricgraph/graph';
import { DiagramSymbol } from '../DiagramSymbol.js';
import { StatusBadge } from '../components.js';
import { Link } from '../router.js';
import {
  fabricRequest,
  loadReview,
  readFabricDefinition,
  reviewFile,
  type NativeOntology,
  type ReviewDraft,
  type EntityDraft,
} from './fabric-definition.js';

function download(name: string, value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Props {
  model: ModelLineage;
  draft: ReviewDraft;
  update: (value: ReviewDraft) => void;
  trace: (id: string) => string;
  selectedMeasure: string;
  initialEntity: string | null;
}
export function Ontology({ model, draft, update, trace, selectedMeasure, initialEntity }: Props) {
  const [table, select] = useState(() => {
    if (initialEntity && model.tables.some((t) => t.name === initialEntity)) return initialEntity;
    const home = model.measures.find((m) => m.id === selectedMeasure)?.tableName;
    const inputs = traceMeasure(model, selectedMeasure).tables;
    return (home && inputs.has(home) ? home : [...inputs][0]) ?? home ?? draft.entities[0]?.table;
  });
  const [filter, setFilter] = useState('');
  const [message, notify] = useState('');
  const [error, warn] = useState('');
  const [native, compare] = useState<NativeOntology>();
  const file = useRef<HTMLInputElement>(null);
  const entity = draft.entities.find((e) => e.table === table);
  const columns = model.dimensions.filter((c) => c.tableName === table);
  const metrics = table ? entityMetrics(model, table) : [];
  const entities = draft.entities.filter((e) =>
    [e.table, e.name].join(' ').toLowerCase().includes(filter.toLowerCase()),
  );
  function edit(changes: Partial<EntityDraft>) {
    update({
      ...draft,
      entities: draft.entities.map((e) => (e === entity ? { ...e, ...changes } : e)),
    });
  }
  function run(action: () => void, success: string) {
    warn('');
    notify('');
    try {
      action();
      notify(success);
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not prepare this file.');
    }
  }
  async function open(input: File) {
    warn('');
    notify('');
    try {
      if (input.size > 16_000_000) throw new Error('Choose a JSON file smaller than 16 MB.');
      const value: unknown = JSON.parse(await input.text());
      if (
        value &&
        typeof value === 'object' &&
        'format' in value &&
        typeof value.format === 'string' &&
        value.format.startsWith('MetricGraph')
      ) {
        const loaded = loadReview(model, value);
        update(loaded);
        notify('Draft loaded. Review the proposed changes before use.');
      } else {
        compare(readFabricDefinition(value));
        notify('Fabric definition loaded for comparison. Your draft is unchanged.');
      }
    } catch (e) {
      warn(
        e instanceof SyntaxError || e instanceof DOMException
          ? 'Invalid JSON or encoded definition. Check the original file.'
          : e instanceof Error
            ? e.message
            : 'Could not import this file.',
      );
    }
  }
  const included = draft.entities.filter((e) => e.include);
  return (
    <>
      <section className="panel ln-block ln-review">
        <div className="ln-heading">
          <div>
            <h2>Ontology draft</h2>
            <p>
              Edits stay in this tab until reload. Download a copy to resume later. No changes are
              sent to Fabric.
            </p>
          </div>
          <div className="page-actions">
            <input
              hidden
              ref={file}
              type="file"
              accept=".json,application/json"
              aria-label="Ontology JSON file"
              onChange={(e) => {
                const input = e.target.files?.[0];
                e.target.value = '';
                if (input) void open(input);
              }}
            />
            <button className="button-link" onClick={() => file.current?.click()}>
              <ArrowUploadRegular />
              Open JSON
            </button>
            <button
              className="button-link primary"
              onClick={() =>
                run(
                  () => download('metricgraph-ontology-draft.json', reviewFile(model, draft)),
                  'Draft downloaded with its scan evidence.',
                )
              }
            >
              <ArrowDownloadRegular />
              Save draft
            </button>
          </div>
        </div>
        <div className="ln-summary">
          <label>
            Ontology name
            <input
              value={draft.displayName}
              maxLength={99}
              onChange={(e) => update({ ...draft, displayName: e.target.value })}
            />
          </label>
          <span>
            <strong>{included.length}</strong> entities included
          </span>
          <span>
            <strong>{included.filter((e) => e.key).length}</strong> keys proposed
          </span>
          <span>
            <strong>{model.measures.length}</strong> measures
          </span>
          <span>
            <strong>{model.relationships.length}</strong> relationships
          </span>
        </div>
        <p>
          Open a saved draft or a Fabric Get Definition JSON file to compare entities, properties
          and metrics.
        </p>
        {error && (
          <p className="ln-warning" role="alert">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
      </section>
      {native && (
        <NativeComparison
          native={native}
          model={model}
          draft={draft}
          close={() => compare(undefined)}
        />
      )}
      <section className="panel ln-entities">
        <div className="ln-library">
          <h2>Entities</h2>
          <input
            aria-label="Find entity"
            type="search"
            placeholder="Find an entity"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="ln-choices" role="group" aria-label="Entity selection">
            {entities.map((item) => (
              <button
                key={item.table}
                onClick={() => select(item.table)}
                aria-pressed={item === entity}
              >
                <DiagramSymbol mark="cube" tone={item === entity ? 'blue' : 'slate'} />
                <span>
                  {item.name || item.table}
                  <small>
                    {!item.include
                      ? !model.dimensions.some((d) => d.tableName === item.table)
                        ? 'No properties · excluded'
                        : 'Excluded'
                      : item.key
                        ? 'Key proposed'
                        : item.name !== item.table
                          ? item.table
                          : `${model.dimensions.filter((d) => d.tableName === item.table).length} properties`}
                  </small>
                </span>
              </button>
            ))}
            {!entities.length && <p>No entities match.</p>}
          </div>
        </div>
        {entity ? (
          <div className="ln-editor">
            <div className="ln-heading">
              <h2>
                <DiagramSymbol mark="cube" tone="blue" size={28} />
                {entity.table}
              </h2>
              <label className="ln-check">
                <input
                  type="checkbox"
                  checked={entity.include}
                  onChange={(e) => edit({ include: e.target.checked })}
                />{' '}
                Include in schema
              </label>
            </div>
            <div className="ln-tree" aria-label="Entity map">
              <div>
                <DiagramSymbol mark="facet" tone="blue" size={32} />
                <strong>{entity.name || entity.table}</strong>
              </div>
              <ul>
                <li>
                  <strong>{columns.length} properties</strong>
                  <span>
                    {columns
                      .slice(0, 3)
                      .map((c) => c.columnName)
                      .join(' · ') || 'No columns observed'}
                    {columns.length > 3 ? ' …' : ''}
                  </span>
                </li>
                <li>
                  <strong>{metrics.length} related metrics</strong>
                  <span>
                    {metrics
                      .slice(0, 3)
                      .map(({ measure }) => measure.name)
                      .join(' · ') || 'No related measures'}
                    {metrics.length > 3 ? ' …' : ''}
                  </span>
                </li>
                <li>
                  <strong>Related entities</strong>
                  <RelationshipLinks
                    table={entity.table}
                    model={model}
                    draft={draft}
                    select={(name) => {
                      setFilter('');
                      select(name);
                    }}
                  />
                </li>
              </ul>
            </div>
            <div className="ln-fields">
              <label>
                Entity name
                <input
                  value={entity.name}
                  maxLength={128}
                  onChange={(e) => edit({ name: e.target.value })}
                />
              </label>
              <label>
                Proposed key
                <select
                  value={entity.key}
                  disabled={!columns.length}
                  onChange={(e) => edit({ key: e.target.value })}
                >
                  <option value="">{columns.length ? 'Choose a property' : 'No properties'}</option>
                  {columns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.columnName}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Business definition
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={entity.description}
                  onChange={(e) => edit({ description: e.target.value })}
                  placeholder="Describe one instance of this entity."
                />
              </label>
            </div>
            <p>Verify key uniqueness in Fabric. The scan reads metadata only.</p>
            {!!columns.length && (
              <div className="ln-attributes">
                <h3>Properties</h3>
                {columns.map((c) => (
                  <div key={c.id} className="ln-record">
                    <strong>{c.columnName}</strong>
                    <span>
                      {c.dataType}
                      {c.hidden ? ' · hidden' : ''}
                      {entity.key === c.id ? ' · proposed key' : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {!!metrics.length && (
              <div className="ln-attributes">
                <h3>Metrics and visual context</h3>
                {metrics.map(({ measure: m, input, context, uses }) => {
                  const dims = new Set(uses.flatMap((u) => u.dimensions.map((d) => d.fieldId)));
                  return (
                    <details key={m.id} open={m.id === selectedMeasure}>
                      <summary>
                        {m.name} · {new Set(uses.map((u) => u.visual.id)).size} visuals
                      </summary>
                      <p>
                        Home table · {m.tableName}
                        {input && ` · Calculation uses ${entity.table}`}
                        {context && ` · Shares a visual with ${entity.table}`}
                      </p>
                      <p>
                        {model.dimensions
                          .filter((d) => dims.has(d.id))
                          .map((d) => d.tableName + '.' + d.columnName)
                          .join(' · ') || 'No dimension observed on the same visual.'}
                      </p>
                      <label>
                        Metric description
                        <textarea
                          rows={2}
                          maxLength={2000}
                          value={draft.metrics.find((d) => d.id === m.id)?.description ?? ''}
                          onChange={(e) =>
                            update({
                              ...draft,
                              metrics: draft.metrics.map((d) =>
                                d.id === m.id ? { ...d, description: e.target.value } : d,
                              ),
                            })
                          }
                        />
                      </label>
                      <Link className="table-link" to={trace(m.id)}>
                        Trace {m.name} <ArrowRightRegular />
                      </Link>
                    </details>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <p>No tables were observed.</p>
        )}
      </section>
      <section className="panel ln-block">
        <h2>Books of record</h2>
        <p>
          Propose the business authority for each technical source. A connection alone cannot
          establish authority.
        </p>
        {!draft.origins.length && <p>No source connections were resolved.</p>}
        {draft.origins.map((o) => {
          const change = (patch: Partial<typeof o>) =>
            update({
              ...draft,
              origins: draft.origins.map((a) => (a === o ? { ...a, ...patch } : a)),
            });
          return (
            <div key={o.id} className="ln-source">
              <strong>{model.assets.find((a) => a.id === o.id)?.name}</strong>
              <label>
                Proposed book of record
                <input
                  maxLength={512}
                  value={o.bookOfRecord}
                  onChange={(e) => change({ bookOfRecord: e.target.value })}
                />
              </label>
              <label>
                Evidence or steward reference
                <input
                  maxLength={2000}
                  value={o.evidence}
                  onChange={(e) => change({ evidence: e.target.value })}
                />
              </label>
            </div>
          );
        })}
      </section>
      <section className="panel ln-block">
        <div className="ln-heading">
          <h2>Generate in Microsoft Fabric</h2>
          <StatusBadge tone="info">Preview</StatusBadge>
        </div>
        <ol className="ln-instructions">
          <li>
            Open <strong>{model.name}</strong> in <strong>{model.workspaceName}</strong>. You need
            Read and Build access and a workspace with ontology creation enabled.
          </li>
          <li>
            Choose <strong>Generate ontology</strong> on the semantic model. Use the draft to review
            the name, keys, relationships and measure descriptions.
          </li>
          <li>
            Verify data bindings in Fabric. Open the exported definition here to compare it with
            this scan.
          </li>
        </ol>
        <div className="page-actions">
          {!model.synthetic && (
            <a
              className="button-link primary"
              target="_blank"
              rel="noreferrer"
              href={
                'https://app.fabric.microsoft.com/groups/' +
                encodeURIComponent(model.workspaceId) +
                '/list'
              }
            >
              Open workspace <OpenRegular />
            </a>
          )}
          <a
            className="table-link"
            target="_blank"
            rel="noreferrer"
            href="https://learn.microsoft.com/en-us/fabric/iq/ontology/concepts-generate"
          >
            Generation guide <OpenRegular />
          </a>
        </div>
        <details className="ln-export">
          <summary>Prepare a new, unbound Fabric schema</summary>
          <p>
            Download a Create Ontology request with selected entities, properties and proposed keys.
            It omits data bindings, relationships and DAX metrics. Use Generate ontology in Fabric
            to bring those across from the model.
          </p>
          <button
            className="button-link"
            disabled={model.stale}
            onClick={() =>
              run(
                () => download('fabric-create-ontology.json', fabricRequest(model, draft)),
                'Fabric schema downloaded for review.',
              )
            }
          >
            <ArrowDownloadRegular />
            Download schema
          </button>
          {error && <p className="ln-warning">{error}</p>}
        </details>
      </section>
    </>
  );
}

function RelationshipLinks({
  table,
  model,
  draft,
  select,
}: {
  table: string;
  model: ModelLineage;
  draft: ReviewDraft;
  select: (table: string) => void;
}) {
  const links = model.relationships.filter((r) => r.fromTable === table || r.toTable === table);
  if (!links.length) return <span>No model relationship observed</span>;
  return (
    <div>
      {links.map((r, i) => {
        const other = r.fromTable === table ? r.toTable : r.fromTable;
        const target = draft.entities.find((e) => e.table === other);
        return (
          <div key={i}>
            {target && (
              <button className="table-link" onClick={() => select(other)}>
                {target.name || other}
              </button>
            )}
            <small>
              {r.fromTable}.{r.fromColumn} → {r.toTable}.{r.toColumn} ·{' '}
              {r.active ? 'Active' : 'Inactive'}
            </small>
          </div>
        );
      })}
    </div>
  );
}

function NativeComparison({
  native,
  model,
  draft,
  close,
}: {
  native: NativeOntology;
  model: ModelLineage;
  draft: ReviewDraft;
  close: () => void;
}) {
  const included = draft.entities.filter((e) => e.include);
  const matched = new Set<string>();
  const metrics = new Set(native.measures);
  const additional = model.measures.filter((m) => !metrics.has(m.tableName + '.' + m.name));
  return (
    <section className="panel ln-block">
      <div className="ln-heading">
        <h2>{native.name} · Fabric comparison</h2>
        <button className="button-link" onClick={close}>
          Close comparison
        </button>
      </div>
      <small>
        Logical ID {native.logicalId} · Platform {native.version}
      </small>
      <p>
        Names and backing tables suggest matches. Confirm every mapping in Fabric. Imported metadata
        cannot approve a KPI.
      </p>
      {native.entities.map((e, i) => {
        const candidates = included.filter((x) =>
          e.table ? x.table === e.table : x.name === e.name,
        );
        const found = candidates.length === 1 ? candidates[0] : undefined;
        const expected = model.dimensions.filter((c) => c.tableName === found?.table);
        const missing = expected.filter((c) => !e.properties.includes(c.columnName));
        const extra = e.properties.filter((p) => !expected.some((c) => c.columnName === p));
        if (found) matched.add(found.table);
        return (
          <details key={i} className="ln-diff">
            <summary>
              {e.name} ·{' '}
              {found
                ? found.table + ' · ' + (missing.length + extra.length) + ' property differences'
                : 'No unique match'}
            </summary>
            <p>
              Fabric key · {e.key || 'Unspecified'} · Proposed key ·{' '}
              {expected.find((c) => c.id === found?.key)?.columnName || 'Unspecified'}
            </p>
            <p>Properties · {e.properties.join(', ') || 'None'}</p>
            {missing.length > 0 && (
              <p>Only in scan · {missing.map((c) => c.columnName).join(', ')}</p>
            )}
            {extra.length > 0 && <p>Only in definition · {extra.join(', ')}</p>}
          </details>
        );
      })}
      <p>
        Unmatched draft tables ·{' '}
        {included
          .filter((e) => !matched.has(e.table))
          .map((e) => e.table)
          .join(', ') || 'None'}
      </p>
      <details className="ln-diff">
        <summary>
          {native.relationships.length} Fabric relationships · {native.metrics.length} explicit
          metrics · {native.measures.length} table measures
        </summary>
        {native.relationships.map((r, i) => (
          <p key={i}>
            {r.from} → {r.to} · {r.name}
          </p>
        ))}
        <p>Explicit metrics · {native.metrics.join(', ') || 'None listed'}</p>
        <p>Table measures · {native.measures.join(', ') || 'None listed'}</p>
        <p>
          Scanned measures without a matching table measure ·{' '}
          {additional.map((m) => m.name).join(', ') || 'None'}
        </p>
        <p>Fabric TMDL can omit projected metrics. Verify them in the Fabric item.</p>
      </details>
    </section>
  );
}
