import { useQuery } from '@tanstack/react-query';
import { ArrowUpRightRegular, CheckmarkCircleRegular, GridRegular } from '@fluentui/react-icons';
import { useState } from 'react';
import type { RevenueRow, WwiSummary, ModelLineage } from '@metricgraph/contracts';
import { api } from '../api.js';
import { Link, useSearchParams } from '../router.js';
import { ErrorState, LoadingState, StatusBadge } from '../components.js';
import { metricPath, useLineageIndex } from '../lineage/model.js';
import './revenue.css';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = (cents: number) => dollars.format(cents / 100);
const number = (n: number) => n.toLocaleString('en-US');
const unique = (s: string[]) => Array.from(new Set(s));
const monthName = (month: string) =>
  new Date(month + '-01T00:00Z').toLocaleString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const total = (rows: RevenueRow[], n: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10) =>
  rows.reduce((t, r) => t + r[n], 0);
const reportCase =
  '/reviews?triage=CONFLICTING&case=reconciliation-wwi-finance-net-revenue-wwi-sales-net-revenue';

function useProjects() {
  const index = useLineageIndex();
  const models = index.data?.items.filter((m) => m.synthetic && m.modelId.startsWith('wwi-')) ?? [];
  const projects = useQuery({
    queryKey: ['wwi-projects', ...models.map((m) => m.observedAt)],
    enabled: models.length > 0,
    queryFn: () =>
      Promise.all(
        models.map((m) =>
          api<ModelLineage>('/api/v1/lineage/' + m.modelId + '?scopeId=' + m.scopeId),
        ),
      ),
  });
  return { index, projects };
}
export default function RevenuePage() {
  const result = useQuery({
    queryKey: ['wwi'],
    queryFn: () => api<WwiSummary>('/api/v1/demo/wwi'),
  });
  const { index, projects } = useProjects();
  const failed = [result, index, projects].find((q) => q.isError);
  if (failed) return <ErrorState error={failed.error} retry={() => void failed.refetch()} />;
  if (!index.isLoading && !projects.isEnabled)
    return <p role="alert">Wide World Importers is only available in the demo.</p>;
  if (!result.data || !projects.data)
    return <LoadingState label="Loading invoice and model evidence" />;
  if (!projects.data.some((m) => m.modelId === 'wwi-finance'))
    return <p role="alert">The WWI Finance project is unavailable.</p>;
  return <Revenue data={result.data} models={projects.data} />;
}

