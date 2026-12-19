import {
  BookOpenRegular,
  TableRegular,
  DocumentRegular,
  AppsListDetailRegular,
  ArrowExportRegular,
  ArrowRightRegular,
  ArrowSyncRegular,
  BeakerRegular,
  CheckmarkCircleRegular,
  ChevronRightRegular,
  ClockRegular,
  DatabaseSearchRegular,
  GridRegular,
  InfoRegular,
  ListRegular,
  LockClosedRegular,
  PlayRegular,
  SearchRegular,
  ShieldCheckmarkRegular,
  SparkleRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import { Button, ProgressBar, Textarea } from '@fluentui/react-components';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useState, useRef, useEffect } from 'react';
import { Link, useParams, useSearchParams } from './router.js';
import type {
  DaxPreviewRequest,
  KPIConcept,
  KpiDecision,
  KpiContextInput,
  ReportDesignIntegrationEvidence,
  ReportDesignRequest,
  ScanJob,
} from '@metricgraph/contracts';
import { queries, type MeasureView, type ResolutionView, type ReviewCaseView } from './api.js';
import {
  CoverageBadge,
  EmptyState,
  ErrorState,
  ExplanationPath,
  LoadingState,
  MetricCard,
  moveTab,
  PageHeader,
  SectionTitle,
  StatusBadge,
} from './components.js';
import type { WorkspaceContainerSelection } from './GraphCanvas.js';

const GraphCanvas = lazy(async () => {
  const module = await import('./GraphCanvas.js');
  return { default: module.GraphCanvas };
});

function QueryBoundary<T>({
  query,
  children,
}: {
  query: { data: T; error: Error | null; isLoading: boolean; refetch: () => Promise<unknown> };
  children: (data: NonNullable<T>) => React.ReactNode;
}) {
  if (query.isLoading) return <LoadingState />;
  if (query.error) return <ErrorState error={query.error} retry={() => void query.refetch()} />;
  if (!query.data)
    return (
      <EmptyState
        title="No current evidence"
        body="Run a discovery scan or adjust the active scope."
      />
    );
  return children(query.data);
}

function propertyText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  return 'Recorded evidence';
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-CA', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(value) ? 'UTC' : undefined,
  }).format(new Date(value));
}

function OverviewGovernanceSection() {
  const governance = useQuery({ queryKey: ['governance'], queryFn: queries.governance });
  return (
    <section
      id="governance-health"
      className="overview-governance"
      aria-labelledby="governance-heading"
    >
      <div className="overview-section-heading">
        <div>
          <span className="eyebrow">Workspace</span>
          <h2 id="governance-heading">Governance health</h2>
          <p>Control coverage, maturity, and the highest-value actions for this KPI scope.</p>
        </div>
        <Link className="text-link" to="/governance">
          Open detailed controls <ArrowRightRegular />
        </Link>
      </div>
      <QueryBoundary query={governance}>
        {(data) => (
          <div className="overview-governance-grid">
            <article className="panel overview-governance-score">
              <div className="estate-score compact">
                <svg viewBox="0 0 140 140" aria-hidden>
                  <circle cx="70" cy="70" r="57" />
                  <circle
                    className="progress"
                    cx="70"
                    cy="70"
                    r="57"
                    pathLength="100"
                    strokeDasharray={`${data.overallScore} 100`}
                  />
                </svg>
                <div>
                  <strong>{data.overallScore}</strong>
                  <span>Estate health</span>
                </div>
              </div>
              <div>
                <span className="card-kicker">Current maturity</span>
                <h3>
                  Fabric governance maturity {data.maturity.level} · {data.maturity.label}
                </h3>
                <p>{data.maturity.narrative}</p>
              </div>
            </article>
            <article className="panel overview-governance-actions">
              <SectionTitle
                title="Priority control actions"
                action={<StatusBadge tone="warning">Top 3</StatusBadge>}
              />
              {data.priorityActions.slice(0, 3).map((action) => (
                <Link key={action.key} className="governance-action-row" to={action.route}>
                  <span>
                    <strong>{action.title}</strong>
                    <small>{action.impact}</small>
                  </span>
                  <span>
                    {action.score}% <ArrowRightRegular />
                  </span>
                </Link>
              ))}
            </article>
            <article className="panel overview-control-scores">
              <SectionTitle title="Control coverage" />
              {data.scores.slice(0, 5).map((score) => (
                <div key={score.key}>
                  <span>{score.label}</span>
                  <ProgressBar
                    value={score.score / 100}
                    color={score.score < 60 ? 'warning' : 'brand'}
                    aria-label={`${score.label}: ${score.score}%`}
                  />
                  <strong>{score.score}%</strong>
                </div>
              ))}
            </article>
          </div>
        )}
      </QueryBoundary>
    </section>
  );
}

