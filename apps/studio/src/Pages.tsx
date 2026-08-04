import {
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
  TableRegular,
  WarningRegular,
} from '@fluentui/react-icons';
import { Button, ProgressBar, Tab, TabList, Textarea } from '@fluentui/react-components';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { Link, useParams, useSearchParams } from './router.js';
import type { KPIConcept, ScanJob } from '@metricgraph/contracts';
import { queries, type MeasureView, type ResolutionView, type ReviewCaseView } from './api.js';
import {
  CoverageBadge,
  EmptyState,
  ErrorState,
  ExplanationPath,
  LoadingState,
  MetricCard,
  PageHeader,
  SectionTitle,
  StatusBadge,
} from './components.js';

const GraphCanvas = lazy(async () => {
  const module = await import('./GraphCanvas.js');
  return { default: module.GraphCanvas };
});

function QueryBoundary<T>({
  query,
  children,
}: {
  query: { data: T; error: Error | null; isLoading: boolean };
  children: (data: NonNullable<T>) => React.ReactNode;
}) {
  if (query.isLoading) return <LoadingState />;
  if (query.error) return <ErrorState error={query.error} />;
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
  }).format(new Date(value));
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

export function OverviewPage() {
  const overview = useQuery({ queryKey: ['overview'], queryFn: queries.overview });
  return (
    <div className="page">
      <PageHeader
        eyebrow="Enterprise KPI scope"
        title="Good morning. Here’s what needs attention."
        description="A governed view of definitions, implementations, evidence, and change across your KPI estate."
        actions={
          <Link className="button-link primary" to="/reviews">
            <SparkleRegular />
            Review priority work
          </Link>
        }
      />
      <QueryBoundary query={overview}>
        {(data) => (
          <>
            <section className="metric-grid" aria-label="Estate summary">
              <MetricCard
                label="Governed KPIs"
                value={data.estate.kpis}
                meta="Governed business definitions"
              />
              <MetricCard
                label="Observed measures"
                value={data.estate.measures}
                meta={`Across ${data.estate.semanticModels} semantic models · ${data.estate.dimensions ?? 0} dimensions`}
                tone="blue"
              />
              <MetricCard
                label="Reports in scope"
                value={data.estate.reports}
                meta={`${Math.round(data.coverage.visualUsage * 100)}% visual evidence · ${data.estate.orphanedReports ?? 0} unlinked`}
                tone="amber"
              />
              <MetricCard
                label="Review work"
                value={data.attention.pendingReviews}
                meta={`${data.attention.conflicts} conflicts · ${data.attention.placeholders ?? 0} placeholders`}
                tone="violet"
              />
            </section>
            <div className="overview-layout">
              <section className="panel attention-panel">
                <SectionTitle
                  title="Priority attention"
                  action={
                    <Link className="text-link" to="/reviews">
                      Open review queue <ArrowRightRegular />
                    </Link>
                  }
                />
                <div className="attention-list">
                  <Link to="/reviews" className="attention-row critical">
                    <span className="attention-icon">
                      <WarningRegular />
                    </span>
                    <span>
                      <strong>{data.attention.conflicts} conflicting implementations</strong>
                      <small>Same KPI identity, materially different logic</small>
                    </span>
                    <StatusBadge tone="danger">High impact</StatusBadge>
                    <ChevronRightRegular />
                  </Link>
                  <Link to="/sandbox" className="attention-row warning">
                    <span className="attention-icon">
                      <ClockRegular />
                    </span>
                    <span>
                      <strong>{data.attention.expiringSandbox} sandbox metric expiring</strong>
                      <small>Decision required before its review date</small>
                    </span>
                    <StatusBadge tone="warning">Due soon</StatusBadge>
                    <ChevronRightRegular />
                  </Link>
                  <Link to="/connections" className="attention-row info">
                    <span className="attention-icon">
                      <DatabaseSearchRegular />
                    </span>
                    <span>
                      <strong>{data.attention.coverageGaps} evidence coverage gaps</strong>
                      <small>Definitions unavailable for restricted reports</small>
                    </span>
                    <StatusBadge tone="info">Partial</StatusBadge>
                    <ChevronRightRegular />
                  </Link>
                </div>
              </section>
              <section className="panel coverage-panel">
                <SectionTitle
                  title="Evidence coverage"
                  action={<CoverageBadge state="PARTIAL" />}
                />
                <div className="coverage-score">
                  <div>
                    <strong>{Math.round(data.coverage.visualUsage * 100)}%</strong>
                    <span>visual usage</span>
                  </div>
                  <svg viewBox="0 0 120 120" aria-hidden>
                    <circle cx="60" cy="60" r="49" />
                    <circle
                      className="progress"
                      cx="60"
                      cy="60"
                      r="49"
                      pathLength="100"
                      strokeDasharray={`${data.coverage.visualUsage * 100} 100`}
                    />
                  </svg>
                </div>
                <div className="coverage-bars">
                  {[
                    ['Estate inventory', data.coverage.inventory],
                    ['Semantic metadata', data.coverage.semanticMetadata],
                    ['Dependencies', data.coverage.dependency],
                  ].map(([label, value]) => (
                    <div key={String(label)}>
                      <span>{label}</span>
                      <b>{Math.round(Number(value) * 100)}%</b>
                      <i>
                        <em style={{ width: `${Number(value) * 100}%` }} />
                      </i>
                    </div>
                  ))}
                </div>
                <p className="coverage-note">
                  <InfoRegular /> Missing visual evidence never becomes evidence that a measure is
                  not a KPI.
                </p>
              </section>
            </div>
            <section className="panel activity-panel">
              <SectionTitle title="Recent governed activity" />
              <div className="activity-grid">
                {data.recentActivity.slice(0, 4).map((event) => (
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
            </section>
          </>
        )}
      </QueryBoundary>
    </div>
  );
}

function KpiCard({ concept }: { concept: KPIConcept }) {
  const definition =
    concept.name === 'Net Revenue'
      ? 'Recognized sales after returns, discounts, and approved allowances.'
      : concept.name === 'Gross Margin %'
        ? 'Gross profit as a share of recognized net revenue.'
        : 'Customers retained from the eligible starting cohort.';
  return (
    <Link to={`/catalog/${concept.id}`} className="kpi-card">
      <div className="kpi-card-top">
        <span className={`domain-icon ${concept.domain.toLowerCase()}`}>
          {concept.domain.slice(0, 1)}
        </span>
        <div>
          <StatusBadge tone="success">{concept.lifecycle}</StatusBadge>
          <StatusBadge>{concept.criticality}</StatusBadge>
        </div>
      </div>
      <h3>{concept.name}</h3>
      <p>{definition}</p>
      <div className="kpi-meta">
        <span>
          <ShieldCheckmarkRegular /> {concept.domain}
        </span>
        <span>Owner · {concept.ownerId.replace('owner-', '').replaceAll('-', ' ')}</span>
      </div>
      <div className="kpi-health">
        <span>Governance state</span>
        <strong>{concept.lifecycle.replaceAll('_', ' ')}</strong>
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
    `${item.name} ${item.aliases.join(' ')} ${item.domain}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <div className="page">
      <PageHeader
        eyebrow="Trusted business definitions"
        title="KPI Catalog"
        description="Find the approved definition, owner, active context, and conforming implementations to use."
      />
      <div className="catalog-toolbar">
        <label className="inline-search">
          <SearchRegular />
          <input
            value={query}
            onChange={(event) => setParams(event.target.value ? { q: event.target.value } : {})}
            placeholder="Search by KPI, alias, owner, or domain"
          />
        </label>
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

export function MeasuresPage() {
  const [page, setPage] = useState(1);
  const [draftQuery, setDraftQuery] = useState('');
  const [query, setQuery] = useState('');
  const [classification, setClassification] = useState('');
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
        eyebrow="Observed technical estate"
        title="Measures"
        description="Inspect every observed measure, its explainable classification, usage evidence, dependencies, and coverage. A KPI candidate is not a governed KPI."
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
        <div className="view-switch" aria-label="Measures view">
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
                            <strong>{item.usageCount ?? 0} visuals</strong>
                            <span className="cell-sub">{item.reportCount ?? 0} reports</span>
                          </td>
                          <td>
                            {(item.inboundDependencyCount ?? 0) +
                              (item.outboundDependencyCount ?? 0)}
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
        eyebrow="Enterprise metadata search"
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

export function KpiRecordPage() {
  const { id = '' } = useParams();
  const record = useQuery({ queryKey: ['kpi', id], queryFn: () => queries.kpi(id) });
  const [tab, setTab] = useState('summary');
  return (
    <div className="page">
      <QueryBoundary query={record}>
        {(data) => {
          const version = data.versions[0];
          const validationScore = data.implementationBindings.length
            ? Math.round(
                (data.implementationBindings.filter(({ validationState }) =>
                  ['PASSED', 'WARNING'].includes(validationState),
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
              <TabList
                selectedValue={tab}
                onTabSelect={(_, value) => setTab(String(value.value))}
                className="record-tabs"
              >
                <Tab value="summary">Summary</Tab>
                <Tab value="business">Business</Tab>
                <Tab value="technical">Technical</Tab>
                <Tab value="implementations">Implementations</Tab>
                <Tab value="variants">Variants & projections</Tab>
                <Tab value="impact">Impact</Tab>
                <Tab value="validation">Validation</Tab>
                <Tab value="history">History</Tab>
              </TabList>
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
                        <strong>{version ? formatDate(version.validFrom) : '—'} → current</strong>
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

export function ReviewPage() {
  const [page, setPage] = useState(1);
  const [triage, setTriage] = useState<ReviewCaseView['triageType']>('CONFLICTING');
  const reviews = useQuery({
    queryKey: ['reviews', page, triage],
    queryFn: () => queries.reviews({ page, pageSize: 25, triage }),
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    reviews.data?.items.find((item) => item.id === selectedId) ??
    reviews.data?.items.find((item) => item.decision === 'PENDING') ??
    reviews.data?.items[0];
  return (
    <div className="page review-page">
      <PageHeader
        eyebrow="Decision workspace"
        title="Review Queue"
        description="Resolve duplicate identities, material logic conflicts, and unmapped high-use measures with evidence in view."
      />
      <div className="triage-tabs" role="tablist" aria-label="Review queue type">
        {(['CONFLICTING', 'DUPLICATE', 'PLACEHOLDER'] as const).map((value) => (
          <button
            key={value}
            role="tab"
            aria-selected={triage === value}
            className={triage === value ? 'active' : ''}
            onClick={() => {
              setSelectedId(null);
              setPage(1);
              setTriage(value);
            }}
          >
            {value.toLocaleLowerCase()}
          </button>
        ))}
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
                    onClick={() => setSelectedId(item.id)}
                  >
                    <span
                      className={`case-mark ${item.type.includes('DIFFERENT_FORMULA') ? 'danger' : 'warning'}`}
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
                    setSelectedId(null);
                    setPage(next);
                  }}
                />
              </section>
              {selected ? <ReviewWorkbench item={selected} /> : null}
            </div>
          ) : (
            <EmptyState
              title="Review queue is clear"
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
  const [reason, setReason] = useState(
    'Reviewed the source expression, classification, coverage, and available dependency evidence.',
  );
  const decision = useMutation({
    mutationFn: (verdict: 'APPROVED' | 'REJECTED') =>
      queries.decideReview(item.id, reason, verdict),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['reviews'] }),
  });
  return (
    <section className="panel workbench">
      <div className="workbench-head">
        <div>
          <span className="card-kicker">{item.type.replaceAll('_', ' ')}</span>
          <h2>Compare the claimed KPI identity</h2>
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
      <div className="evidence-strip">
        <InfoRegular />
        <div>
          <strong>Why MetricGraph raised this case</strong>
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
          disabled={decision.isPending || item.decision !== 'PENDING'}
          onClick={() => decision.mutate('APPROVED')}
        >
          {decision.isPending
            ? 'Recording…'
            : item.decision !== 'PENDING'
              ? 'Decision recorded'
              : item.triageType === 'PLACEHOLDER'
                ? 'Acknowledge placeholder'
                : 'Confirm exact implementation'}
        </Button>
      </div>
      {decision.isSuccess ? (
        <div className="notice success">
          <CheckmarkCircleRegular />
          <span>Decision recorded with actor, rationale, and audit timestamp.</span>
        </div>
      ) : null}
    </section>
  );
}

export function GraphPage() {
  const [params] = useSearchParams();
  const initialFocus = params.get('focus') ?? 'graph-kpi-net-revenue';
  const [lens, setLens] = useState('BUSINESS');
  const [depth, setDepth] = useState(2);
  const [direction, setDirection] = useState<'UPSTREAM' | 'DOWNSTREAM' | 'BOTH'>('BOTH');
  const [mode, setMode] = useState<'2d' | '3d' | 'table'>('2d');
  const [focusId, setFocusId] = useState(initialFocus);
  const [selectedId, setSelectedId] = useState(initialFocus);
  const [rendererKey, setRendererKey] = useState(0);
  const graph = useQuery({
    queryKey: ['graph', focusId, lens, depth, direction],
    queryFn: () => queries.graph(focusId, lens, depth, direction),
  });
  const selected = graph.data?.nodes.find((node) => node.id === selectedId) ?? graph.data?.nodes[0];
  const lensDescriptions: Record<string, string> = {
    BUSINESS:
      'Governed family, business context, variants, projections, and primary implementation.',
    DEPENDENCIES: 'Formula components and directional technical dependencies.',
    USAGE_IMPACT: 'Reports and consumers that may be affected by a definition change.',
    RECONCILIATION: 'Similar, duplicate, and materially conflicting implementations.',
    SANDBOX: 'Temporary definitions, derivation, expiry, and promotion paths.',
  };
  return (
    <div className="page graph-page">
      <PageHeader
        eyebrow="Focused relationship intelligence"
        title="Graph Explorer"
        description="Explain a KPI’s governed meaning, implementation evidence, dependencies, and downstream use without opening the whole estate."
      />
      <section className="graph-toolbar panel">
        <div className="lens-tabs" role="tablist" aria-label="Graph lens">
          {Object.keys(lensDescriptions).map((value) => (
            <button
              key={value}
              role="tab"
              aria-selected={lens === value}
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
          <div className="mode-switch">
            <button className={mode === '2d' ? 'active' : ''} onClick={() => setMode('2d')}>
              2D
            </button>
            <button className={mode === '3d' ? 'active' : ''} onClick={() => setMode('3d')}>
              3D
            </button>
            <button className={mode === 'table' ? 'active' : ''} onClick={() => setMode('table')}>
              <TableRegular /> Table
            </button>
          </div>
        </div>
      </section>
      <div className="graph-caption">
        <InfoRegular />
        <span>
          <strong>{lens.replaceAll('_', ' ')} lens.</strong> {lensDescriptions[lens]}
        </span>
      </div>
      <div className="graph-command-bar" aria-label="Graph navigation commands">
        <Button size="small" onClick={() => setRendererKey((value) => value + 1)}>
          Fit graph
        </Button>
        <Button
          size="small"
          onClick={() => {
            setFocusId(initialFocus);
            setSelectedId(initialFocus);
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
        <Button size="small" disabled={!selectedId} onClick={() => setSelectedId('')}>
          Clear selection
        </Button>
      </div>
      <QueryBoundary query={graph}>
        {(model) => (
          <>
            <div className="graph-layout">
              <section className={`graph-stage panel mode-${mode}`}>
                <div className="canvas-hud">
                  <span>
                    <span className="pulse-dot" /> Stable layout
                  </span>
                  <span>
                    {model.nodes.length} nodes · {model.edges.length} relationships
                  </span>
                </div>
                <Suspense fallback={<LoadingState label="Loading graph renderer" />}>
                  <GraphCanvas
                    key={rendererKey}
                    model={model}
                    mode={mode}
                    selectedId={selected?.id ?? selectedId}
                    onSelect={setSelectedId}
                  />
                </Suspense>
                <div className="graph-legend">
                  {[
                    ['●', 'KPI'],
                    ['◉', 'Contract'],
                    ['◆', 'Variant'],
                    ['◌', 'Projection'],
                    ['●', 'Measure'],
                    ['▰', 'Report'],
                  ].map(([shape, label]) => (
                    <span key={label}>
                      <b>{shape}</b>
                      {label}
                    </span>
                  ))}
                </div>
              </section>
              {selected ? (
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
                      ? 'Recognized sales after returns, discounts, and approved allowances.'
                      : 'Evidence-backed relationship in the active MetricGraph scope.'}
                  </p>
                  <dl className="inspector-facts">
                    {Object.entries(selected.properties).map(([key, value]) => (
                      <div key={key}>
                        <dt>{key.replaceAll('_', ' ')}</dt>
                        <dd>{propertyText(value)}</dd>
                      </div>
                    ))}
                  </dl>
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
              <span>Current within scope · {model.coverage.nodeCount} projected nodes</span>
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
        eyebrow="Controlled experimentation"
        title="Sandbox"
        description="Test temporary definitions without confusing experimental metrics with trusted KPI contracts."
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

export function GovernancePage() {
  const governance = useQuery({ queryKey: ['governance'], queryFn: queries.governance });
  return (
    <div className="page">
      <PageHeader
        eyebrow="Measurable governance"
        title="Governance Health"
        description="See where definition, ownership, mapping, evidence, and lifecycle controls are improving—and exactly how each score is calculated."
      />
      <QueryBoundary query={governance}>
        {(data) => {
          const overall = data.scores.length
            ? Math.round(
                data.scores.reduce((sum, score) => sum + score.score, 0) / data.scores.length,
              )
            : 0;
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
                      strokeDasharray={`${overall} 100`}
                    />
                  </svg>
                  <div>
                    <strong>{overall}</strong>
                    <span>Estate health</span>
                  </div>
                </div>
                <div>
                  <h2>Current registry control coverage</h2>
                  <p>
                    This score is calculated from current governed definitions, owners, validated
                    mappings, observed report evidence, and sandbox expiry state.
                  </p>
                </div>
              </section>
              <section className="score-grid">
                {data.scores.map((score) => (
                  <article key={score.key} className="panel score-card">
                    <div>
                      <span>{score.label}</span>
                      <strong>{score.score}%</strong>
                    </div>
                    <ProgressBar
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
        eyebrow="Administration · Fabric"
        title="Connections"
        description="Define a durable workspace scope from friendly names, verify access, and scan metadata without writing to the Fabric estate."
      />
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
                  <strong>Read-only by design.</strong> MetricGraph inventories metadata, evidence,
                  and lineage. It does not copy report data or write to semantic models.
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
                      <small>{capability.limitation ?? 'Available in the active provider.'}</small>
                    </span>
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
                  : 'MetricGraph is projecting evidence into the registry and graph.'}
              </p>
            </div>
            <strong>{currentScan.progress}%</strong>
          </div>
          <ProgressBar value={currentScan.progress / 100} />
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
    </div>
  );
}

export function SettingsPage() {
  return (
    <div className="page">
      <PageHeader
        eyebrow="Administration"
        title="Settings"
        description="Review the policy posture enforced by this MetricGraph deployment."
      />
      <div className="settings-layout">
        <section className="panel settings-panel">
          <SectionTitle title="Active policy posture" />
          <div className="settings-row">
            <div>
              <strong>Require rationale for every decision</strong>
              <p>Review and approval actions cannot be recorded without an explanatory reason.</p>
            </div>
            <StatusBadge tone="success">Enforced</StatusBadge>
          </div>
          <div className="settings-row">
            <div>
              <strong>Fail closed on temporal ambiguity</strong>
              <p>Block active-definition resolution when variants overlap at equal precedence.</p>
            </div>
            <StatusBadge tone="success">Fail closed</StatusBadge>
          </div>
          <div className="settings-row">
            <div>
              <strong>Reduced motion by default</strong>
              <p>Disable graph fly-to animation unless a user explicitly enables it.</p>
            </div>
            <StatusBadge>System preference</StatusBadge>
          </div>
        </section>
      </div>
    </div>
  );
}