function Revenue({ data, models }: { data: WwiSummary; models: ModelLineage[] }) {
  const [params, setParams] = useSearchParams();
  const finance = models.find((m) => m.modelId === 'wwi-finance')!;
  const tabs = {
    revenue: 'Revenue',
    controls: 'Reconciliation',
    pipeline: 'Data pipeline',
    reports: 'Power BI visuals',
  };
  const tab = Object.hasOwn(tabs, params.get('tab') ?? '') ? params.get('tab') : 'revenue';
  const model = models.find((m) => m.modelId === params.get('model')) ?? finance;
  const months = unique(data.rows.map((r) => r[0]));
  const years = unique(months.map((m) => m.slice(0, 4)));
  const regions = unique(data.rows.map((r) => r[1])).sort();
  const period = [...months, ...years].find((p) => p === params.get('period')) ?? '';
  const region = regions.find((t) => t === params.get('territory')) ?? '';
  const update = (values: Record<string, string>) =>
    setParams(
      Object.fromEntries(
        Object.entries({ ...Object.fromEntries(params), ...values }).filter(([, v]) => v),
      ),
      { preserveScroll: true },
    );
  const inRegion = data.rows.filter((r) => !region || r[1] === region);
  const rows = inRegion.filter((r) => r[0].startsWith(period));
  const corrected = params.get('align') === '1';
  const net = total(rows, 9),
    sales = total(rows, 8),
    gap = sales - net;
  const showPeriod = period.length === 7 ? monthName(period) : period || 'All dates';
  const chartMonths = months.filter((m) => m.startsWith(period.slice(0, 4)));
  const chart = chartMonths.map((m) => ({
    month: m,
    amount: total(
      inRegion.filter((r) => r[0] === m),
      9,
    ),
  }));
  const high = Math.max(1, ...chart.map((c) => c.amount));
  const [hover, setHover] = useState('');
  const highlight =
    chart.find((c) => c.month === hover) ?? chart.find((c) => c.month === period) ?? chart.at(-1);
  const path = (key: string) => metricPath(finance, 'wwi-finance-' + key, 'graph');
  return (
    <div className="page wwi">
      <div className="wwi-head">
        <div>
          <span className="wwi-overline">Wide World Importers · Public sample</span>
          <h1>Net Revenue</h1>
          <p>
            {monthName(months[0]!)} – {monthName(months.at(-1)!)} · Invoice date · USD excluding tax
          </p>
        </div>
        <Link className="button-link primary" to={path('net-revenue')}>
          <GridRegular /> Explore graph
        </Link>
      </div>
      <nav className="wwi-tabs" aria-label="Revenue views">
        {Object.entries(tabs).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => update({ tab: key, visual: '' })}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === 'pipeline' ? (
        <Pipeline data={data} models={models} />
      ) : tab === 'controls' ? (
        <Checks data={data} />
      ) : tab === 'reports' ? (
        <Reports
          model={model}
          models={models}
          choose={(value) => update({ model: value, visual: '' })}
          visual={params.get('visual')}
        />
      ) : (
        <>
          <div className="wwi-tools">
            <label>
              Period
              <select value={period} onChange={(e) => update({ period: e.target.value })}>
                <option value="">All dates</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                    {months.filter((m) => m.startsWith(y)).length < 12
                      ? ' · through ' +
                        monthName(months.filter((m) => m.startsWith(y)).at(-1)!).slice(0, 3)
                      : ''}
                  </option>
                ))}
                {months.map((m) => (
                  <option key={m} value={m}>
                    {monthName(m)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Customer territory
              <select value={region} onChange={(e) => update({ territory: e.target.value })}>
                <option value="">All territories</option>
                {regions.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <span>
              {number(total(rows, 3))} invoices · {number(total(rows, 2))} lines
            </span>
            {(region || period || corrected) && (
              <button className="button-link" onClick={() => setParams({})}>
                Reset
              </button>
            )}
          </div>
          {!rows.length ? (
            <p role="status">
              No invoices match this selection. Reset to show all dates and territories.
            </p>
          ) : (
            <>
              <section
                className="wwi-kpis panel"
                aria-label="Revenue comparison"
                aria-live="polite"
              >
                <div>
                  <span>Finance · Net Revenue</span>
                  <strong>{money(net)}</strong>
                  <small>After all deductions</small>
                </div>
                <div>
                  <span>Sales · {corrected ? 'Preview' : 'Net Revenue'}</span>
                  <strong>{money(corrected ? sales - total(rows, 7) : sales)}</strong>
                  <small>{corrected ? 'With rebates applied' : 'Before customer rebates'}</small>
                </div>
                <div className={corrected ? 'matched' : 'gap'}>
                  <span>Sales less Finance</span>
                  <strong>{money(corrected ? gap - total(rows, 7) : gap)}</strong>
                  <small>
                    {corrected ? 'Definitions aligned in preview' : 'Rebates omitted by Sales'}
                  </small>
                </div>
              </section>
              <div className="wwi-columns">
                <section className="panel wwi-block">
                  <h2>From invoices to revenue</h2>
                  <p>
                    {showPeriod} · {region || 'All territories'}
                  </p>
                  <div className="wwi-bridge">
                    {(
                      [
                        ['Gross sales', 'gross-sales', 4],
                        ['Returns', 'returns', 5],
                        ['Discounts', 'discounts', 6],
                        ['Rebates', 'rebates', 7],
                        ['Net Revenue', 'net-revenue', 9],
                      ] as const
                    ).map(([label, key, n]) => (
                      <Link key={key} to={path(key)}>
                        <span>
                          {label}
                          <ArrowUpRightRegular />
                        </span>
                        <strong>
                          {n > 4 && n < 9 ? '− ' : ''}
                          {money(total(rows, n))}
                        </strong>
                      </Link>
                    ))}
                  </div>
                  <small>
                    Gross sales use invoiced prices. Returns, discounts and rebates come from a
                    separate synthetic register.
                  </small>
                </section>
                <section className="panel wwi-block">
                  <h2>Monthly Net Revenue</h2>
                  <p>{region || 'All territories'} · Select a bar to inspect that month.</p>
                  <div className="wwi-chart-head">
                    {highlight && (
                      <>
                        <span>{monthName(highlight.month)}</span>
                        <strong>{money(highlight.amount)}</strong>
                      </>
                    )}
                  </div>
                  <div
                    className="wwi-bars"
                    role="group"
                    aria-label="Monthly Finance amounts"
                    onMouseLeave={() => setHover('')}
                  >
                    {chart.map(({ month, amount }) => (
                      <button
                        key={month}
                        type="button"
                        aria-label={monthName(month) + ' ' + money(amount)}
                        aria-pressed={month === period}
                        onMouseEnter={() => setHover(month)}
                        onFocus={() => setHover(month)}
                        onBlur={() => setHover('')}
                        onClick={() => {
                          setHover('');
                          update({ period: period === month ? month.slice(0, 4) : month });
                        }}
                      >
                        <span style={{ height: (amount / high) * 100 + '%' }} />
                      </button>
                    ))}
                  </div>
                  <div className="wwi-axis">
                    {chart
                      .filter((_, i) =>
                        [0, 1, 2, 3, 4].some((n) => Math.round((n * (chart.length - 1)) / 4) === i),
                      )
                      .map((c) => (
                        <small key={c.month}>{monthName(c.month)}</small>
                      ))}
                  </div>
                </section>
              </div>
              <section className="panel wwi-block wwi-preview">
                <div>
                  <h2>{corrected ? 'Rebates close the gap' : 'Why is Sales higher?'}</h2>
                  <p>
                    Sales omits {money(total(rows, 7))} in customer rebates. Preview the Finance
                    rule without changing either model.
                  </p>
                </div>
                <button
                  type="button"
                  className="button-link"
                  aria-pressed={corrected}
                  onClick={() => update({ align: corrected ? '' : '1' })}
                >
                  {corrected ? 'Restore Sales formula' : 'Apply rebates to Sales'}
                </button>
                <Link className="text-link" to={reportCase}>
                  Review conflict <ArrowUpRightRegular />
                </Link>
              </section>
              <div className="wwi-links">
                <Link className="text-link" to="/catalog/kpi-wwi-finance-net-revenue">
                  KPI definition
                </Link>
                <Link
                  className="text-link"
                  to={metricPath(finance, 'wwi-finance-net-revenue', 'lineage')}
                >
                  Data lineage
                </Link>
                <Link
                  className="text-link"
                  to={metricPath(finance, 'wwi-finance-net-revenue', 'ontology', 'Sales')}
                >
                  Fabric ontology
                </Link>
                <Link className="text-link" to="/measures?q=WWI">
                  WWI measures
                </Link>
              </div>
            </>
          )}
        </>
      )}
      <footer>
        Calculated locally in SQL. Report bindings come from the exported Power BI projects. No live
        tenant or DAX engine is connected.
      </footer>
    </div>
  );
}

function Checks({ data }: { data: WwiSummary }) {
  const passed = data.checks.filter((c) => c.actual === c.expected);
  return (
    <section className="panel wwi-block">
      <div className="wwi-head">
        <h2>Full sample · financial and data checks</h2>
        <StatusBadge tone={passed.length === data.checks.length ? 'success' : 'warning'}>
          {passed.length} of {data.checks.length} passed
        </StatusBadge>
      </div>
      <p>
        Match each invoice to its ledger entry, excluding payments. Compare the original ex-tax
        sales total with the Microsoft reference warehouse before synthetic deductions.
      </p>
      <div className="wwi-scroll" role="region" aria-label="Reconciliation results" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>Check</th>
              <th>Expected</th>
              <th>Observed</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {[...data.checks]
              .sort((a, b) => Number(b.unit === 'cents') - Number(a.unit === 'cents'))
              .map((c) => {
                const format = c.unit === 'cents' ? money : number;
                return (
                  <tr key={c.name}>
                    <th scope="row">{c.name}</th>
                    <td>{format(c.expected)}</td>
                    <td>{format(c.actual)}</td>
                    <td>
                      {c.expected === c.actual ? (
                        <span className="wwi-pass">
                          <CheckmarkCircleRegular /> Pass
                        </span>
                      ) : (
                        'Mismatch'
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function Pipeline({ data, models }: { data: WwiSummary; models: ModelLineage[] }) {
  const title = (key: string) =>
    data.source.tables.find((t) => t.table === key)?.source ?? key.replace('_', ' · ');
  return (
    <section className="panel wwi-block">
      <h2>From source records to reports</h2>
      <p>Each stage lists the tables read by the local build. Counts cover the full sample.</p>
      {(['raw', 'silver', 'supplement', 'gold'] as const).map((stage, i) => (
        <details key={stage} open={stage === 'silver' || stage === 'supplement'}>
          <summary>
            {
              [
                '01   Source tables and warehouse reference',
                '02   Validated transactions',
                '03   Synthetic adjustments',
                '04   Dimensional model',
              ][i]
            }{' '}
            · {Object.keys(data.counts).filter((k) => k.startsWith(stage + '_')).length} tables
          </summary>
          {stage === 'supplement' && (
            <p>
              WWI contains {data.credits} credit notes. Positive lines with IDs divisible by 53
              simulate full returns. On the remaining lines, invoice numbers divisible by 5 get a 2%
              discount and customer IDs divisible by 3 get a 1.5% rebate. Amounts round to cents per
              line.
            </p>
          )}
          {Object.entries(data.counts)
            .filter(([k]) => k.startsWith(stage + '_'))
            .map(([key, count]) => (
              <div className="wwi-source" key={key}>
                <strong>{title(key)}</strong>
                <span>{number(count)} rows</span>
                <small>
                  {data.inputs[key]?.map(title).join(' · ') ??
                    data.source.tables.find((t) => t.table === key)?.columns.join(', ')}
                </small>
              </div>
            ))}
        </details>
      ))}
      <details open>
        <summary>05 Semantic models and reports</summary>
        {models.map((m) => (
          <div className="wwi-source" key={m.modelId}>
            <Link className="text-link" to={metricPath(m, m.measures[0]!.id, 'graph')}>
              {m.name} <ArrowUpRightRegular />
            </Link>
            <span>{m.measures.length} measures</span>
            <small>
              {m.tables.length} tables · {m.relationships.length} relationships · {m.reports.length}{' '}
              reports · {m.reports.flatMap((r) => r.visuals).length} visuals
            </small>
          </div>
        ))}
      </details>
      <details>
        <summary>Source files and SHA-256 checksums</summary>
        {data.source.archives.map((a) => (
          <p key={a.name}>
            <a className="text-link" href={a.url}>
              {a.name}
            </a>
            <br />
            <code>{a.sha256}</code>
          </p>
        ))}
        <p>
          Transformation SQL
          <br />
          <code>{data.transformHash}</code>
        </p>
        <a
          className="text-link"
          href="https://github.com/microsoft/sql-server-samples/blob/master/license.txt"
        >
          Microsoft sample licence
        </a>
      </details>
    </section>
  );
}
function Reports({
  models,
  model,
  choose,
  visual,
}: {
  models: ModelLineage[];
  model: ModelLineage;
  choose: (s: string) => void;
  visual: string | null;
}) {
  return (
    <section className="panel wwi-block">
      <div className="wwi-head">
        <h2>Report bindings</h2>
        <label>
          Semantic model
          <select value={model.modelId} onChange={(e) => choose(e.target.value)}>
            {models.map((m) => (
              <option key={m.modelId} value={m.modelId}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p>
        Each row comes from a Power BI visual definition. Select a measure to explore its
        dependencies.
      </p>
      {model.reports.map((r) => (
        <details key={r.id} open={!visual || r.visuals.some((v) => v.name === visual)}>
          <summary>
            {r.name} · {r.visuals.length} visuals
          </summary>
          {r.visuals.map((v) => (
            <div key={v.id} className={'wwi-visual' + (visual === v.name ? ' wwi-selected' : '')}>
              <div>
                <strong>{v.name}</strong>
                <small>
                  {v.pageName} · {v.type}
                </small>
              </div>
              <div>
                {v.fields.map((f) =>
                  f.kind === 'MEASURE' ? (
                    <Link
                      key={f.fieldId}
                      className="text-link"
                      to={metricPath(model, f.fieldId, 'graph')}
                    >
                      {model.measures.find((m) => m.id === f.fieldId)?.name} <ArrowUpRightRegular />
                    </Link>
                  ) : (
                    <span key={f.fieldId}>
                      {model.dimensions
                        .filter((d) => d.id === f.fieldId)
                        .map((d) => d.tableName + '.' + d.columnName)
                        .join('')}{' '}
                      · {f.role}
                    </span>
                  ),
                )}
              </div>
            </div>
          ))}
        </details>
      ))}
    </section>
  );
}