function Pagination({
  page,
  totalPages,
  total,
  onPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPage: (page: number) => void;
}) {
  return (
    <nav className="pagination" aria-label="Pagination">
      <span>{total.toLocaleString()} total</span>
      <Button disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <strong>
        Page {page} of {totalPages}
      </strong>
      <Button disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

function CoverageDial({ fraction }: { fraction: number }) {
  const percentage = Math.round(fraction * 100);
  return (
    <figure className="coverage-dial">
      <svg viewBox="0 0 240 130" aria-hidden>
        {Array.from({ length: 81 }, (_, i) => (
          <path
            key={i}
            d={'M 120 6 V ' + (i % 8 === 0 ? 37 : 29)}
            transform={'rotate(' + ((i * 180) / 80 - 90) + ' 120 120)'}
            stroke={i < Math.round(81 * fraction) ? '#c1facf' : '#497165'}
            strokeWidth="2.3"
          />
        ))}
        <path
          d="M 42 120 A 78 78 0 0 1 198 120"
          pathLength="100"
          fill="none"
          stroke="#ff986b"
          strokeWidth="2"
          strokeDasharray={fraction * 100 + ' 100'}
        />
        <circle
          cx="42"
          cy="120"
          r="4"
          transform={'rotate(' + fraction * 180 + ' 120 120)'}
          fill="#ff986b"
        />
      </svg>
      <figcaption>
        <strong>
          {percentage}
          <span>%</span>
        </strong>
        Visual usage
      </figcaption>
    </figure>
  );
}

export function OverviewPage() {
  const overview = useQuery({ queryKey: ['overview'], queryFn: queries.overview });
  return (
    <div className="page overview">
      <div className="page-header">
        <div>
          <h1>Overview</h1>
          <p>Track KPI definitions, review decisions and evidence across workspaces.</p>
        </div>
        <Link className="button-link primary" to="/reviews">
          Open work queue <ArrowRightRegular />
        </Link>
      </div>
      <QueryBoundary query={overview}>
        {({ estate, coverage, attention, recentActivity }) => (
          <>
            <section className="estate-strip panel" aria-label="Estate summary">
              {(
                [
                  [
                    BookOpenRegular,
                    'Governed KPIs',
                    estate.kpis,
                    'Business definitions',
                    '/catalog',
                  ],
                  [
                    TableRegular,
                    'Observed measures',
                    estate.measures,
                    estate.semanticModels.toLocaleString() +
                      ' semantic models · ' +
                      (estate.dimensions ?? 0).toLocaleString() +
                      ' dimensions',
                    '/measures',
                  ],
                  [
                    DocumentRegular,
                    'Reports in scope',
                    estate.reports,
                    (estate.orphanedReports ?? 0).toLocaleString() + ' unlinked reports',
                    '/graph',
                  ],
                  [
                    AppsListDetailRegular,
                    'Pending reviews',
                    attention.pendingReviews,
                    (attention.placeholders ?? 0).toLocaleString() + ' placeholders',
                    '/reviews',
                  ],
                ] as const
              ).map(([Icon, label, value, detail, to]) => (
                <Link key={label} to={to}>
                  <span>
                    <Icon aria-hidden />
                    {label}
                  </span>
                  <strong>{value.toLocaleString()}</strong>
                  <small>{detail}</small>
                </Link>
              ))}
            </section>
            <div className="overview-layout">
              <section className="panel attention-panel">
                <SectionTitle title="Needs attention" />
                <div className="attention-list">
                  {(
                    [
                      [
                        WarningRegular,
                        'Conflicting implementations',
                        'Compare formulas for the same KPI',
                        attention.conflicts,
                        '/reviews?triage=CONFLICTING',
                        'critical',
                      ],
                      [
                        DatabaseSearchRegular,
                        'Evidence gaps',
                        'Check missing report definitions',
                        attention.coverageGaps,
                        '/connections',
                        'info',
                      ],
                      [
                        ClockRegular,
                        'Expiring sandbox metrics',
                        'Decide what to keep before the review date',
                        attention.expiringSandbox,
                        '/sandbox',
                        'warning',
                      ],
                    ] as const
                  ).map(([Icon, label, detail, count, to, tone]) => (
                    <Link to={to} key={label} className={'attention-row ' + tone}>
                      <span className="attention-icon">
                        <Icon aria-hidden />
                      </span>
                      <span>
                        <strong>{label}</strong>
                        <small>{detail}</small>
                      </span>
                      <b>{count.toLocaleString()}</b>
                      <ChevronRightRegular aria-hidden />
                    </Link>
                  ))}
                </div>
              </section>
              <section className="coverage-panel">
                <SectionTitle
                  title="Evidence coverage"
                  action={
                    <span className="evidence-state">
                      {[
                        coverage.visualUsage,
                        coverage.inventory,
                        coverage.semanticMetadata,
                        coverage.dependency,
                      ].every((n) => n === 1)
                        ? 'Complete'
                        : 'Incomplete'}
                    </span>
                  }
                />
                <CoverageDial fraction={coverage.visualUsage} />
                <div className="coverage-bars">
                  {(
                    [
                      ['Inventory', coverage.inventory],
                      ['Model metadata', coverage.semanticMetadata],
                      ['Dependencies', coverage.dependency],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label}>
                      <span>{label}</span>
                      <i>
                        <em style={{ width: value * 100 + '%' }} />
                      </i>
                      <b>{Math.round(value * 100)}%</b>
                    </div>
                  ))}
                </div>
              </section>
            </div>
            {coverage.limitationSummary?.length ? (
              <section className="panel risk-summary" aria-label="Coverage risk summary">
                <SectionTitle
                  title="Coverage limitations"
                  action={
                    <Link className="text-link" to="/connections">
                      Check connections <ArrowRightRegular />
                    </Link>
                  }
                />
                <p>Missing visual evidence can hide usage. It does not rule out a KPI.</p>
                {coverage.limitationSummary.map((risk) => (
                  <details key={risk.reason}>
                    <summary>
                      <span>{risk.reason}</span>
                      <b>{risk.count.toLocaleString()} affected reports</b>
                    </summary>
                    <p>{risk.recommendedAction}</p>
                    {risk.affectedSubjects.length ? (
                      <small>Examples include {risk.affectedSubjects.join(', ')}.</small>
                    ) : null}
                  </details>
                ))}
              </section>
            ) : null}
            <OverviewGovernanceSection />
            <section className="panel activity-panel">
              <SectionTitle title="Recent governed activity" />
              <div className="activity-grid">
                {recentActivity.slice(0, 4).map((event) => (
                  <article key={event.id}>
                    <span className="activity-mark">
                      <CheckmarkCircleRegular />
                    </span>
                    <div>
                      <strong>{event.action.replaceAll('_', ' ').toLowerCase()}</strong>
                      <small>
                        {event.subjectType.replaceAll('_', ' ')} · {formatDate(event.occurredAt)}
                      </small>
                    </div>
                  </article>
                ))}
              </div>
              {!recentActivity.length ? <p>No recent governance decisions in this view.</p> : null}
            </section>
          </>
        )}
      </QueryBoundary>
    </div>
  );
}

function KpiCard({ concept }: { concept: KPIConcept }) {
  return (
    <Link to={`/catalog/${concept.id}`} className="kpi-card">
      <div className="kpi-card-top">
        <span className={`domain-icon ${concept.domain.toLowerCase()}`}>
          {concept.domain.slice(0, 1)}
        </span>
        <div>
          <StatusBadge tone={concept.lifecycle === 'APPROVED' ? 'success' : 'neutral'}>
            {concept.lifecycle}
          </StatusBadge>
          <StatusBadge>{concept.criticality}</StatusBadge>
        </div>
      </div>
      <h3>{concept.name}</h3>
      <p>{concept.businessQuestion}</p>
      <div className="kpi-meta">
        <span>
          <ShieldCheckmarkRegular /> {concept.domain}
        </span>
        <span>Owner · {concept.ownerId.replace('owner-', '').replaceAll('-', ' ')}</span>
      </div>
      <div className="kpi-card-footer">
        <span>{concept.aliases.length} aliases</span>
        <span>
          Open record <ChevronRightRegular />
        </span>
      </div>
    </Link>
  );
}

export function CatalogPage() {
  const kpis = useQuery({ queryKey: ['kpis'], queryFn: queries.kpis });
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const filtered = kpis.data?.items.filter((item) =>
    `${item.name} ${item.aliases.join(' ')} ${item.domain} ${item.ownerId} ${item.ownerId.replaceAll('-', ' ')}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <div className="page">
      <PageHeader
        eyebrow="Workspace"
        title="KPI Catalog"
        description="Find a business definition and check its owner, approval status and implementations."
      />
      <div className="catalog-toolbar">
        <label className="inline-search">
          <SearchRegular />
          <input
            value={query}
            onChange={(event) => setParams(event.target.value ? { q: event.target.value } : {})}
            aria-label="Filter KPI catalog"
            placeholder="Search by KPI, alias, owner, or domain"
          />
        </label>
        {filtered && (
          <span className="filter-tally" role="status">
            {filtered.length.toLocaleString()} results
          </span>
        )}
        {query && (
          <button type="button" className="button-link" onClick={() => setParams({})}>
            Clear filter
          </button>
        )}
      </div>
      <QueryBoundary query={kpis}>
        {() =>
          filtered?.length ? (
            <section className="kpi-grid">
              {filtered.map((concept) => (
                <KpiCard key={concept.id} concept={concept} />
              ))}
            </section>
          ) : (
            <EmptyState
              title="No KPI matches"
              body="Try a broader name, alias, owner, or domain."
            />
          )
        }
      </QueryBoundary>
    </div>
  );
}

function MeasureClassification({ item }: { item: MeasureView }) {
  if (!item.classification) return <StatusBadge tone="warning">Unclassified</StatusBadge>;
  return (
    <div className="classification-cell">
      <StatusBadge
        tone={
          item.classification.classification === 'CANONICAL_KPI_CANDIDATE'
            ? 'success'
            : item.classification.secondaryTags.includes('PLACEHOLDER_EXPRESSION')
              ? 'warning'
              : 'neutral'
        }
      >
        {item.classification.classification.replaceAll('_', ' ')}
      </StatusBadge>
      <small>{Math.round(item.classification.confidence * 100)}% confidence</small>
    </div>
  );
}

function usageLabel(count: number | undefined, unit: 'visual' | 'report') {
  if (typeof count !== 'number')
    return unit === 'visual' ? 'Visual count unknown' : 'Report count unknown';
  return count.toLocaleString() + ' ' + unit + (count === 1 ? '' : 's');
}

export function MeasuresPage() {
  const [params] = useSearchParams();
  const initialQuery = params.get('q') ?? '';
  const initialClassification = params.get('classification') ?? '';
  const [page, setPage] = useState(1);
  const [draftQuery, setDraftQuery] = useState(initialQuery);
  const [query, setQuery] = useState(initialQuery);
  const [classification, setClassification] = useState(initialClassification);
  const [view, setView] = useState<'inventory' | 'matrix'>('inventory');
  const measures = useQuery({
    queryKey: ['measures', page, query, classification],
    queryFn: () => queries.measures({ page, pageSize: 25, q: query, classification }),
  });
  const matrix = useQuery({
    queryKey: ['measure-matrix'],
    queryFn: queries.matrix,
    enabled: view === 'matrix',
  });
  return (
    <div className="page">
      <PageHeader
        eyebrow="Explore"
        title="Measures"
        description="Inspect formulas, classifications and report usage. Candidates need approval before they become governed KPIs."
      />
      <div className="catalog-toolbar measures-toolbar panel">
        <form
          className="inline-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setQuery(draftQuery.trim());
          }}
        >
          <SearchRegular />
          <input
            value={draftQuery}
            onChange={(event) => setDraftQuery(event.target.value)}
            placeholder="Search measure, table, or semantic model"
          />
        </form>
        <label className="measure-filter">
          <span>Classification</span>
          <select
            value={classification}
            onChange={(event) => {
              setPage(1);
              setClassification(event.target.value);
            }}
          >
            <option value="">All classes</option>
            <option value="CANONICAL_KPI_CANDIDATE">Canonical KPI candidates</option>
            <option value="PRESENTED_METRIC_CANDIDATE">Presented metric candidates</option>
            <option value="KPI_PROJECTION">KPI projections</option>
            <option value="HELPER_OR_COMPONENT_MEASURE">Helpers/components</option>
            <option value="UNRESOLVED_MEASURE">Unresolved</option>
          </select>
        </label>
        <div className="view-switch" role="group" aria-label="Measures view">
          <button
            className={view === 'inventory' ? 'active' : ''}
            aria-pressed={view === 'inventory'}
            onClick={() => setView('inventory')}
          >
            <ListRegular /> Inventory
          </button>
          <button
            className={view === 'matrix' ? 'active' : ''}
            aria-pressed={view === 'matrix'}
            onClick={() => setView('matrix')}
          >
            <GridRegular /> Usage matrix
          </button>
        </div>
      </div>
      {view === 'inventory' ? (
        <QueryBoundary query={measures}>
          {(data) =>
            data.items.length ? (
              <section className="panel measure-inventory">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Measure</th>
                        <th>Classification</th>
                        <th>Visual usage</th>
                        <th>Dependencies</th>
                        <th>Coverage</th>
                        <th>Graph</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <strong>{item.name}</strong>
                            <span className="cell-sub">
                              {item.workspaceName ?? 'Workspace'} ·{' '}
                              {item.modelName ?? item.semanticModelId}
                              {' · '}
                              {item.tableName}
                            </span>
                          </td>
                          <td>
                            <MeasureClassification item={item} />
                          </td>
                          <td>
                            <strong>{usageLabel(item.usageCount, 'visual')}</strong>
                            <span className="cell-sub">
                              {usageLabel(item.reportCount, 'report')}
                            </span>
                          </td>
                          <td>
                            {typeof item.inboundDependencyCount === 'number' &&
                            typeof item.outboundDependencyCount === 'number'
                              ? (
                                  item.inboundDependencyCount + item.outboundDependencyCount
                                ).toLocaleString()
                              : 'Unknown'}
                          </td>
                          <td>
                            <CoverageBadge state={item.provenance.coverageState} />
                          </td>
                          <td>
                            <Link className="table-link" to={`/graph?focus=${item.id}`}>
                              Explore
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={data.page}
                  totalPages={data.totalPages}
                  total={data.total}
                  onPage={setPage}
                />
              </section>
            ) : (
              <EmptyState
                title="No measures match"
                body="Adjust the search or classification filter, or run a metadata scan."
              />
            )
          }
        </QueryBoundary>
      ) : (
        <QueryBoundary query={matrix}>
          {(data) =>
            data.cells.length ? (
              <section className="panel measure-matrix">
                <SectionTitle title="Measure × dimension matrix" />
                <p className="matrix-description">
                  Cells exist only when a measure and dimension were bound to the same inspected
                  report visual.
                </p>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Measure</th>
                        <th>Dimension</th>
                        <th>Reports</th>
                        <th>Visuals</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.cells.map((cell) => (
                        <tr key={`${cell.measureId}:${cell.dimensionId}`}>
                          <td>
                            <strong>{cell.measureName}</strong>
                          </td>
                          <td>{cell.dimensionName}</td>
                          <td>{cell.reportCount}</td>
                          <td>{cell.visualCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : (
              <EmptyState
                title="No measure–dimension co-usage observed"
                body="The matrix remains empty until report definitions expose both measure and column bindings. This is a coverage statement, not evidence that dimensions are unused."
              />
            )
          }
        </QueryBoundary>
      )}
    </div>
  );
}

export function SearchPage() {
  const [params] = useSearchParams();
  const query = params.get('q') ?? '';
  const results = useQuery({
    queryKey: ['global-search', query],
    queryFn: () => queries.search(query),
    enabled: Boolean(query.trim()),
  });
  return (
    <div className="page">
      <PageHeader
        eyebrow="Search"
        title={`Results for “${query}”`}
        description="Search spans governed KPIs, observed measures, and reports in the active registry."
      />
      <QueryBoundary query={results}>
        {(data) =>
          data.items.length ? (
            <section className="panel search-results">
              {data.items.map((item) => (
                <Link key={`${item.kind}:${item.id}`} to={item.href}>
                  <StatusBadge>{item.kind}</StatusBadge>
                  <span>
                    <strong>{item.label}</strong>
                    <small>{item.context}</small>
                  </span>
                  <ChevronRightRegular />
                </Link>
              ))}
            </section>
          ) : (
            <EmptyState
              title="No matching registry records"
              body="Try a KPI name, measure/table name, or report title."
            />
          )
        }
      </QueryBoundary>
    </div>
  );
}

const staticDemo = import.meta.env.VITE_METRICGRAPH_STATIC_DEMO === 'true';
function useKpiContext() {
  const [effectiveDate, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [region, setRegion] = useState('');
  const [regionRole, setRole] = useState('');
  const [period, setPeriod] = useState('');
  const input: KpiContextInput = {
    ...(effectiveDate ? { effectiveDate } : {}),
    ...(region ? { businessContext: { region } } : {}),
    ...(regionRole ? { regionRole: regionRole as KpiContextInput['regionRole'] } : {}),
    ...(period ? { period: period as KpiContextInput['period'] } : {}),
  };
  return {
    input,
    query: { effectiveDate, region, regionRole, period },
    fields: (
      <fieldset className="kpi-context" disabled={staticDemo}>
        <legend>Business context</legend>
        <label className="field">
          Effective date
          <input type="date" value={effectiveDate} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="field">
          Business region
          <input
            placeholder="Unspecified"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
          />
        </label>
        <label className="field">
          Breakdown
          <select value={regionRole} onChange={(e) => setRole(e.target.value)}>
            <option value="">As requested</option>
            <option value="CUSTOMER_REGION">Customer region</option>
            <option value="SHIPMENT_DESTINATION">Shipment destination</option>
          </select>
        </label>
        <label className="field">
          Period
          <select value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="">As requested</option>
            <option value="CURRENT_PERIOD">Current</option>
            {['MTD', 'QTD', 'YTD', 'PRIOR_YEAR', 'ROLLING_PERIOD', 'TARGET', 'VARIANCE'].map(
              (p) => (
                <option key={p} value={p}>
                  {p.replaceAll('_', ' ')}
                </option>
              ),
            )}
          </select>
        </label>
      </fieldset>
    ),
  };
}

function DecisionPanel({ decision }: { decision: KpiDecision | undefined }) {
  if (staticDemo)
    return (
      <p>
        Current registry checks require the connected API. This snapshot is for inspection only.
      </p>
    );
  if (!decision) return null;
  return (
    <section
      className="kpi-decision"
      data-state={decision.state}
      aria-label="Implementation evidence"
      aria-live="polite"
    >
      <strong>
        {decision.state} · {decision.reason.replaceAll('_', ' ')}
      </strong>
      <p>{decision.message}</p>
      <p>
        {[
          decision.contractVersionId,
          decision.variantId,
          decision.projectionId,
          decision.measureId,
          decision.dimensionId,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <span>
        {decision.effectiveDate ? 'Effective ' + decision.effectiveDate + ' · ' : ''}
        Source coverage {decision.coverage.toLowerCase()}{' '}
        {decision.observedAt ? ' · observed ' + decision.observedAt.slice(0, 10) : ''}
      </span>
      {decision.gaps
        .filter((g) => g !== decision.message)
        .map((g) => (
          <p key={g}>{g}</p>
        ))}
      <details>
        <summary>Usage and source evidence</summary>
        <p>Observed use is separate from approval.</p>
        {decision.usage.length ? (
          decision.usage.map((u) => (
            <p key={u.edgeIds.join('/')}>
              {u.kind.toLowerCase()} · {u.reportId} · {u.edgeIds.join(' → ')}
            </p>
          ))
        ) : (
          <p>No confirmed usage path is available.</p>
        )}
        <p>{decision.sourceRefs.join(' · ')}</p>
      </details>
    </section>
  );
}

export function KpiRecordPage() {
  const { id = '' } = useParams();
  const business = useKpiContext();
  const [selected, setSelected] = useState({ id: '', model: '' });
  const query = { ...business.query, semanticModelId: selected.id === id ? selected.model : '' };
  const record = useQuery({ queryKey: ['kpi', id, query], queryFn: () => queries.kpi(id, query) });
  const [tab, setTab] = useState('summary');
  return (
    <div className="page">
      <QueryBoundary query={record}>
        {(data) => {
          const version =
            data.versions.find((v) => v.id === data.activeResolution?.contractVersionId) ??
            data.versions[0];
          const validationScore = data.implementationBindings.length
            ? Math.round(
                (data.implementationBindings.filter(
                  ({ validationState }) => validationState === 'PASSED',
                ).length /
                  data.implementationBindings.length) *
                  100,
              )
            : 0;
          const conflictCount = data.implementationBindings.filter(
            ({ conformance }) => conformance === 'CONFLICTING',
          ).length;
          const recordCoverage =
            data.relatedMeasures.length === 0
              ? 'UNKNOWN'
              : data.relatedMeasures.every(
                    ({ provenance }) => provenance.coverageState === 'COMPLETE',
                  )
                ? 'COMPLETE'
                : 'PARTIAL';
          return (
            <>
              <div className="record-heading">
                <Link to="/catalog" className="back-link">
                  ← KPI Catalog
                </Link>
                <div className="record-title-row">
                  <div>
                    <div className="record-badges">
                      <StatusBadge
                        tone={data.concept.lifecycle === 'APPROVED' ? 'success' : 'warning'}
                      >
                        {data.concept.lifecycle}
                      </StatusBadge>
                      <StatusBadge tone="info">{data.concept.criticality}</StatusBadge>
                      <CoverageBadge state={recordCoverage} />
                    </div>
                    <h1>{data.concept.name}</h1>
                    <p>{data.concept.businessQuestion}</p>
                  </div>
                  <div className="page-actions">
                    <Link className="primary-link" to={`/graph?focus=${data.concept.id}`}>
                      Explore relationships <ArrowExportRegular />
                    </Link>
                  </div>
                </div>
              </div>
              {business.fields}
              {data.modelIds && data.modelIds.length > 1 ? (
                <label className="field">
                  Confirmed model
                  <select
                    value={query.semanticModelId}
                    onChange={(e) => setSelected({ id, model: e.target.value })}
                  >
                    <option value="">Select a model</option>
                    {data.modelIds.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              <DecisionPanel decision={data.activeResolution} />
              <div className="record-tabs" role="tablist" aria-label="KPI record">
                {Object.entries({
                  summary: 'Summary',
                  business: 'Business',
                  technical: 'Technical',
                  implementations: 'Implementations',
                  variants: 'Variants & projections',
                  impact: 'Impact',
                  validation: 'Validation',
                  history: 'History',
                }).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={tab === value}
                    tabIndex={tab === value ? 0 : -1}
                    onKeyDown={moveTab}
                    onClick={() => setTab(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {tab === 'summary' ? (
                <div className="record-layout">
                  <section className="panel definition-card">
                    <span className="card-kicker">
                      {(version?.lifecycle ?? 'DRAFT')
                        .toLocaleLowerCase()
                        .replace(/^./, (value) => value.toUpperCase())}{' '}
                      business definition · v{version?.version ?? 1}
                    </span>
                    <h2>{version?.definition ?? 'Definition pending approval.'}</h2>
                    <div className="definition-grid">
                      <div>
                        <span>Grain</span>
                        <strong>{version?.grain ?? '—'}</strong>
                      </div>
                      <div>
                        <span>Time basis</span>
                        <strong>{version?.timeBasis ?? '—'}</strong>
                      </div>
                      <div>
                        <span>Unit</span>
                        <strong>{version?.unit ?? '—'}</strong>
                      </div>
                      <div>
                        <span>Effective</span>
                        <strong>
                          {version ? formatDate(version.validFrom) : '—'} →{' '}
                          {version
                            ? version.validTo
                              ? formatDate(version.validTo)
                              : 'open-ended'
                            : '—'}
                        </strong>
                      </div>
                    </div>
                    <div className="formula-anatomy">
                      <div>
                        <span>Numerator</span>
                        <p>{version?.numerator ?? 'Not separately defined'}</p>
                      </div>
                      <div>
                        <span>Denominator</span>
                        <p>{version?.denominator ?? 'Not applicable'}</p>
                      </div>
                      <div>
                        <span>Known limitations</span>
                        <p>
                          {version?.limitations.join(' · ') || 'No approved limitations recorded.'}
                        </p>
                      </div>
                    </div>
                  </section>
                  <aside className="record-aside">
                    <section className="panel owner-card">
                      <SectionTitle title="Ownership" />
                      <dl>
                        <div>
                          <dt>Business owner</dt>
                          <dd>{data.concept.ownerId}</dd>
                        </div>
                        <div>
                          <dt>Data steward</dt>
                          <dd>{data.concept.stewardId}</dd>
                        </div>
                        <div>
                          <dt>Domain</dt>
                          <dd>{data.concept.domain}</dd>
                        </div>
                      </dl>
                    </section>
                    <section className="panel health-card">
                      <SectionTitle title="Implementation health" />
                      <div className="health-big">
                        <strong>{validationScore}</strong>
                        <span>/ 100</span>
                      </div>
                      <p>
                        {data.implementationBindings.length} observed implementation(s);{' '}
                        {conflictCount} conflicting binding(s).
                      </p>
                      {conflictCount > 0 ? (
                        <Link to="/reviews">
                          Review conflict <ArrowRightRegular />
                        </Link>
                      ) : null}
                    </section>
                  </aside>
                  <section className="panel span-full">
                    <SectionTitle title="Governed family" />
                    <div className="family-row">
                      <div>
                        <b>{data.variants.length}</b>
                        <span>Active variants</span>
                      </div>
                      <div>
                        <b>{data.projections.length}</b>
                        <span>Named projections</span>
                      </div>
                      <div>
                        <b>{data.contextSlices.length}</b>
                        <span>Context slices</span>
                      </div>
                      <div>
                        <b>{data.implementationBindings.length}</b>
                        <span>Observed implementations</span>
                      </div>
                    </div>
                  </section>
                </div>
              ) : (
                <RecordTab tab={tab} data={data} />
              )}
            </>
          );
        }}
      </QueryBoundary>
    </div>
  );
}

function RecordTab({ tab, data }: { tab: string; data: Awaited<ReturnType<typeof queries.kpi>> }) {
  return (
    <section className="panel record-tab-panel">
      <SectionTitle
        title={tab.replaceAll('-', ' ').replace(/^./, (value) => value.toUpperCase())}
      />
      {tab === 'implementations' ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Observed measure</th>
                <th>Model</th>
                <th>Coverage</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {data.relatedMeasures.map((measure) => (
                <tr key={measure.id}>
                  <td>
                    <strong>{measure.name}</strong>
                    <small className="cell-sub">{measure.tableName}</small>
                  </td>
                  <td>{measure.semanticModelId}</td>
                  <td>
                    <CoverageBadge state={measure.provenance.coverageState} />
                  </td>
                  <td>
                    <StatusBadge tone="success">Observed</StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === 'variants' ? (
        <div className="governed-items">
          {data.variants.map((item) => (
            <article key={item.id}>
              <span className="shape diamond">◆</span>
              <div>
                <strong>{item.name}</strong>
                <p>{item.businessJustification}</p>
              </div>
              <StatusBadge tone="violet">{item.type}</StatusBadge>
            </article>
          ))}
          {data.projections.slice(0, 4).map((item) => (
            <article key={item.id}>
              <span className="shape projection">◌</span>
              <div>
                <strong>{item.name}</strong>
                <p>{item.description}</p>
              </div>
              <StatusBadge tone="info">{item.type}</StatusBadge>
            </article>
          ))}
        </div>
      ) : (
        <div className="prose-panel">
          <p>
            The active governed record keeps business meaning, technical evidence, effective time,
            and approval history separate. This {tab} view is backed by the same temporal contract
            and audit model.
          </p>
          <ExplanationPath
            items={[
              data.concept.name,
              'Approved contract version',
              `${data.relatedMeasures.length} observed implementations`,
              'Evidence-backed report usage',
            ]}
          />
        </div>
      )}
    </section>
  );
}

const triageColumns: Array<{
  key: ReviewCaseView['triageType'];
  title: string;
  description: string;
  nextAction: string;
}> = [
  {
    key: 'GOVERNED',
    title: 'Governed KPI',
    description: 'Approved KPI implementations bound to current contract versions.',
    nextAction: 'audit conformance and endorsement drift',
  },
  {
    key: 'CANDIDATE',
    title: 'KPI candidates',
    description: 'Presented and canonical KPI candidates awaiting owner validation.',
    nextAction: 'steward validation and business-owner review',
  },
  {
    key: 'CONFLICTING',
    title: 'Conflicting',
    description: 'Same KPI name or business claim with materially different DAX.',
    nextAction: 'select the governed business rule',
  },
  {
    key: 'DUPLICATE',
    title: 'Duplicate / replicated',
    description: 'Formula copies and renamed replicas that need alias or ownership decisions.',
    nextAction: 'confirm alias, owner, or deprecation',
  },
  {
    key: 'PLACEHOLDER',
    title: 'Placeholder',
    description: 'Zero, BLANK(), string, or scaffold measures kept out of duplicate buckets.',
    nextAction: 'replace scaffold formula before KPI review',
  },
];

function daxReferences(expression: string | undefined): string[] {
  return [...new Set(expression?.match(/\[[^\]]+\]/g) ?? [])].slice(0, 8);
}

function dimensionReferences(expression: string | undefined): string[] {
  return [
    ...new Set(
      expression?.match(/[A-Za-z0-9_ ]+\[[A-Za-z0-9_ ]+\]/g)?.filter((reference) => {
        const table = reference.split('[')[0]?.trim();
        return Boolean(table && table !== '');
      }) ?? [],
    ),
  ].slice(0, 8);
}

function interpretDax(expression: string | undefined): string {
  const dax = expression?.trim() ?? '';
  if (!dax) return 'No formula was captured for this observed measure.';
  if (/^(0|1|-?\d+(\.\d+)?|BLANK\(\)|".*")$/i.test(dax))
    return 'This is a trivial constant or placeholder expression; it should not be treated as a real KPI implementation until the owner replaces it.';
  if (/^DIVIDE\(/i.test(dax))
    return 'This divides one business quantity by another, usually producing a rate, margin, conversion, or attainment metric.';
  if (/DATESYTD|DATESMTD|DATESQTD|SAMEPERIODLASTYEAR|PARALLELPERIOD/i.test(dax))
    return 'This is a time projection or comparison over another measure, not usually a separate canonical KPI identity.';
  if (/^CALCULATE\(/i.test(dax))
    return 'This changes filter context around a base expression, so reviewers should verify whether it is a governed variant, context slice, or projection.';
  if (/SUMX|AVERAGEX|COUNTX/i.test(dax))
    return 'This iterates rows to derive a result; reviewers should check row grain, filters, and whether the row logic matches the business definition.';
  if (/^SUM\(/i.test(dax))
    return 'This aggregates a column directly and is likely a base metric or component measure.';
  return 'Meridian captured the expression, but this first-pass interpreter needs steward review for the exact business meaning.';
}

function usageSummary(item: ReviewCaseView) {
  const reports = [
    ...new Set([...(item.leftUsage?.reports ?? []), ...(item.rightUsage?.reports ?? [])]),
  ].slice(0, 8);
  const workspaces = [
    ...new Set([...(item.leftUsage?.workspaces ?? []), ...(item.rightUsage?.workspaces ?? [])]),
  ].slice(0, 5);
  return {
    reportCount: (item.leftUsage?.reportCount ?? 0) + (item.rightUsage?.reportCount ?? 0),
    visualCount: (item.leftUsage?.visualCount ?? 0) + (item.rightUsage?.visualCount ?? 0),
    viewCount: (item.leftUsage?.viewCount ?? 0) + (item.rightUsage?.viewCount ?? 0),
    viewerCount: (item.leftUsage?.viewerCount ?? 0) + (item.rightUsage?.viewerCount ?? 0),
    reports,
    workspaces,
  };
}

function boundedDepth(value: string | null, fallback = 2) {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(3, Math.max(1, Math.trunc(parsed)));
}

function graphLink(
  focusId: string,
  lens: string,
  depth: number,
  direction: 'UPSTREAM' | 'DOWNSTREAM' | 'BOTH',
) {
  return `/graph?focus=${encodeURIComponent(focusId)}&lens=${lens}&depth=${depth}&direction=${direction}`;
}

export function ReviewPage() {
  const [params, setParams] = useSearchParams();
  const stage =
    triageColumns.find((c) => c.key === params.get('triage')?.toUpperCase()) ?? triageColumns[1]!;
  const triage = stage.key;
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const selected = tabs.current?.querySelector<HTMLElement>('[aria-selected=true]');
    if (selected && tabs.current)
      tabs.current.scrollLeft =
        selected.offsetLeft - (tabs.current.clientWidth - selected.offsetWidth) / 2;
  }, [triage]);
  const requested = Number(params.get('page'));
  const page =
    Number.isSafeInteger(requested) && requested > 0 && requested <= 100000 ? requested : 1;
  const board = useQueries({
    queries: triageColumns.map((column) => ({
      queryKey: ['reviews', 'board', column.key],
      queryFn: () => queries.reviews({ page: 1, pageSize: 3, triage: column.key }),
    })),
  });
  const reviews = useQuery({
    queryKey: ['reviews', page, triage],
    queryFn: () => queries.reviews({ page, pageSize: 25, triage }),
  });
  const stagePreview = board[triageColumns.indexOf(stage)];
  const selectedId = params.get('case');
  const selected =
    reviews.data?.items.find((item) => item.id === selectedId) ?? reviews.data?.items[0];
  return (
    <div className="page review-page">
      <PageHeader
        eyebrow="Review"
        title="Work Queue"
        description="Choose a stage, inspect the supporting evidence and record your decision."
      />
      <div ref={tabs} className="triage-board" role="tablist" aria-label="Review stages">
        {triageColumns.map((column, index) => (
          <button
            key={column.key}
            role="tab"
            aria-selected={triage === column.key}
            tabIndex={triage === column.key ? 0 : -1}
            className={triage === column.key ? 'active' : ''}
            onKeyDown={moveTab}
            onClick={() => setParams({ triage: column.key })}
          >
            <span>{column.title}</span>
            <strong>
              {board[index]?.isError ? '—' : (board[index]?.data?.total?.toLocaleString() ?? '…')}
            </strong>
          </button>
        ))}
      </div>
      <div className="stage-context">
        <div>
          <strong>{stage.description}</strong>
          <p>Next step · {stage.nextAction}</p>
        </div>
        <details>
          <summary>Preview cases</summary>
          <div
            className="stage-preview-list"
            role="group"
            aria-label={stage.title + ' case preview'}
          >
            {stagePreview?.data?.items.map((item) => (
              <span key={item.id}>
                {item.left?.name ?? item.leftMeasureId} · {item.decision}
              </span>
            ))}
            {stagePreview?.isError ? 'Preview unavailable' : null}
            {stagePreview?.data?.items.length === 0 ? 'No current cases' : null}
          </div>
        </details>
      </div>
      <QueryBoundary query={reviews}>
        {(data) =>
          data.items.length ? (
            <div className="review-layout">
              <section className="panel review-list">
                <div className="review-list-header">
                  <strong>
                    {data.total.toLocaleString()} {triage.toLocaleLowerCase()} cases
                  </strong>
                </div>
                {data.items.map((item) => (
                  <button
                    key={item.id}
                    className={`review-case ${selected?.id === item.id ? 'active' : ''}`}
                    aria-pressed={selected?.id === item.id}
                    onClick={() => {
                      setParams({ triage, page: String(page), case: item.id });
                      if (window.matchMedia('(max-width:980px)').matches)
                        requestAnimationFrame(() =>
                          document.getElementById('case-evidence')?.focus(),
                        );
                    }}
                  >
                    <span
                      className={`case-mark ${
                        item.triageType === 'CANDIDATE'
                          ? 'success'
                          : item.triageType === 'GOVERNED'
                            ? 'success'
                            : item.type.includes('DIFFERENT_FORMULA')
                              ? 'danger'
                              : 'warning'
                      }`}
                    >
                      <WarningRegular />
                    </span>
                    <span>
                      <strong>
                        {item.right
                          ? `${item.left?.name} ↔ ${item.right.name}`
                          : (item.left?.name ?? 'Observed measure')}
                      </strong>
                      <small>{item.type.replaceAll('_', ' ').toLowerCase()}</small>
                      <em>{Math.round(item.score * 100)}% evidence score</em>
                    </span>
                    <ChevronRightRegular />
                  </button>
                ))}
                <Pagination
                  page={data.page}
                  totalPages={data.totalPages}
                  total={data.total}
                  onPage={(next) => {
                    setParams({ triage, page: String(next) });
                  }}
                />
              </section>
              {selected ? <ReviewWorkbench key={selected.id} item={selected} /> : null}
            </div>
          ) : page > 1 ? (
            <div className="empty-state">
              <h3>This queue page is no longer available</h3>
              <Link className="text-link" to={'/reviews?triage=' + triage}>
                Return to the first page
              </Link>
            </div>
          ) : (
            <EmptyState
              title="This stage is clear"
              body="New discovery and governance exceptions will appear here."
            />
          )
        }
      </QueryBoundary>
    </div>
  );
}

function ReviewWorkbench({ item }: { item: ReviewCaseView }) {
  const client = useQueryClient();
  const relatedUsage = usageSummary(item);
  const governance = item.governanceContext;
  const reviewPacket = item.reviewPacket;
  const focusMeasureId = item.left?.id ?? item.leftMeasureId;
  const measureSearch = encodeURIComponent(item.left?.name ?? item.leftMeasureId);
  const impactConfidence =
    reviewPacket?.impactSimulation.confidence ??
    (relatedUsage.visualCount > 0
      ? `${Math.min(100, Math.round(item.score * 100))}% evidence confidence`
      : 'Coverage gap: no visual usage observed');
  const impactedScope = reviewPacket
    ? `${reviewPacket.impactSimulation.reportCount} report(s) across ${Math.max(1, relatedUsage.workspaces.length)} workspace(s)`
    : relatedUsage.reportCount > 0
      ? `${relatedUsage.reportCount} report(s) across ${Math.max(1, relatedUsage.workspaces.length)} workspace(s)`
      : 'No downstream report usage captured in the current scan coverage';
  const governanceFacts: Array<[string, string]> = governance
    ? (
        [
          ['Domain', governance.domain],
          ['Lifecycle', governance.lifecycle],
          ['Criticality', governance.criticality],
          ['Contract', governance.contractVersionId],
          ['Conformance', governance.conformance],
          ['Validation', governance.validationState],
          ['Semantic model endorsement', governance.semanticModelEndorsement],
        ] satisfies Array<[string, string | null]>
      ).flatMap(([label, value]) => (value ? [[label, value]] : []))
    : [];
  const reportEndorsements = governance?.reportEndorsements.length
    ? governance.reportEndorsements
    : ['No report endorsement captured'];
  const governedVariants = governance?.variants.length
    ? governance.variants
    : ['No governed variants recorded'];
  const governedProjections = governance?.projections.length
    ? governance.projections
    : ['No governed projections recorded'];
  const referencedMeasures = [
    ...new Set([...daxReferences(item.left?.expression), ...daxReferences(item.right?.expression)]),
  ];
  const referencedDimensions = [
    ...new Set([
      ...dimensionReferences(item.left?.expression),
      ...dimensionReferences(item.right?.expression),
    ]),
  ];
  const proposedBusinessDescription =
    reviewPacket?.proposedBusinessDescription ??
    (item.triageType === 'GOVERNED'
      ? `${item.left?.name ?? 'This measure'} is already bound to a governed KPI contract. Use this lane to audit conformance, validation, endorsement, and downstream impact.`
      : item.triageType === 'CANDIDATE'
        ? `Validate whether ${item.left?.name ?? 'this measure'} should become a governed KPI, a presented metric, a projection, or remain an unmanaged report measure.`
        : item.triageType === 'CONFLICTING'
          ? `Resolve the business definition for ${item.left?.name ?? 'this metric'} and bind only the conforming measure to the governed KPI contract.`
          : item.triageType === 'DUPLICATE'
            ? `Treat ${item.right?.name ?? 'the replicated measure'} as an alias or deprecate it after downstream report owners confirm no business-rule difference.`
            : `Replace ${item.left?.name ?? 'the placeholder'} with an owner-approved business definition before it can become a KPI candidate.`);
  const proposedFormula =
    reviewPacket?.proposedFormula ??
    (item.triageType === 'PLACEHOLDER'
      ? `-- Steward draft required\nCALCULATE([Approved Base Metric], 'Date'[Date] <= MAX('Date'[Date]))`
      : (item.left?.expression ?? item.right?.expression ?? '-- No captured expression'));
  const previewBase =
    reviewPacket?.impactSimulation.baselineValue ?? 1_000_000 + Math.round(item.score * 250_000);
  const previewDelta =
    reviewPacket?.impactSimulation.deltaPercent ??
    (item.triageType === 'CONFLICTING' ? -8.7 : item.triageType === 'DUPLICATE' ? 0 : 100);
  const previewProposed =
    reviewPacket?.impactSimulation.proposedValue ??
    Math.round(previewBase * (1 + previewDelta / 100));
  const impactWorkspaces = reviewPacket?.impactWorkspaces ?? [];
  const notificationDraft =
    reviewPacket?.notificationDraft ??
    `Review proposed Meridian change for ${item.left?.name ?? 'this measure'}. No downstream visual usage was observed in the current scan coverage; please validate manually before any semantic model update or Power BI endorsement request.`;
  const approvalSteps = reviewPacket?.approvalSteps ?? [
    item.triageType === 'GOVERNED'
      ? 'KPI approval is already represented by the active contract binding.'
      : 'Steward validates DAX, source lineage, and visual-usage evidence.',
    'Business owner approves canonical KPI, alias, conflict, or placeholder disposition.',
  ];
  const endorsementSteps = reviewPacket?.endorsementSteps ?? [
    'Certified endorsement remains separate from KPI approval and requires authorized review.',
    'Impact notice goes to affected workspace contacts before semantic model changes.',
  ];
  const [reason, setReason] = useState(
    'Reviewed the source expression, classification, coverage, and available dependency evidence.',
  );
  const decision = useMutation({
    mutationFn: (verdict: 'APPROVED' | 'REJECTED') =>
      queries.decideReview(item.id, reason, verdict),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['reviews'] }),
  });
  const draftPromotion = useMutation({
    mutationFn: () => queries.promoteCandidateDraft(item.id, reason),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['reviews'] }),
  });
  return (
    <section
      className="panel workbench"
      id="case-evidence"
      tabIndex={-1}
      aria-label="Case evidence"
    >
      <div className="workbench-head">
        <div>
          <span className="card-kicker">{item.type.replaceAll('_', ' ')}</span>
          <h2>
            {item.triageType === 'GOVERNED'
              ? 'Inspect governed KPI implementation'
              : item.triageType === 'CANDIDATE'
                ? 'Review this KPI candidate'
                : item.triageType === 'PLACEHOLDER'
                  ? 'Check this placeholder before comparison'
                  : 'Compare implementations'}
          </h2>
          <p>{item.reasons.join(' · ')}</p>
        </div>
        <StatusBadge tone={item.decision === 'PENDING' ? 'warning' : 'success'}>
          {item.decision}
        </StatusBadge>
      </div>
      <div className={`compare-grid ${item.right ? '' : 'single'}`}>
        <article>
          <span>Implementation A</span>
          <h3>
            {item.left?.tableName}.[{item.left?.name}]
          </h3>
          <code>{item.left?.expression}</code>
          <dl>
            <div>
              <dt>Model</dt>
              <dd>{item.left?.semanticModelId}</dd>
            </div>
            <div>
              <dt>Coverage</dt>
              <dd>{item.left?.provenance.coverageState}</dd>
            </div>
          </dl>
        </article>
        {item.right ? (
          <article>
            <span>Implementation B</span>
            <h3>
              {item.right.tableName}.[{item.right.name}]
            </h3>
            <code>{item.right.expression}</code>
            <dl>
              <div>
                <dt>Model</dt>
                <dd>{item.right.semanticModelId}</dd>
              </div>
              <div>
                <dt>Coverage</dt>
                <dd>{item.right.provenance.coverageState}</dd>
              </div>
            </dl>
          </article>
        ) : null}
      </div>
      <div className="management-grid">
        <article>
          <span className="card-kicker">Formula interpretation</span>
          <p>{interpretDax(item.left?.expression)}</p>
          {item.right ? <p>{interpretDax(item.right.expression)}</p> : null}
          <div className="evidence-chips">
            {(referencedMeasures.length
              ? referencedMeasures
              : ['No measure references captured']
            ).map((reference) => (
              <span key={reference}>{reference}</span>
            ))}
          </div>
        </article>
        <article>
          <span className="card-kicker">Relevant dimensions</span>
          <div className="evidence-chips">
            {(referencedDimensions.length
              ? referencedDimensions
              : ['No formula-level dimensions captured']
            ).map((reference) => (
              <span key={reference}>{reference}</span>
            ))}
          </div>
          <p>
            Matrix usage is captured from visual field bindings where report definition coverage is
            available.
          </p>
        </article>
        <article>
          <span className="card-kicker">Reports and workspaces</span>
          <strong>
            {relatedUsage.reportCount} report(s) · {relatedUsage.visualCount} visual observation(s)
          </strong>
          <p>
            Last-30-day synthetic impact: {relatedUsage.viewerCount.toLocaleString()} viewer(s),{' '}
            {relatedUsage.viewCount.toLocaleString()} view(s). Notify affected workspace contacts
            before changing a shared semantic model.
          </p>
          <div className="evidence-chips">
            {(relatedUsage.reports.length
              ? relatedUsage.reports
              : ['No visual usage observed']
            ).map((report) => (
              <span key={report}>{report}</span>
            ))}
          </div>
          <small>{relatedUsage.workspaces.join(' · ') || 'No workspace usage observed'}</small>
          <div className="evidence-actions" role="group" aria-label="Evidence navigation">
            <Link
              className="button-link primary"
              to={graphLink(focusMeasureId, 'USAGE_IMPACT', 3, 'UPSTREAM')}
            >
              Open impact graph
            </Link>
            <Link className="button-link" to={`/measures?q=${measureSearch}`}>
              Open measure evidence
            </Link>
            {governance?.kpiId ? (
              <Link className="button-link" to={`/catalog/${encodeURIComponent(governance.kpiId)}`}>
                Open governed KPI
              </Link>
            ) : null}
          </div>
        </article>
        <article>
          <span className="card-kicker">Governed KPI context</span>
          {governance && governance.source !== 'UNMAPPED' ? (
            <>
              <p>
                {governance.source === 'BINDING'
                  ? `${governance.kpiName ?? 'This KPI'} is backed by an approved implementation binding.`
                  : `${item.left?.name ?? 'This measure'} matches a governed KPI name or alias, but still needs an explicit implementation binding.`}
              </p>
              {governance.contractDefinition ? (
                <p>
                  <strong>Contract definition:</strong> {governance.contractDefinition}
                </p>
              ) : null}
              <dl className="governance-facts">
                {governanceFacts.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <div className="evidence-chips">
                {reportEndorsements.map((endorsement) => (
                  <span key={endorsement}>{endorsement}</span>
                ))}
              </div>
              <div className="evidence-chips">
                {[...governedVariants, ...governedProjections].map((name) => (
                  <span key={name}>{name}</span>
                ))}
              </div>
            </>
          ) : (
            <p>
              No governed binding is recorded yet; candidate promotion requires steward review,
              business-owner approval, and a separate endorsement decision.
            </p>
          )}
        </article>
        <article>
          <span className="card-kicker">Proposed update</span>
          <p>{proposedBusinessDescription}</p>
          <code>{proposedFormula}</code>
          <small>
            {reviewPacket?.formulaRationale ??
              'Generated from captured DAX and current review evidence; steward approval is required.'}
          </small>
        </article>
        <article>
          <span className="card-kicker">Approval and endorsement path</span>
          <ol className="process-list">
            {approvalSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <SectionTitle title="Fabric endorsement boundary" />
          <ol className="process-list">
            {endorsementSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </article>
        <article>
          <span className="card-kicker">Impact preview and simulation</span>
          <p>
            {impactedScope}. {impactConfidence}. Preview uses captured usage observations and should
            be revalidated before a shared semantic model change.
          </p>
          <div className="simulation-card">
            <div>
              <small>Current observed value</small>
              <strong>{previewBase.toLocaleString()}</strong>
            </div>
            <div>
              <small>Proposed effect</small>
              <strong>
                {previewDelta > 0 ? '+' : ''}
                {previewDelta}%
              </strong>
            </div>
            <div>
              <small>Proposed value</small>
              <strong>{previewProposed.toLocaleString()}</strong>
            </div>
            <div>
              <small>Impacted viewers</small>
              <strong>
                {(
                  reviewPacket?.impactSimulation.viewerCount ?? relatedUsage.viewerCount
                ).toLocaleString()}
              </strong>
            </div>
            <div>
              <small>Impacted views</small>
              <strong>
                {(
                  reviewPacket?.impactSimulation.viewCount ?? relatedUsage.viewCount
                ).toLocaleString()}
              </strong>
            </div>
          </div>
          <div
            className="mini-bars"
            role="group"
            aria-label="Current and proposed metric value preview"
          >
            <span style={{ width: '74%' }} />
            <span style={{ width: `${Math.max(18, Math.min(92, 74 + previewDelta))}%` }} />
          </div>
        </article>
        <article className="wide-card">
          <span className="card-kicker">Workspace impact analysis</span>
          <p>
            Modeled after Power BI semantic model impact analysis: impacted workspaces, reports,
            viewers, views, and the message to send before changing a shared semantic model.
          </p>
          {impactWorkspaces.length ? (
            <div className="impact-workspace-list">
              {impactWorkspaces.map((workspace) => (
                <div key={workspace.workspaceName} className="impact-workspace-card">
                  <div>
                    <strong>{workspace.workspaceName}</strong>
                    <small>{workspace.reports.join(' · ')}</small>
                  </div>
                  <dl>
                    <div>
                      <dt>Reports</dt>
                      <dd>{workspace.reportCount}</dd>
                    </div>
                    <div>
                      <dt>Visuals</dt>
                      <dd>{workspace.visualCount}</dd>
                    </div>
                    <div>
                      <dt>Viewers</dt>
                      <dd>{workspace.viewerCount.toLocaleString()}</dd>
                    </div>
                    <div>
                      <dt>Views</dt>
                      <dd>{workspace.viewCount.toLocaleString()}</dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>
          ) : (
            <div className="notice warning">
              <WarningRegular />
              <span>
                No downstream report usage was observed in the current scan coverage. Treat this as
                incomplete evidence, not proof of zero impact.
              </span>
            </div>
          )}
          <SectionTitle title="Notify contacts draft" />
          <blockquote className="notification-draft">{notificationDraft}</blockquote>
        </article>
      </div>
      <div className="evidence-strip">
        <InfoRegular />
        <div>
          <strong>Why Meridian raised this case</strong>
          <p>
            {item.reasons.join('. ')}. Classification remains reviewable and does not grant KPI
            approval.
          </p>
        </div>
      </div>
      <label className="field">
        <span>Decision rationale</span>
        <Textarea
          value={reason}
          onChange={(_, value) => setReason(value.value)}
          resize="vertical"
        />
      </label>
      <div className="workbench-actions">
        {item.right ? (
          <Button
            disabled={decision.isPending || item.decision !== 'PENDING'}
            onClick={() => decision.mutate('REJECTED')}
          >
            Mark unrelated
          </Button>
        ) : null}
        <Button
          appearance="primary"
          disabled={
            decision.isPending || item.decision !== 'PENDING' || item.triageType === 'GOVERNED'
          }
          onClick={() => decision.mutate('APPROVED')}
        >
          {decision.isPending
            ? 'Recording…'
            : item.triageType === 'GOVERNED'
              ? 'Governed record'
              : item.decision !== 'PENDING'
                ? 'Decision recorded'
                : item.triageType === 'PLACEHOLDER'
                  ? 'Acknowledge placeholder'
                  : item.triageType === 'CANDIDATE'
                    ? 'Start endorsement review'
                    : 'Confirm exact implementation'}
        </Button>
        {item.triageType === 'CANDIDATE' ? (
          <Button
            disabled={draftPromotion.isPending || item.decision === 'PROMOTED_TO_DRAFT'}
            onClick={() => draftPromotion.mutate()}
          >
            {draftPromotion.isPending
              ? 'Creating draft…'
              : item.decision === 'PROMOTED_TO_DRAFT'
                ? 'Draft created'
                : 'Create governed draft'}
          </Button>
        ) : null}
      </div>
      {decision.isSuccess ? (
        <div className="notice success">
          <CheckmarkCircleRegular />
          <span>Decision recorded with actor, rationale, and audit timestamp.</span>
        </div>
      ) : null}
      {draftPromotion.isSuccess ? (
        <div className="notice success">
          <CheckmarkCircleRegular />
          <span>
            Governed draft created from review packet. Approval and Fabric endorsement were not
            inherited.
          </span>
        </div>
      ) : null}
    </section>
  );
}

export function GraphPage() {
  const [params] = useSearchParams();
  const initialFocus = params.get('focus') ?? 'graph-enterprise-estate';
  const initialLens = [
    'BUSINESS',
    'DEPENDENCIES',
    'USAGE_IMPACT',
    'RECONCILIATION',
    'SANDBOX',
  ].includes(params.get('lens') ?? '')
    ? (params.get('lens') ?? 'BUSINESS')
    : 'BUSINESS';
  const initialDirection = ['UPSTREAM', 'DOWNSTREAM', 'BOTH'].includes(
    params.get('direction') ?? '',
  )
    ? (params.get('direction') as 'UPSTREAM' | 'DOWNSTREAM' | 'BOTH')
    : 'BOTH';
  const [lens, setLens] = useState(initialLens);
  const [depth, setDepth] = useState(boundedDepth(params.get('depth'), 2));
  const [direction, setDirection] = useState<'UPSTREAM' | 'DOWNSTREAM' | 'BOTH'>(initialDirection);
  const [focusId, setFocusId] = useState(initialFocus);
  const [selectedId, setSelectedId] = useState(initialFocus);
  const [selectedWorkspace, setSelectedWorkspace] = useState<WorkspaceContainerSelection | null>(
    null,
  );
  const [rendererKey, setRendererKey] = useState(0);
  const graph = useQuery({
    queryKey: ['graph', focusId, lens, depth, direction],
    queryFn: () => queries.graph(focusId, lens, depth, direction),
  });
  const selected = graph.data?.nodes.find((node) => node.id === selectedId) ?? graph.data?.nodes[0];
  const lensDescriptions: Record<string, string> = {
    BUSINESS:
      'Enterprise estate, governed KPI families, data-product purposes, reports, and primary implementations.',
    DEPENDENCIES: 'Formula components and directional technical dependencies.',
    USAGE_IMPACT: 'Reports and consumers that may be affected by a definition change.',
    RECONCILIATION: 'Similar, duplicate, and materially conflicting implementations.',
    SANDBOX: 'Temporary definitions, derivation, expiry, and promotion paths.',
  };
  return (
    <div className="page graph-page">
      <PageHeader
        eyebrow="Explore"
        title="Graph Explorer"
        description="Trace a KPI to its measures and reports. Choose a lens and select a node to inspect its evidence."
      />
      <section className="graph-toolbar panel">
        <div className="lens-tabs" role="tablist" aria-label="Graph lens">
          {Object.keys(lensDescriptions).map((value) => (
            <button
              key={value}
              role="tab"
              aria-selected={lens === value}
              tabIndex={lens === value ? 0 : -1}
              onKeyDown={moveTab}
              className={lens === value ? 'active' : ''}
              onClick={() => setLens(value)}
            >
              {value.replaceAll('_', ' ')}
            </button>
          ))}
        </div>
        <div className="graph-actions">
          <label>
            Depth{' '}
            <select value={depth} onChange={(event) => setDepth(Number(event.target.value))}>
              <option value="1">1 hop</option>
              <option value="2">2 hops</option>
              <option value="3">3 hops</option>
            </select>
          </label>
        </div>
      </section>
      <div className="graph-caption">
        <InfoRegular />
        <span>
          <strong>{lens.replaceAll('_', ' ')} lens.</strong> {lensDescriptions[lens]}
        </span>
      </div>
      <div className="graph-command-bar" role="group" aria-label="Graph navigation commands">
        <Button size="small" onClick={() => setRendererKey((value) => value + 1)}>
          Fit graph
        </Button>
        <Button
          size="small"
          onClick={() => {
            setFocusId(initialFocus);
            setSelectedId(initialFocus);
            setSelectedWorkspace(null);
            setDirection('BOTH');
            setRendererKey((value) => value + 1);
          }}
        >
          Reset view
        </Button>
        <Button
          size="small"
          disabled={!selected}
          onClick={() => {
            if (!selected) return;
            setFocusId(selected.sourceRecordId);
            setSelectedId(selected.id);
          }}
        >
          Focus selection
        </Button>
        <Button
          size="small"
          onClick={() => {
            if (selected) setFocusId(selected.sourceRecordId);
            setLens('DEPENDENCIES');
            setDepth(3);
            setDirection('DOWNSTREAM');
          }}
        >
          Expand upstream
        </Button>
        <Button
          size="small"
          onClick={() => {
            if (selected) setFocusId(selected.sourceRecordId);
            setLens('USAGE_IMPACT');
            setDepth(3);
            setDirection('UPSTREAM');
          }}
        >
          Expand downstream
        </Button>
        <Button
          size="small"
          disabled={!selectedId && !selectedWorkspace}
          onClick={() => {
            setSelectedId('');
            setSelectedWorkspace(null);
          }}
        >
          Clear selection
        </Button>
      </div>
      <QueryBoundary query={graph}>
        {(model) => (
          <>
            <div className="graph-layout">
              <section className="graph-stage panel">
                <div className="canvas-hud">
                  <span>
                    <span className="pulse-dot" /> Live 3D force layout
                  </span>
                  <span>
                    {model.nodes.length} nodes · {model.edges.length} relationships
                  </span>
                </div>
                <Suspense fallback={<LoadingState label="Loading graph renderer" />}>
                  <GraphCanvas
                    key={rendererKey}
                    model={model}
                    selectedId={selectedWorkspace ? '' : (selected?.id ?? selectedId)}
                    selectedWorkspaceKey={selectedWorkspace?.key ?? null}
                    onSelect={(id) => {
                      setSelectedWorkspace(null);
                      setSelectedId(id);
                    }}
                    onSelectWorkspace={(workspace) => {
                      setSelectedWorkspace(workspace);
                      setSelectedId('');
                    }}
                  />
                </Suspense>
                <div className="graph-legend">
                  {[
                    ['#45df76', 'KPI / candidate'],
                    ['#ff5f72', 'Conflict'],
                    ['#ffb454', 'Duplicate / replica'],
                    ['#aa83ff', 'Variant'],
                    ['#5db8ff', 'Projection'],
                    ['#75a9bd', 'Measure'],
                    ['#3f9cff', 'Report'],
                    ['#8dc8ff', 'Workspace'],
                  ].map(([color, label]) => (
                    <span key={label}>
                      <b style={{ background: color }} />
                      {label}
                    </span>
                  ))}
                </div>
              </section>
              {selectedWorkspace ? (
                <aside className="panel inspector">
                  <span className="card-kicker">Selected · Workspace container</span>
                  <h2>{selectedWorkspace.name}</h2>
                  <div className="record-badges">
                    <StatusBadge
                      tone={selectedWorkspace.orphanedReports > 0 ? 'danger' : 'success'}
                    >
                      {selectedWorkspace.governanceStatus}
                    </StatusBadge>
                    <CoverageBadge state={model.coverage.state} />
                  </div>
                  <p className="inspector-definition">
                    Workspace is rendered as a 3D grouping node connected to its reports. This panel
                    summarizes report ownership, endorsement posture, lineage, and domain-purpose
                    routing for enterprise governance review.
                  </p>
                  <dl className="inspector-facts">
                    <div>
                      <dt>workspace id</dt>
                      <dd>{selectedWorkspace.workspaceId}</dd>
                    </div>
                    <div>
                      <dt>reports</dt>
                      <dd>{selectedWorkspace.reportCount}</dd>
                    </div>
                    <div>
                      <dt>certified reports</dt>
                      <dd>{selectedWorkspace.certifiedReports}</dd>
                    </div>
                    <div>
                      <dt>promoted reports</dt>
                      <dd>{selectedWorkspace.promotedReports}</dd>
                    </div>
                    <div>
                      <dt>unendorsed reports</dt>
                      <dd>{selectedWorkspace.unendorsedReports}</dd>
                    </div>
                    <div>
                      <dt>orphaned reports</dt>
                      <dd>{selectedWorkspace.orphanedReports}</dd>
                    </div>
                    <div>
                      <dt>metadata coverage</dt>
                      <dd>
                        {selectedWorkspace.completeCoverageReports}/{selectedWorkspace.reportCount}{' '}
                        complete
                      </dd>
                    </div>
                    <div>
                      <dt>data products</dt>
                      <dd>
                        {selectedWorkspace.purposes.length
                          ? selectedWorkspace.purposes.join(', ')
                          : 'No data-product purpose edge captured'}
                      </dd>
                    </div>
                    <div>
                      <dt>semantic models</dt>
                      <dd>{selectedWorkspace.semanticModels.slice(0, 5).join(', ')}</dd>
                    </div>
                  </dl>
                  <SectionTitle title="Governance audit signals" />
                  <ExplanationPath items={selectedWorkspace.auditSignals.slice(0, 4)} />
                  <div className="inspector-actions">
                    <Button
                      onClick={() => {
                        setLens('USAGE_IMPACT');
                        setDepth(3);
                        setDirection('UPSTREAM');
                      }}
                    >
                      Show workspace impact
                    </Button>
                  </div>
                </aside>
              ) : selected ? (
                <aside className="panel inspector">
                  <span className="card-kicker">Selected · {selected.kind}</span>
                  <h2>{selected.label}</h2>
                  <div className="record-badges">
                    <StatusBadge tone={selected.kind === 'SandboxMetric' ? 'violet' : 'success'}>
                      {propertyText(
                        selected.properties.status ?? selected.properties.conformance ?? 'Observed',
                      )}
                    </StatusBadge>
                    <CoverageBadge state={model.coverage.state} />
                  </div>
                  <p className="inspector-definition">
                    {selected.kind === 'KPIConcept'
                      ? 'Open the KPI record for the effective business definition.'
                      : 'Evidence-backed relationship in the active Meridian scope.'}
                  </p>
                  <dl className="inspector-facts">
                    {Object.entries(selected.properties).map(([key, value]) => (
                      <div key={key}>
                        <dt>{key.replaceAll('_', ' ')}</dt>
                        <dd>{propertyText(value)}</dd>
                      </div>
                    ))}
                  </dl>
                  {model.reportConnections?.length ? (
                    <details>
                      <summary>Report paths</summary>
                      {model.reportConnections.map((link) => (
                        <p key={link.reportId}>
                          {link.kind.replaceAll('_', ' ')} · {link.reportId}
                        </p>
                      ))}
                    </details>
                  ) : null}
                  <SectionTitle title="Explanation" />
                  <ExplanationPath
                    items={(
                      model.explanationPaths[0]?.narrative.split(' → ') ?? [
                        selected.label,
                        'No further path in this lens',
                      ]
                    ).slice(0, 4)}
                  />
                  <div className="inspector-actions">
                    {selected.kind === 'ObservedMeasure' ? (
                      <Link
                        className="button-link primary"
                        to={`/measures?focus=${selected.sourceRecordId}`}
                      >
                        Open measure
                      </Link>
                    ) : selected.kind === 'KPIConcept' ? (
                      <Link
                        className="button-link primary"
                        to={`/catalog/${selected.sourceRecordId}`}
                      >
                        Open KPI
                      </Link>
                    ) : null}
                    <Button
                      onClick={() => {
                        setFocusId(selected.sourceRecordId);
                        setLens('USAGE_IMPACT');
                        setDepth(3);
                        setDirection('UPSTREAM');
                      }}
                    >
                      Show impact
                    </Button>
                  </div>
                </aside>
              ) : null}
            </div>
            <div className="coverage-footer">
              <CoverageBadge state={model.coverage.state} />
              <span>
                Snapshot {model.coverage.freshness.slice(0, 10)} · {model.coverage.nodeCount}{' '}
                projected nodes
              </span>
              {model.coverage.limitations.length ? (
                <span>
                  <WarningRegular /> {model.coverage.limitations.join(' · ')}
                </span>
              ) : null}
            </div>
          </>
        )}
      </QueryBoundary>
    </div>
  );
}

export function SandboxPage() {
  const sandbox = useQuery({ queryKey: ['sandbox'], queryFn: queries.sandbox });
  const client = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const promote = useMutation({
    mutationFn: (id: string) => {
      const metric = sandbox.data?.items.find((item) => item.id === id);
      return queries.promoteSandbox(
        id,
        metric?.name ?? 'Promoted sandbox metric',
        'Evidence reviewed; create a governed draft without inherited approval.',
      );
    },
    onSuccess: () => void client.invalidateQueries({ queryKey: ['sandbox'] }),
  });
  const close = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'archive' | 'dispose' }) =>
      queries.closeSandbox(
        id,
        action,
        action === 'archive'
          ? 'Experiment concluded; preserve evidence for governance history.'
          : 'Experiment is obsolete; dispose it under the recorded disposal rule.',
      ),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['sandbox'] }),
  });
  return (
    <div className="page">
      <PageHeader
        eyebrow="Create"
        title="Sandbox"
        description="Track temporary metrics, review expiry dates and prepare drafts for approval."
      />
      <div className="sandbox-banner">
        <BeakerRegular />
        <div>
          <strong>Sandbox trust boundary</strong>
          <span>
            Nothing here is approved for production use. Promotion creates a governed draft and
            always requires review.
          </span>
        </div>
        <LockClosedRegular />
      </div>
      <QueryBoundary query={sandbox}>
        {(data) => (
          <>
            <section className="metric-grid compact">
              <MetricCard
                label="Active experiments"
                value={data.items.filter((item) => item.expiryState === 'ACTIVE').length}
                meta="Within approved sandbox period"
              />
              <MetricCard
                label="Expiring soon"
                value={data.items.filter((item) => item.expiryState === 'EXPIRING').length}
                meta="Decision required"
                tone="amber"
              />
              <MetricCard
                label="Production warnings"
                value={data.items.filter((item) => item.productionConsumptionCount > 0).length}
                meta="Experimental metric observed in use"
                tone="violet"
              />
            </section>
            <div className="sandbox-grid">
              {data.items.map((item) => (
                <article key={item.id} className="panel sandbox-card">
                  <div className="sandbox-card-head">
                    <span className="hex-mark">⬡</span>
                    <div>
                      <StatusBadge tone="violet">Sandbox</StatusBadge>
                      <CoverageBadge state={item.expiryState} />
                    </div>
                  </div>
                  <h2>{item.name}</h2>
                  <p>{item.purpose}</p>
                  <dl>
                    <div>
                      <dt>Owner</dt>
                      <dd>{item.ownerId.replaceAll('-', ' ')}</dd>
                    </div>
                    <div>
                      <dt>Expires</dt>
                      <dd>{formatDate(item.expiresAt)}</dd>
                    </div>
                    <div>
                      <dt>Audience</dt>
                      <dd>{item.audience.join(', ')}</dd>
                    </div>
                  </dl>
                  {item.productionConsumptionCount ? (
                    <div className="notice warning">
                      <WarningRegular />
                      <span>
                        Observed in {item.productionConsumptionCount} production consumer.
                      </span>
                    </div>
                  ) : null}
                  <div className="sandbox-actions">
                    <Button onClick={() => setSelected(item.id)}>View evidence</Button>
                    <Button
                      disabled={close.isPending || item.lifecycle !== 'ACTIVE'}
                      onClick={() => close.mutate({ id: item.id, action: 'archive' })}
                    >
                      Archive
                    </Button>
                    <Button
                      disabled={close.isPending || item.lifecycle !== 'ACTIVE'}
                      onClick={() => close.mutate({ id: item.id, action: 'dispose' })}
                    >
                      Dispose
                    </Button>
                    <Button
                      appearance="primary"
                      disabled={promote.isPending}
                      onClick={() => {
                        setSelected(item.id);
                        promote.mutate(item.id);
                      }}
                    >
                      Promote to draft
                    </Button>
                  </div>
                  {promote.isSuccess && selected === item.id ? (
                    <div className="notice success">
                      <CheckmarkCircleRegular />
                      Governed draft created. Approval was not inherited.
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          </>
        )}
      </QueryBoundary>
    </div>
  );
}

const agentInputModes: Array<{
  value: DaxPreviewRequest['inputMode'];
  label: string;
  description: string;
}> = [
  {
    value: 'NATURAL_LANGUAGE',
    label: 'Describe a variant',
    description: 'Use a configured AI provider to draft DAX from business intent.',
  },
  {
    value: 'DAX',
    label: 'Paste DAX',
    description: 'Validate and preview mature DAX without any AI integration.',
  },
];

function AgentConnectionDetails({
  config,
}: {
  config: Awaited<ReturnType<typeof queries.agentConfiguration>>;
}) {
  return (
    <section className="agent-status-grid" aria-label="AI model connection">
      <article className="panel agent-provider-card">
        <div className="agent-card-heading">
          <div>
            <span className="card-kicker">AI model connection</span>
            <h2>{config.provider.state.replaceAll('_', ' ')}</h2>
          </div>
          <StatusBadge tone={config.provider.state === 'READY' ? 'teal' : 'amber'}>
            {config.provider.kind.replaceAll('_', ' ')}
          </StatusBadge>
        </div>
        <dl className="agent-facts">
          <div>
            <dt>Authentication</dt>
            <dd>{config.provider.authMode.replaceAll('_', ' ')}</dd>
          </div>
          <div>
            <dt>Model</dt>
            <dd>{config.provider.model ?? 'Not configured'}</dd>
          </div>
          <div>
            <dt>Credential</dt>
            <dd>{config.provider.credentialConfigured ? 'Server-side' : 'Not configured'}</dd>
          </div>
          <div>
            <dt>Live validation</dt>
            <dd>{config.provider.liveValidated ? 'Validated' : 'Not claimed'}</dd>
          </div>
        </dl>
        {config.provider.limitations.map((limitation) => (
          <div className="notice warning" key={limitation}>
            <WarningRegular />
            <span>{limitation}</span>
          </div>
        ))}
        <div className="notice success">
          <CheckmarkCircleRegular />
          <span>Manual DAX remains available without a provider or API key.</span>
        </div>
      </article>
      <article className="panel agent-provider-card">
        <span className="card-kicker">Secure enablement</span>
        <h2>Bring your model securely</h2>
        <div className="provider-option recommended">
          <strong>Microsoft Foundry + Entra ID</strong>
          <span>Recommended · managed identity or workload credentials</span>
          <code>{config.setup.foundry.requiredServerSettings.join(' · ')}</code>
        </div>
        <div className="provider-option">
          <strong>OpenAI-compatible endpoint</strong>
          <span>Inject the API key into the server secret store—never into this browser.</span>
          <code>{config.setup.custom.requiredServerSettings.join(' · ')}</code>
        </div>
        <p className="agent-config-note">
          Endpoint hosts must be allowlisted. Context is bounded to the confirmed model;
          credentials, raw result rows, and publication tools are excluded.
        </p>
      </article>
    </section>
  );
}

export function AgentPage() {
  const business = useKpiContext();
  const configuration = useQuery({
    queryKey: ['agent-configuration'],
    queryFn: queries.agentConfiguration,
  });
  const measures = useQuery({
    queryKey: ['agent-measures'],
    queryFn: () => queries.measures({ page: 1, pageSize: 100 }),
  });
  const [inputMode, setInputMode] = useState<DaxPreviewRequest['inputMode']>('NATURAL_LANGUAGE');
  const [input, setInput] = useState('');
  const [selectedMeasureId, setSelectedMeasureId] = useState('');
  const [confirmedModel, setConfirmedModel] = useState(false);
  const preview = useMutation({ mutationFn: queries.previewDax });
  const selectedMeasure =
    measures.data?.items.find(({ id }) => id === selectedMeasureId) ?? measures.data?.items[0];
  const mode = agentInputModes.find(({ value }) => value === inputMode)!;

  function chooseMode(value: DaxPreviewRequest['inputMode']) {
    setInputMode(value);
    setInput('');
    preview.reset();
  }

  return (
    <div className="page agent-page">
      <PageHeader
        eyebrow="Create"
        title="Draft & Simulate"
        description="Test a KPI variation or paste DAX for a preview. The production model stays unchanged."
      />
      <QueryBoundary query={configuration}>
        {(config) => (
          <>
            <section className="panel agent-runtime-strip" aria-label="AI runtime status">
              <div>
                <span className="card-kicker">Optional drafting assistance</span>
                <strong>
                  AI provider {config.provider.state.replaceAll('_', ' ').toLocaleLowerCase()}
                </strong>
                <small>
                  {config.naturalLanguageAvailable
                    ? `${config.provider.model} is available for descriptive prompts.`
                    : 'Paste DAX remains available while AI connectivity is disabled or incomplete.'}
                </small>
              </div>
              <Link className="button-link" to="/connections">
                Manage AI connection <ArrowRightRegular />
              </Link>
            </section>

            <section className="panel agent-workbench">
              <div className="agent-workbench-heading">
                <div>
                  <span className="card-kicker">Preview and simulation</span>
                  <h2>Create a measure variant</h2>
                  <p>{mode.description}</p>
                </div>
                <LockClosedRegular aria-hidden />
              </div>
              <QueryBoundary query={measures}>
                {(measureData) => (
                  <form
                    onChange={() => preview.reset()}
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!selectedMeasure) return;
                      preview.mutate({
                        ...business.input,
                        inputMode,
                        input,
                        sourceMeasureId: selectedMeasure.id,
                        semanticModelId: selectedMeasure.semanticModelId,
                        confirmedModel,
                      });
                    }}
                  >
                    {business.fields}
                    <div className="agent-mode-switch" role="group" aria-label="DAX input mode">
                      {agentInputModes.map((option) => (
                        <button
                          type="button"
                          key={option.value}
                          className={inputMode === option.value ? 'active' : ''}
                          aria-pressed={inputMode === option.value}
                          onClick={() => chooseMode(option.value)}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                    <div className="agent-form-grid">
                      <label className="field">
                        <span>Source KPI / measure</span>
                        <select
                          value={selectedMeasure?.id ?? ''}
                          onChange={(event) => {
                            setSelectedMeasureId(event.target.value);
                            setConfirmedModel(false);
                            preview.reset();
                          }}
                        >
                          {measureData.items.map((measure) => (
                            <option key={measure.id} value={measure.id}>
                              {measure.name} · {measure.modelName ?? measure.semanticModelId}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="agent-model-context">
                        <span>Confirmed semantic context</span>
                        <strong>
                          {selectedMeasure?.modelName ?? selectedMeasure?.semanticModelId}
                        </strong>
                        <small>
                          Table {selectedMeasure?.tableName} · expression and in-model objects only
                        </small>
                      </div>
                    </div>
                    <label className="field agent-prompt-field">
                      <span>
                        {inputMode === 'DAX' ? 'DAX expression or query' : 'Describe the variant'}
                      </span>
                      <Textarea
                        resize="vertical"
                        rows={8}
                        value={input}
                        onChange={(_event, data) => setInput(data.value)}
                        placeholder={
                          inputMode === 'DAX'
                            ? 'Example: [Net Revenue] * 1.05'
                            : 'Example: Create a conservative Net Revenue scenario that applies a 5% downside adjustment.'
                        }
                      />
                    </label>
                    <label className="agent-confirmation">
                      <input
                        type="checkbox"
                        checked={confirmedModel}
                        onChange={(event) => setConfirmedModel(event.target.checked)}
                      />
                      <span>
                        I confirm this semantic model and understand the output is an ephemeral
                        draft, not a production model change.
                      </span>
                    </label>
                    {inputMode === 'NATURAL_LANGUAGE' && !config.naturalLanguageAvailable ? (
                      <div className="notice warning">
                        <InfoRegular />
                        <span>
                          Natural-language generation needs a configured server-side provider.
                          Switch to Paste DAX to continue without one.
                        </span>
                      </div>
                    ) : null}
                    <div className="workbench-actions">
                      <Button
                        type="submit"
                        appearance="primary"
                        icon={inputMode === 'DAX' ? <PlayRegular /> : <SparkleRegular />}
                        disabled={
                          !selectedMeasure ||
                          input.trim().length < 3 ||
                          !confirmedModel ||
                          preview.isPending
                        }
                      >
                        {preview.isPending
                          ? 'Preparing preview…'
                          : inputMode === 'DAX'
                            ? 'Validate and preview'
                            : 'Generate DAX and preview'}
                      </Button>
                    </div>
                  </form>
                )}
              </QueryBoundary>
              {preview.error ? <ErrorState error={preview.error} /> : null}
              {preview.data ? (
                <div className="agent-result" aria-live="polite">
                  <div className="agent-result-heading">
                    <div>
                      <span className="card-kicker">{preview.data.generatedBy} draft</span>
                      <h2>{preview.data.proposedName}</h2>
                    </div>
                    <StatusBadge
                      tone={preview.data.validation.state === 'FAILED' ? 'amber' : 'teal'}
                    >
                      Validation {preview.data.validation.state.toLocaleLowerCase()}
                    </StatusBadge>
                  </div>
                  <p>Experimental DAX · {preview.data.explanation}</p>
                  <DecisionPanel decision={preview.data.decision} />
                  <div className="agent-code-grid">
                    <div>
                      <strong>Measure expression</strong>
                      <pre>
                        <code>{preview.data.measureExpression}</code>
                      </pre>
                    </div>
                    <div>
                      <strong>Query-scoped DAX</strong>
                      <pre>
                        <code>{preview.data.daxQuery}</code>
                      </pre>
                    </div>
                  </div>
                  {preview.data.validation.issues
                    .filter((i) => i.message !== preview.data?.decision?.message)
                    .map((issue) => (
                      <div
                        className={`notice ${issue.severity === 'ERROR' ? 'error' : 'warning'}`}
                        key={`${issue.code}-${issue.message}`}
                      >
                        <WarningRegular />
                        <span>{issue.message}</span>
                      </div>
                    ))}
                  {preview.data.execution.rows.length ? (
                    <div className="agent-preview-table">
                      <strong>Illustrative preview</strong>
                      <table>
                        <thead>
                          <tr>
                            {preview.data.execution.columns.map((column) => (
                              <th key={column.name}>{column.name}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {preview.data.execution.rows.map((row) => (
                            <tr key={JSON.stringify(row)}>
                              {preview.data.execution.columns.map((column) => (
                                <td key={column.name}>{String(row[column.name] ?? '')}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                  {preview.data.provenance.warnings.map((warning) => (
                    <div className="notice warning" key={warning}>
                      <ShieldCheckmarkRegular />
                      <span>{warning}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          </>
        )}
      </QueryBoundary>
    </div>
  );
}

export function ReportDesignerPage() {
  const business = useKpiContext();
  const measures = useQuery({
    queryKey: ['report-designer-measures'],
    queryFn: () => queries.measures({ pageSize: 100 }),
  });
  const [semanticModelId, setSemanticModelId] = useState('');
  const [description, setDescription] = useState(
    'Create a comprehensive Gross Sales report by customer region.',
  );
  const [evidenceJson, setEvidenceJson] = useState('');
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [confirmedModel, setConfirmedModel] = useState(false);
  const [previewRequest, setPreviewRequest] = useState<ReportDesignRequest | null>(null);
  const preview = useMutation({ mutationFn: queries.previewReport });
  const pbir = useMutation({ mutationFn: queries.generatePbir });

  return (
    <div className="page report-designer-page">
      <PageHeader
        eyebrow="Create"
        title="Report Designer"
        description="Build a report from one approved KPI. Verify the business date and model before exporting a draft."
      />
      <QueryBoundary query={measures}>
        {(measureData) => {
          const models = [
            ...new Map(
              measureData.items.map((measure) => [
                measure.semanticModelId,
                {
                  id: measure.semanticModelId,
                  name: measure.modelName ?? measure.semanticModelId,
                  measureCount: measureData.items.filter(
                    ({ semanticModelId: candidateId }) => candidateId === measure.semanticModelId,
                  ).length,
                },
              ]),
            ).values(),
          ];
          const selectedModelId = semanticModelId || models[0]?.id || '';
          const measureNames = new Map(measureData.items.map(({ id, name }) => [id, name]));
          return (
            <section className="panel agent-workbench report-designer-workbench">
              <div className="agent-workbench-heading">
                <div>
                  <span className="card-kicker">Draft only</span>
                  <h2>Report brief</h2>
                  <p>
                    {staticDemo
                      ? 'Governed previews and PBIR downloads require the connected API.'
                      : 'Imported terms are suggestions. Only reviewed mappings can support a draft.'}
                  </p>
                </div>
                <SparkleRegular aria-hidden />
              </div>
              <form
                onChange={() => {
                  setPreviewRequest(null);
                  preview.reset();
                  pbir.reset();
                }}
                onSubmit={(event) => {
                  event.preventDefault();
                  let integrationEvidence: ReportDesignIntegrationEvidence | undefined;
                  if (evidenceJson.trim()) {
                    try {
                      const parsed = JSON.parse(evidenceJson) as unknown;
                      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                        throw new Error('Evidence must be a JSON object.');
                      }
                      integrationEvidence = parsed;
                    } catch (error) {
                      setEvidenceError(
                        error instanceof Error ? error.message : 'Evidence JSON is invalid.',
                      );
                      return;
                    }
                  }
                  setEvidenceError(null);
                  const input: ReportDesignRequest = {
                    ...business.input,
                    description,
                    semanticModelId: selectedModelId,
                    confirmedModel,
                    ...(integrationEvidence ? { integrationEvidence } : {}),
                  };
                  setPreviewRequest(input);
                  pbir.reset();
                  preview.mutate(input);
                }}
              >
                <div className="agent-form-grid report-designer-model-row">
                  <label className="field">
                    <span>Semantic model</span>
                    <select
                      value={selectedModelId}
                      onChange={(event) => {
                        setSemanticModelId(event.target.value);
                        setConfirmedModel(false);
                        setPreviewRequest(null);
                        preview.reset();
                        pbir.reset();
                      }}
                    >
                      {models.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.name} · {model.measureCount} available measures
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="agent-model-context">
                    <span>Available fields</span>
                    <strong>Existing measures and dimensions only</strong>
                    <small>Draft blueprint · no report publication or semantic-model write</small>
                  </div>
                </div>
                {business.fields}
                <label className="field agent-prompt-field report-description-field">
                  <span>Describe the dashboard or report</span>
                  <Textarea
                    resize="vertical"
                    rows={7}
                    value={description}
                    onChange={(_event, data) => setDescription(data.value)}
                    placeholder="Example: Show Gross Sales by shipment destination."
                  />
                </label>
                <details className="integration-evidence-input">
                  <summary>Attach upstream optimization evidence (optional)</summary>
                  <p>
                    Paste one JSON object with optional <code>pbiAudit</code>,{' '}
                    <code>schemaDrift</code>, and <code>ontology</code> fields. Native snake_case
                    drift fields are normalized by the API.
                  </p>
                  <label className="field">
                    <span>Integration evidence JSON</span>
                    <Textarea
                      resize="vertical"
                      rows={8}
                      value={evidenceJson}
                      onChange={(_event, data) => setEvidenceJson(data.value)}
                      placeholder={'{"pbiAudit": [], "schemaDrift": [], "ontology": { ... }}'}
                    />
                  </label>
                </details>
                {evidenceError ? (
                  <div className="notice error">
                    <WarningRegular />
                    <span>{evidenceError}</span>
                  </div>
                ) : null}
                <label className="agent-confirmation">
                  <input
                    type="checkbox"
                    checked={confirmedModel}
                    onChange={(event) => setConfirmedModel(event.target.checked)}
                  />
                  <span>
                    I confirm this semantic model and understand the result is a draft blueprint and
                    PBIP project that require Power BI Desktop review before publication.
                  </span>
                </label>
                <div className="workbench-actions">
                  <Button
                    type="submit"
                    appearance="primary"
                    icon={<SparkleRegular />}
                    disabled={
                      staticDemo ||
                      !selectedModelId ||
                      description.trim().length < 10 ||
                      !confirmedModel ||
                      preview.isPending
                    }
                  >
                    {preview.isPending ? 'Optimizing blueprint…' : 'Generate report blueprint'}
                  </Button>
                </div>
              </form>
              {preview.error ? <ErrorState error={preview.error} /> : null}
              {preview.data ? (
                <div className="agent-result report-plan-result" aria-live="polite">
                  <div className="agent-result-heading">
                    <div>
                      <span className="card-kicker">Optimized draft blueprint</span>
                      <h2>{preview.data.title}</h2>
                    </div>
                    <div className="report-plan-badges">
                      <StatusBadge
                        tone={preview.data.validation.state === 'BLOCKED' ? 'amber' : 'teal'}
                      >
                        {preview.data.validation.state.toLocaleLowerCase()}
                      </StatusBadge>
                      <StatusBadge>{preview.data.optimization.score}/100 optimized</StatusBadge>
                    </div>
                  </div>
                  <p>{preview.data.objective}</p>
                  <DecisionPanel decision={preview.data.decision} />
                  {preview.data.validation.issues
                    .filter((i) => i.message !== preview.data?.decision?.message)
                    .map((issue) => (
                      <div
                        className={`notice ${issue.severity === 'ERROR' ? 'error' : 'warning'}`}
                        key={`${issue.code}-${issue.message}`}
                      >
                        <WarningRegular />
                        <span>{issue.message}</span>
                      </div>
                    ))}
                  <div className="report-plan-grid">
                    {preview.data.pages.map((page) => (
                      <article className="report-page-card" key={page.id}>
                        <div>
                          <span className="card-kicker">Report page</span>
                          <h3>{page.name}</h3>
                          <p>{page.purpose}</p>
                        </div>
                        <div className="report-visual-list">
                          {page.visuals.map((visual) => (
                            <div className="report-visual-row" key={visual.id}>
                              <GridRegular aria-hidden />
                              <div>
                                <strong>{visual.title}</strong>
                                <span>{visual.type.replaceAll('_', ' ').toLocaleLowerCase()}</span>
                                <small>
                                  {visual.measureIds
                                    .map((id) => measureNames.get(id) ?? id)
                                    .join(' · ')}
                                </small>
                              </div>
                            </div>
                          ))}
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className="report-plan-footer">
                    <div>
                      <strong>Evidence used</strong>
                      <span>
                        {preview.data.evidence.providers
                          .map((provider) => provider.replaceAll('_', ' '))
                          .join(' · ')}
                      </span>
                    </div>
                    <div>
                      <strong>Publication boundary</strong>
                      <span>Draft only · Desktop review required · no report published</span>
                    </div>
                  </div>
                  {pbir.error ? <ErrorState error={pbir.error} /> : null}
                  {pbir.data ? (
                    <div className="notice success report-artifact-validation">
                      <CheckmarkCircleRegular />
                      <span>
                        PBIP archive validated · official schema validation{' '}
                        {pbir.data.validation.officialSchemas.toLowerCase()} · SHA-256{' '}
                        {pbir.data.sha256.slice(0, 12)}… · no model write or report publication
                        performed
                      </span>
                    </div>
                  ) : null}
                  <div className="workbench-actions report-plan-actions">
                    <Button
                      appearance="primary"
                      icon={<ArrowExportRegular />}
                      disabled={
                        !previewRequest ||
                        !preview.data.previewRevision ||
                        preview.data.validation.state === 'BLOCKED' ||
                        pbir.isPending
                      }
                      onClick={() => {
                        if (!previewRequest || !preview.data?.previewRevision) return;
                        pbir.mutate(
                          { ...previewRequest, previewRevision: preview.data.previewRevision },
                          {
                            onSuccess: (artifact) => {
                              const binary = atob(artifact.base64);
                              const buffer = new ArrayBuffer(binary.length);
                              const bytes = new Uint8Array(buffer);
                              for (let index = 0; index < binary.length; index += 1)
                                bytes[index] = binary.charCodeAt(index);
                              const url = URL.createObjectURL(
                                new Blob([buffer], { type: artifact.mediaType }),
                              );
                              const link = document.createElement('a');
                              link.href = url;
                              link.download = artifact.fileName;
                              link.click();
                              URL.revokeObjectURL(url);
                            },
                          },
                        );
                      }}
                    >
                      {pbir.isPending ? 'Validating PBIP…' : 'Download validated PBIP project'}
                    </Button>
                    <Button
                      appearance="secondary"
                      disabled={preview.data.validation.state === 'BLOCKED'}
                      icon={<ArrowExportRegular />}
                      onClick={() => {
                        const payload = JSON.stringify(preview.data, null, 2);
                        const url = URL.createObjectURL(
                          new Blob([payload], { type: 'application/json' }),
                        );
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = `${preview.data.title
                          .toLocaleLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, '')
                          .slice(0, 80)}.metricgraph-report-plan.json`;
                        link.click();
                        URL.revokeObjectURL(url);
                      }}
                    >
                      Download blueprint JSON
                    </Button>
                  </div>
                </div>
              ) : null}
            </section>
          );
        }}
      </QueryBoundary>
    </div>
  );
}

export function GovernancePage() {
  const governance = useQuery({ queryKey: ['governance'], queryFn: queries.governance });
  return (
    <div className="page">
      <PageHeader
        eyebrow="Workspace"
        title="Governance Health"
        description="Check how each score is calculated and which actions will improve it."
      />
      <QueryBoundary query={governance}>
        {(data) => {
          return (
            <>
              <section className="governance-hero panel">
                <div className="estate-score">
                  <svg viewBox="0 0 140 140">
                    <circle cx="70" cy="70" r="57" />
                    <circle
                      className="progress"
                      cx="70"
                      cy="70"
                      r="57"
                      pathLength="100"
                      strokeDasharray={`${data.overallScore} 100`}
                    />
                  </svg>
                  <div>
                    <strong>{data.overallScore}</strong>
                    <span>Estate health</span>
                  </div>
                </div>
                <div>
                  <h2>Current registry control coverage</h2>
                  <p>
                    This score is calculated from current governed definitions, owners, validated
                    mappings, observed report evidence, and sandbox expiry state.
                  </p>
                  <div className="maturity-callout">
                    <span>
                      Fabric governance maturity {data.maturity.level} · {data.maturity.label}
                    </span>
                    <p>{data.maturity.narrative}</p>
                  </div>
                </div>
              </section>
              {data.priorityActions.length ? (
                <section className="panel governance-action-plan">
                  <SectionTitle
                    title="Priority action plan"
                    action={<StatusBadge tone="warning">Next 3 controls</StatusBadge>}
                  />
                  <div className="action-plan-grid">
                    {data.priorityActions.map((action) => (
                      <article key={action.key}>
                        <div>
                          <span>Target maturity {action.targetMaturityLevel}</span>
                          <strong>{action.title}</strong>
                        </div>
                        <p>{action.impact}</p>
                        <small>
                          Gap: <b>{action.gap}</b> record{action.gap === 1 ? '' : 's'} · current{' '}
                          <b>{action.score}%</b>
                        </small>
                        <Link className="text-link" to={action.route}>
                          {action.nextStep} <ArrowRightRegular />
                        </Link>
                      </article>
                    ))}
                  </div>
                </section>
              ) : null}
              <section className="score-grid">
                {data.scores.map((score) => (
                  <article key={score.key} className="panel score-card">
                    <div>
                      <span>{score.label}</span>
                      <strong>{score.score}%</strong>
                    </div>
                    <ProgressBar
                      aria-label={score.label}
                      value={score.score / 100}
                      color={score.score < 60 ? 'warning' : 'brand'}
                    />
                    <p>
                      <b>{score.numerator}</b> of <b>{score.denominator}</b> eligible records meet
                      the control.
                    </p>
                  </article>
                ))}
              </section>
            </>
          );
        }}
      </QueryBoundary>
    </div>
  );
}

export function ConnectionsPage() {
  const capabilities = useQuery({ queryKey: ['capabilities'], queryFn: queries.capabilities });
  const agentConfiguration = useQuery({
    queryKey: ['agent-configuration'],
    queryFn: queries.agentConfiguration,
  });
  const [workspaceText, setWorkspaceText] = useState(
    'Corporate Finance\nExecutive Analytics\nRegional Sales',
  );
  const [resolved, setResolved] = useState<ResolutionView[]>([]);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [preflight, setPreflight] = useState<Awaited<ReturnType<typeof queries.preflight>> | null>(
    null,
  );
  const [scanJob, setScanJob] = useState<ScanJob | null>(null);
  const resolveMutation = useMutation({
    mutationFn: queries.resolve,
    onSuccess: ({ items }) => {
      setResolved(items);
      setPreflight(null);
      setChosen(
        Object.fromEntries(
          items
            .filter((item) => item.workspaceId)
            .map((item) => [item.inputName, item.workspaceId!]),
        ),
      );
    },
  });
  const selectedIds = resolved
    .map((item) => chosen[item.inputName] ?? item.workspaceId)
    .filter((id): id is string => Boolean(id));
  const preflightMutation = useMutation({ mutationFn: queries.preflight, onSuccess: setPreflight });
  const createMutation = useMutation({
    mutationFn: async () => {
      const created = await queries.createScope({
        name: 'Enterprise KPI scope',
        tenantId: 'synthetic-tenant',
        workspaceIds: selectedIds,
        inputNames: resolved
          .filter((item) => selectedIds.includes(chosen[item.inputName] ?? item.workspaceId ?? ''))
          .map((item) => item.inputName),
        externalDependencyPolicy: 'PROMPT_TO_EXPAND',
      });
      return queries.startScan(created.item.id);
    },
    onSuccess: ({ item }) => setScanJob(item),
  });
  const scan = useQuery({
    queryKey: ['scan', scanJob?.id],
    queryFn: () => queries.scan(scanJob!.id),
    enabled: Boolean(
      scanJob &&
      !['COMPLETED', 'COMPLETED_WITH_GAPS', 'FAILED', 'CANCELLED'].includes(scanJob.status),
    ),
    refetchInterval: (query) => {
      const status = query.state.data?.item.status;
      return status && ['COMPLETED', 'COMPLETED_WITH_GAPS', 'FAILED', 'CANCELLED'].includes(status)
        ? false
        : 700;
    },
  });
  const currentScan = scan.data?.item ?? scanJob;
  return (
    <div className="page">
      <PageHeader
        eyebrow="Manage"
        title="Connections"
        description="Check Fabric metadata access, semantic queries and optional AI connections."
      />
      <section className="connection-section-heading">
        <span className="card-kicker">Data estate</span>
        <h2>Microsoft Fabric</h2>
        <p>Resolve the governed workspace scope and inspect read-only capability coverage.</p>
      </section>
      <QueryBoundary query={capabilities}>
        {(data) => (
          <div className="connection-layout">
            <section className="panel setup-panel">
              <div className="step-heading">
                <span>1</span>
                <div>
                  <h2>Choose Fabric workspaces</h2>
                  <p>
                    Enter one workspace display name per line. Stable IDs become the durable
                    boundary after resolution.
                  </p>
                </div>
              </div>
              <label className="field">
                <span>Workspace names</span>
                <Textarea
                  rows={6}
                  value={workspaceText}
                  onChange={(_, value) => setWorkspaceText(value.value)}
                />
              </label>
              <div className="scope-note">
                <LockClosedRegular />
                <span>
                  <strong>Read-only by design.</strong> Meridian inventories metadata, evidence, and
                  lineage. It does not copy report data or write to semantic models.
                </span>
              </div>
              <Button
                appearance="primary"
                icon={<DatabaseSearchRegular />}
                disabled={resolveMutation.isPending}
                onClick={() =>
                  resolveMutation.mutate(
                    workspaceText
                      .split('\n')
                      .map((name) => name.trim())
                      .filter(Boolean),
                  )
                }
              >
                {resolveMutation.isPending ? 'Resolving…' : 'Resolve and check access'}
              </Button>
              {resolveMutation.error ? <ErrorState error={resolveMutation.error} /> : null}
            </section>
            <aside className="panel capability-panel">
              <div className="provider-heading">
                <span className="provider-mark">F</span>
                <div>
                  <strong>Microsoft Fabric</strong>
                  <small>{data.provider} provider · current runtime</small>
                </div>
                <CoverageBadge state={data.liveTenantValidated ? 'COMPLETE' : 'PARTIAL'} />
              </div>
              <div className="capability-list">
                {data.capabilities.slice(0, 5).map((capability) => (
                  <div key={capability.capability}>
                    <span
                      className={
                        capability.state === 'AVAILABLE' ? 'cap-icon ready' : 'cap-icon partial'
                      }
                    >
                      {capability.state === 'AVAILABLE' ? (
                        <CheckmarkCircleRegular />
                      ) : (
                        <WarningRegular />
                      )}
                    </span>
                    <span>
                      <strong>{capability.capability.replaceAll('_', ' ')}</strong>
                      <small>
                        {capability.identityClass.replaceAll('_', ' ').toLowerCase()} ·{' '}
                        {capability.limitation ?? 'Available in the active provider.'}
                      </small>
                    </span>
                  </div>
                ))}
              </div>
              <div
                className="trust-plane-list"
                role="group"
                aria-label="Operation identity boundaries"
              >
                <strong>Operation identities</strong>
                {data.identityPolicies.map((policy) => (
                  <div key={policy.trustPlane}>
                    <span>{policy.trustPlane.replaceAll('_', ' ')}</span>
                    <small>
                      {policy.allowedIdentityClasses
                        .map((identity) => identity.replaceAll('_', ' ').toLowerCase())
                        .join(', ')}
                      {policy.interactiveUserRequired ? ' · delegated user required' : ''}
                      {!policy.enabled ? ' · disabled' : ''}
                    </small>
                  </div>
                ))}
              </div>
              <p className="coverage-note">
                <InfoRegular /> Synthetic provider proves the complete workflow locally. Live tenant
                validation is pending credentials and tenant consent.
              </p>
            </aside>
          </div>
        )}
      </QueryBoundary>
      {resolved.length ? (
        <section className="panel resolution-panel">
          <div className="step-heading">
            <span>2</span>
            <div>
              <h2>Confirm resolved workspace IDs</h2>
              <p>
                Ambiguous names require an explicit choice. Renames will not silently change this
                scope.
              </p>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Input name</th>
                  <th>Resolution</th>
                  <th>Stable workspace ID</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {resolved.map((item) => (
                  <tr key={item.inputName}>
                    <td>
                      <strong>{item.inputName}</strong>
                    </td>
                    <td>
                      {item.status === 'AMBIGUOUS' ? (
                        <select
                          aria-label={`Select ${item.inputName} workspace`}
                          value={chosen[item.inputName] ?? ''}
                          onChange={(event) =>
                            setChosen((value) => ({
                              ...value,
                              [item.inputName]: event.target.value,
                            }))
                          }
                        >
                          <option value="">Choose exact workspace…</option>
                          {item.candidates.map((candidate) => (
                            <option key={candidate.workspaceId} value={candidate.workspaceId}>
                              {candidate.displayName} · …{candidate.workspaceId.slice(-4)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        item.displayName
                      )}
                    </td>
                    <td>
                      <code>{chosen[item.inputName] ?? item.workspaceId ?? 'Not resolved'}</code>
                    </td>
                    <td>
                      <StatusBadge
                        tone={
                          item.status === 'MATCHED'
                            ? 'success'
                            : item.status === 'AMBIGUOUS'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {item.status}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="resolution-actions">
            <span>
              {selectedIds.length} of {resolved.length} selected
            </span>
            <Button
              appearance="primary"
              disabled={selectedIds.length !== resolved.length || preflightMutation.isPending}
              onClick={() => preflightMutation.mutate(selectedIds)}
            >
              {preflightMutation.isPending ? 'Checking…' : 'Run capability preflight'}
            </Button>
          </div>
        </section>
      ) : null}
      {preflight ? (
        <section className="panel preflight-panel">
          <div className="step-heading">
            <span>3</span>
            <div>
              <h2>Review expected scan coverage</h2>
              <p>
                Proceed with explicit limitations; incomplete visual evidence remains visible
                throughout classification.
              </p>
            </div>
          </div>
          <section className="metric-grid compact">
            <MetricCard
              label="Workspaces"
              value={preflight.counts.workspaces}
              meta="Resolved root scope"
            />
            <MetricCard
              label="Semantic models"
              value={preflight.counts.semanticModels}
              meta="Metadata inventory"
              tone="blue"
            />
            <MetricCard
              label="Reports"
              value={preflight.counts.reports}
              meta={`${preflight.counts.visualUsageReports} with visual usage`}
              tone="amber"
            />
          </section>
          <div className="preflight-actions">
            <div>
              <CoverageBadge
                state={
                  preflight.counts.accessibleReports === preflight.counts.reports
                    ? 'COMPLETE'
                    : 'PARTIAL'
                }
              />
              <span>
                {preflight.counts.accessibleReports} of {preflight.counts.reports} reports
                accessible
              </span>
            </div>
            <Button
              appearance="primary"
              icon={<PlayRegular />}
              disabled={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? 'Creating scope…' : 'Start initial scan'}
            </Button>
          </div>
        </section>
      ) : null}
      {currentScan ? (
        <section className="panel scan-panel" aria-live="polite">
          <div className="scan-header">
            <div className="scan-spinner">
              <ArrowSyncRegular />
            </div>
            <div>
              <span className="card-kicker">Asynchronous scan · safe to leave</span>
              <h2>{currentScan.stage.replaceAll('_', ' ').toLowerCase()}</h2>
              <p>
                {currentScan.status === 'COMPLETED_WITH_GAPS'
                  ? 'Discovery completed with explicit coverage limitations.'
                  : 'Meridian is projecting evidence into the registry and graph.'}
              </p>
            </div>
            <strong>{currentScan.progress}%</strong>
          </div>
          <ProgressBar aria-label="Scan progress" value={currentScan.progress / 100} />
          <div className="scan-stages">
            {[
              'Scope',
              'Inventory',
              'Semantic metadata',
              'Visual usage',
              'Graph',
              'Classify',
              'Review cases',
            ].map((stage, index) => (
              <span key={stage} className={currentScan.progress >= (index + 1) * 13 ? 'done' : ''}>
                {currentScan.progress >= (index + 1) * 13 ? <CheckmarkCircleRegular /> : <i />}
                {stage}
              </span>
            ))}
          </div>
        </section>
      ) : null}
      <section className="connection-section-heading ai-connection-heading">
        <span className="card-kicker">Drafting infrastructure</span>
        <h2>AI model</h2>
        <p>Configure the optional model connection separately from KPI drafting and simulation.</p>
      </section>
      <QueryBoundary query={agentConfiguration}>
        {(config) => <AgentConnectionDetails config={config} />}
      </QueryBoundary>
    </div>
  );
}

export function SettingsPage() {
  return (
    <div className="page">
      <PageHeader
        eyebrow="Manage"
        title="Settings"
        description="Check the decision rules and accessibility preferences in this workspace."
      />
      <div className="settings-layout">
        <section className="panel settings-panel">
          <SectionTitle title="Workspace policies" />
          <div className="settings-row">
            <div>
              <strong>Require rationale for every decision</strong>
              <p>Review and approval actions cannot be recorded without an explanatory reason.</p>
            </div>
            <StatusBadge tone="success">Enforced</StatusBadge>
          </div>
          <div className="settings-row">
            <div>
              <strong>Overlapping definitions</strong>
              <p>
                Withhold a recommendation when two equally ranked variants apply to the same date.
              </p>
            </div>
            <StatusBadge tone="success">Fail closed</StatusBadge>
          </div>
          <div className="settings-row">
            <div>
              <strong>Motion preferences</strong>
              <p>Graph transitions follow the reduced motion setting on your device.</p>
            </div>
            <StatusBadge>System preference</StatusBadge>
          </div>
        </section>
      </div>
    </div>
  );
}
