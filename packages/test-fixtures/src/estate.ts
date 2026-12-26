import type {
  ContextSlice,
  CoverageObservation,
  ExternalEvidenceBoundary,
  FabricWorkspace,
  GraphEdge,
  GraphNode,
  ImplementationBinding,
  KPIConcept,
  KPIContractVersion,
  KPIProjection,
  KPIVariant,
  ObservedDimension,
  ObservedMeasure,
  Provenance,
  Report,
  ReportPage,
  ReportVisual,
  SandboxMetric,
  SemanticModel,
  UsageClass,
  UsageObservation,
} from '@metricgraph/contracts';
import { wwiModels, wwiRegistry as wwi } from './wwi/index.js';
import { classifyMeasure } from '@metricgraph/classification';

const observedAt = '2026-08-04T05:00:00.000Z';
const base = { createdAt: observedAt, updatedAt: observedAt };

const stress = {
  workspaces: 8,
  semanticModels: 240,
  reports: 640,
  observedMeasures: 10_500,
  kpiConcepts: 600,
  dimensionsPerModel: 5,
  conflictPairs: 800,
  replicaPairs: 1_000,
  placeholders: 1_200,
  projections: 1_500,
  helpers: 1_800,
  variants: 120,
  sandboxMetrics: 24,
} as const;

export const enterpriseFixtureProfile = {
  ...stress,
  semanticModels: stress.semanticModels + wwi.semanticModels.length,
  reports: stress.reports + wwi.reports.length,
  observedMeasures: stress.observedMeasures + wwi.observedMeasures.length,
  observedDimensions:
    stress.semanticModels * stress.dimensionsPerModel + wwi.observedDimensions.length,
  kpiConcepts: stress.kpiConcepts + wwi.kpiConcepts.length,
  governed: stress.kpiConcepts,
};

export interface DimensionUsageObservation {
  id: string;
  dimensionId: string;
  reportId: string;
  pageId: string | null;
  visualId: string | null;
  visualRole: string;
  direct: boolean;
  provenance: Provenance;
  createdAt: string;
  updatedAt: string;
}

export function syntheticProvenance(
  sourceId: string,
  coverageState: Provenance['coverageState'] = 'COMPLETE',
  limitations: string[] = [],
): Provenance {
  return {
    provider: 'SYNTHETIC_FABRIC',
    sourceId,
    parserVersion: 'fixture-2.0.0',
    apiVersion: 'synthetic-v1',
    evidenceState: 'OBSERVED',
    confidence: coverageState === 'COMPLETE' ? 1 : coverageState === 'PARTIAL' ? 0.62 : 0.28,
    coverageState,
    coverageLimitations: limitations,
    firstObservedAt: observedAt,
    lastObservedAt: observedAt,
  };
}

function normalizeExpression(expression: string): string {
  return expression.replace(/\s+/g, '').toUpperCase();
}

function uuid(seed: number): string {
  return `10000000-0000-4000-8000-${seed.toString(16).padStart(12, '0')}`;
}

function measure(
  id: string,
  semanticModelId: string,
  tableName: string,
  name: string,
  expression: string,
  input: {
    description?: string | null;
    hidden?: boolean;
    formatString?: string | null;
    folder?: string | null;
    coverage?: Provenance['coverageState'];
  } = {},
): ObservedMeasure {
  return {
    ...base,
    id,
    semanticModelId,
    sourceId: id,
    tableName,
    name,
    description: input.description ?? null,
    expression,
    normalizedExpression: normalizeExpression(expression),
    formatString:
      input.formatString ?? (/%|RATE|RATIO|MARGIN/i.test(name) ? '0.0%' : '$#,0;($#,0);-'),
    displayFolder: input.folder ?? tableName,
    hidden: input.hidden ?? false,
    expressionHash: normalizeExpression(expression),
    provenance: syntheticProvenance(id, input.coverage ?? 'COMPLETE'),
  };
}

export const workspaces: FabricWorkspace[] = [
  ['workspace-finance', '6e335e92-a2a2-4b5a-970a-bd6a89fbb765', 'Corporate Finance', 1, 1],
  ['workspace-executive', 'cfafbeb1-8037-4d0c-896e-a46fb27ff229', 'Executive Analytics', 1, 2],
  ['workspace-sales', '3546052c-ae64-4526-b1a8-52af7761426f', 'Sales Analytics', 2, 3],
  ['workspace-regional-sales-east', '44444444-4444-4444-8444-444444444441', 'Regional Sales', 2, 3],
  ['workspace-regional-sales-west', '44444444-4444-4444-8444-444444444442', 'Regional Sales', 2, 3],
  ['workspace-operations', '55555555-5555-4555-8555-555555555551', 'Operations Analytics', 3, 4],
  ['workspace-customer', '66666666-6666-4666-8666-666666666661', 'Customer Experience', 3, 5],
  [
    'workspace-supply-chain',
    '77777777-7777-4777-8777-777777777771',
    'Supply Chain Analytics',
    4,
    6,
  ],
].map(([id, workspaceId, displayName, capacity, domain]) => ({
  ...base,
  id: String(id),
  tenantId: 'synthetic-tenant',
  workspaceId: String(workspaceId),
  displayName: String(displayName),
  capacityId: uuid(Number(capacity)),
  domainId: uuid(100 + Number(domain)),
  state: 'Active',
  provenance: syntheticProvenance(String(workspaceId)),
}));

const semanticModelSeeds: Array<[string, number, string, string | null]> = [
  ['model-finance', 0, 'Finance Model', 'Certified'],
  ['model-planning', 0, 'Finance Planning', 'Promoted'],
  ['model-tax', 0, 'Tax and Statutory Finance', null],
  ['model-close', 0, 'Close Operations', null],
  ['model-executive', 1, 'Executive Scorecard Model', 'Certified'],
  ['model-board', 1, 'Board Pack Model', 'Certified'],
  ['model-risk', 1, 'Enterprise Risk Model', null],
  ['model-people', 1, 'People Analytics Model', null],
  ['model-sales', 2, 'Sales Performance', 'Promoted'],
  ['model-customer', 2, 'Customer Health', null],
  ['model-pipeline', 2, 'Pipeline Operations', null],
  ['model-marketing', 2, 'Marketing Attribution', null],
  ['model-regional-east', 3, 'Regional Sales East', 'Promoted'],
  ['model-field-east', 3, 'Field Sales East', null],
  ['model-partner-east', 3, 'Partner East', null],
  ['model-ops-east', 3, 'Regional Ops East', null],
  ['model-regional-west', 4, 'Regional Sales West', 'Promoted'],
  ['model-field-west', 4, 'Field Sales West', null],
  ['model-partner-west', 4, 'Partner West', null],
  ['model-ops-west', 4, 'Regional Ops West', null],
];

const generatedSemanticModelSeeds: Array<[string, number, string, string | null]> = Array.from(
  { length: stress.semanticModels - semanticModelSeeds.length },
  (_, index) => {
    const number = index + 1;
    const workspaceIndex = index % workspaces.length;
    const workspaceName = workspaces[workspaceIndex]!.displayName.replace(/ Analytics$/, '');
    return [
      `model-enterprise-${String(number).padStart(3, '0')}`,
      workspaceIndex,
      `${workspaceName} Model ${String(number).padStart(3, '0')}`,
      index % 17 === 0 ? 'Certified' : index % 5 === 0 ? 'Promoted' : null,
    ];
  },
);

export const semanticModels: SemanticModel[] = [
  ...semanticModelSeeds,
  ...generatedSemanticModelSeeds,
].map(([id, workspaceIndex, name, endorsement]) => ({
  ...base,
  id,
  workspaceId: workspaces[workspaceIndex]!.workspaceId,
  sourceId: id,
  name,
  description: `${name} synthetic semantic model.`,
  endorsement,
  sensitivityLabel: workspaceIndex === 1 ? 'Confidential' : 'Internal',
  ownerId: endorsement ? `owner-${id}` : null,
  provenance: syntheticProvenance(id),
}));

const modelsByWorkspace = workspaces.map((workspace) =>
  semanticModels.filter((model) => model.workspaceId === workspace.workspaceId),
);

const pinnedReports: Array<[string, number, string, string | null, string, boolean]> = [
  ['report-executive-scorecard', 1, 'Executive Scorecard', 'model-finance', 'PBIR', true],
  ['report-finance-monthly', 0, 'Finance Monthly', 'model-finance', 'PBIR', true],
  ['report-close-control', 0, 'Close Control', 'model-finance', 'PBIRLegacy', true],
  ['report-plan-variance', 0, 'Plan Variance', 'model-planning', 'PBIR', true],
  ['report-sales-pulse', 2, 'Sales Pulse', 'model-sales', 'PBIR', true],
  ['report-pipeline-detail', 2, 'Pipeline Detail', 'model-sales', 'PBIR', true],
  ['report-customer-retention', 2, 'Customer Retention', 'model-customer', 'PBIR', true],
  ['report-board-pack', 1, 'Board Performance Pack', 'model-board', 'PBIR', true],
  ['report-regulatory-legacy', 0, 'Regulatory Revenue', 'model-finance', 'PBIRLegacy', false],
];

const generatedReports = Array.from(
  { length: stress.reports - pinnedReports.length },
  (_, index) => {
    const reportIndex = index + pinnedReports.length;
    const workspaceIndex = reportIndex % workspaces.length;
    const workspaceModels = modelsByWorkspace[workspaceIndex]!;
    const model =
      reportIndex % 13 === 0 ? null : workspaceModels[reportIndex % workspaceModels.length];
    return [
      `report-enterprise-${String(index + 1).padStart(4, '0')}`,
      workspaceIndex,
      `Enterprise Report ${String(index + 1).padStart(4, '0')}`,
      model?.id ?? null,
      reportIndex % 7 === 0 ? 'PBIRLegacy' : 'PBIR',
      reportIndex % 5 < 2,
    ] satisfies [string, number, string, string | null, string, boolean];
  },
);

export const reports: Report[] = [...pinnedReports, ...generatedReports].map(
  ([id, workspaceIndex, name, modelId, format, visualCoverage], index) => {
    const coverage = visualCoverage ? 'COMPLETE' : index % 4 < 3 ? 'PARTIAL' : 'UNAVAILABLE';
    const limitations =
      coverage === 'COMPLETE'
        ? []
        : [
            coverage === 'PARTIAL'
              ? 'Only summary-page report definition could be inspected.'
              : 'Encrypted sensitivity label or legacy export path blocked report-definition retrieval.',
          ];
    return {
      ...base,
      id,
      workspaceId: workspaces[workspaceIndex]!.workspaceId,
      semanticModelId: modelId,
      sourceId: id,
      name,
      format,
      endorsement: index % 11 === 0 ? 'Certified' : index % 3 === 0 ? 'Promoted' : null,
      sensitivityLabel: coverage === 'UNAVAILABLE' ? 'Encrypted - Confidential' : 'Internal',
      ownerId: index % 5 === 0 ? null : `owner-report-${workspaceIndex + 1}`,
      provenance: syntheticProvenance(id, coverage, limitations),
    };
  },
);

export const reportPages: ReportPage[] = reports.flatMap((report, reportIndex) =>
  ['Summary', 'Trend'].map((displayName, pageIndex) => ({
    ...base,
    id: `${report.id}-page-${pageIndex + 1}`,
    reportId: report.id,
    sourceId: `page-${pageIndex + 1}`,
    name: `Page${pageIndex + 1}`,
    displayName,
    hidden: pageIndex === 1 && reportIndex % 4 === 0,
    ordinal: pageIndex,
    provenance: report.provenance,
  })),
);

export const reportVisuals: ReportVisual[] = reportPages.flatMap((page) =>
  ['card', 'lineChart', 'matrix'].map((visualType, visualIndex) => ({
    ...base,
    id: `${page.id}-visual-${visualIndex + 1}`,
    reportPageId: page.id,
    sourceId: `visual-${visualIndex + 1}`,
    name: `${visualType}-${visualIndex + 1}`,
    title:
      visualIndex === 0
        ? 'Primary KPI'
        : visualIndex === 1
          ? 'Performance trend'
          : 'Dimensional detail',
    visualType,
    hidden: page.hidden && visualIndex === 2,
    provenance: page.provenance,
  })),
);

const curatedMeasures: ObservedMeasure[] = [
  measure(
    'measure-net-revenue',
    'model-finance',
    'Finance',
    'Net Revenue',
    'SUM(Sales[Gross Sales]) - [Returns] - [Discounts & Rebates]',
    { description: 'Revenue recognized net of returns, discounts, and rebates.' },
  ),
  measure(
    'measure-net-revenue-ytd',
    'model-finance',
    'Finance',
    'Net Revenue YTD',
    'CALCULATE([Net Revenue], DATESYTD(Date[Date]))',
  ),
  measure(
    'measure-net-revenue-mtd',
    'model-finance',
    'Finance',
    'Net Revenue MTD',
    'CALCULATE([Net Revenue], DATESMTD(Date[Date]))',
  ),
  measure(
    'measure-net-revenue-py',
    'model-finance',
    'Finance',
    'Net Revenue PY',
    'CALCULATE([Net Revenue], SAMEPERIODLASTYEAR(Date[Date]))',
  ),
  measure(
    'measure-revenue-yoy',
    'model-finance',
    'Finance',
    'Revenue YoY %',
    'DIVIDE([Net Revenue] - [Net Revenue PY], [Net Revenue PY])',
  ),
  measure(
    'measure-gross-sales',
    'model-finance',
    'Finance',
    'Gross Sales',
    'SUM(Sales[Gross Sales])',
    {
      description: 'Gross sales before deductions.',
    },
  ),
  measure('measure-returns', 'model-finance', 'Finance', 'Returns', 'SUM(Sales[Returns])', {
    hidden: true,
  }),
  measure(
    'measure-discounts',
    'model-finance',
    'Finance',
    'Discounts & Rebates',
    'SUM(Sales[Discounts]) + SUM(Sales[Rebates])',
    { hidden: true },
  ),
  measure(
    'measure-revenue-color',
    'model-finance',
    'Presentation',
    'Revenue Status Color',
    'IF([Revenue YoY %] >= 0, "#23B574", "#D65A6F")',
    { hidden: true, formatString: null },
  ),
  measure(
    'measure-revenue-title',
    'model-finance',
    'Presentation',
    'Revenue Dynamic Title',
    '"Revenue through " & FORMAT(MAX(Date[Date]), "mmm yyyy")',
    { hidden: true, formatString: null },
  ),
  measure('measure-plan', 'model-planning', 'Planning', 'Revenue Plan', 'SUM(Plan[Revenue Plan])', {
    description: 'Approved revenue plan.',
  }),
  measure(
    'measure-variance-plan',
    'model-planning',
    'Planning',
    'Revenue vs Plan',
    '[Net Revenue] - [Revenue Plan]',
  ),
  measure(
    'measure-executive-net-sales',
    'model-executive',
    'Executive',
    'Net Revenue',
    'SUM(Sales[Gross Sales]) - SUM(Sales[Returns])',
    { description: 'Executive revenue excluding returns only.' },
  ),
  measure(
    'measure-sales-revenue-net',
    'model-sales',
    'Sales',
    'Revenue Net',
    'SUM(Sales[Gross Sales]) - SUM(Sales[Returns]) - SUM(Sales[Discounts]) - SUM(Sales[Rebates])',
  ),
  measure(
    'measure-pipeline',
    'model-sales',
    'Sales',
    'Qualified Pipeline',
    'CALCULATE(SUM(Opportunity[Value]), Opportunity[Stage] IN {"Qualified","Proposal"})',
    { description: 'Open qualified pipeline.' },
  ),
  measure(
    'measure-win-rate',
    'model-sales',
    'Sales',
    'Win Rate',
    'DIVIDE([Won Opportunities], [Closed Opportunities])',
    {
      description: 'Share of closed opportunities won.',
      formatString: '0.0%',
    },
  ),
  measure(
    'measure-won-opps',
    'model-sales',
    'Sales',
    'Won Opportunities',
    'CALCULATE(COUNTROWS(Opportunity), Opportunity[Status] = "Won")',
    { hidden: true, formatString: '#,0' },
  ),
  measure(
    'measure-closed-opps',
    'model-sales',
    'Sales',
    'Closed Opportunities',
    'CALCULATE(COUNTROWS(Opportunity), Opportunity[Status] IN {"Won","Lost"})',
    { hidden: true, formatString: '#,0' },
  ),
  measure(
    'measure-retention',
    'model-customer',
    'Customer',
    'Customer Retention Rate',
    'DIVIDE([Retained Customers], [Eligible Customers])',
    { description: 'Customers retained from the eligible opening cohort.', formatString: '0.0%' },
  ),
  measure(
    'measure-retention-proposed',
    'model-customer',
    'Customer',
    'Proposed Retention Rate',
    'DIVIDE([Retained Customers] + [Reactivated Customers], [Eligible Customers])',
    { formatString: '0.0%' },
  ),
  measure(
    'measure-shared-net-revenue',
    'model-board',
    'Finance',
    'Net Revenue',
    'SUM(Sales[Gross Sales]) - [Returns] - [Discounts & Rebates]',
    { description: 'Board-pack implementation of governed Net Revenue.' },
  ),
  measure(
    'measure-unused-diagnostic',
    'model-finance',
    'Diagnostics',
    '_Last Refresh Age',
    'DATEDIFF(MAX(Refresh[CompletedAt]), NOW(), HOUR)',
    { hidden: true, formatString: '#,0' },
  ),
];

const generatedKpiMeasures = Array.from({ length: stress.kpiConcepts - 3 }, (_, index) => {
  const number = index + 4;
  const model = semanticModels[(index + 3) % semanticModels.length]!;
  return measure(
    `measure-enterprise-kpi-${String(number).padStart(3, '0')}`,
    model.id,
    ['Finance', 'Sales', 'Customer', 'Operations'][index % 4]!,
    `Enterprise KPI ${String(number).padStart(3, '0')}`,
    `DIVIDE(SUM(Fact${number}[ActualAmount]), SUM(Fact${number}[EligibleAmount]))`,
    {
      description: `Endorsed enterprise KPI ${number}.`,
      formatString: index % 3 === 0 ? '0.0%' : '$#,0;($#,0);-',
    },
  );
});

const conflictingMeasures = Array.from({ length: stress.conflictPairs }, (_, index) => {
  const modelA = semanticModels[index % semanticModels.length]!;
  const modelB = semanticModels[(index + 7) % semanticModels.length]!;
  const name = `Conflicting Revenue ${String(index + 1).padStart(3, '0')}`;
  return [
    measure(
      `measure-conflict-${String(index + 1).padStart(3, '0')}-a`,
      modelA.id,
      'Conflicts',
      name,
      `SUM(Conflict${index + 1}[Gross]) - SUM(Conflict${index + 1}[Returns])`,
      { description: index % 5 === 0 ? 'Locally endorsed but formula conflicts.' : null },
    ),
    measure(
      `measure-conflict-${String(index + 1).padStart(3, '0')}-b`,
      modelB.id,
      'Conflicts',
      name,
      `SUM(Conflict${index + 1}[Gross]) - SUM(Conflict${index + 1}[Discounts])`,
    ),
  ];
}).flat();

const replicatedMeasures = Array.from({ length: stress.replicaPairs }, (_, index) => {
  const expression = `SUM(Replica${index + 1}[Amount])`;
  const modelA = semanticModels[(index + 2) % semanticModels.length]!;
  const modelB = semanticModels[(index + 11) % semanticModels.length]!;
  return [
    measure(
      `measure-replica-${String(index + 1).padStart(3, '0')}-a`,
      modelA.id,
      'Replicated',
      `Replicated Metric ${String(index + 1).padStart(3, '0')}`,
      expression,
    ),
    measure(
      `measure-replica-${String(index + 1).padStart(3, '0')}-b`,
      modelB.id,
      'Replicated',
      `Copied Metric ${String(index + 1).padStart(3, '0')}`,
      expression,
    ),
  ];
}).flat();

const placeholderMeasures = Array.from({ length: stress.placeholders }, (_, index) => {
  const model = semanticModels[(index + 5) % semanticModels.length]!;
  const expression = index % 3 === 0 ? '0' : index % 3 === 1 ? 'BLANK()' : '"Coming soon"';
  return measure(
    `measure-placeholder-${String(index + 1).padStart(3, '0')}`,
    model.id,
    'Placeholders',
    `Placeholder Metric ${String(index + 1).padStart(3, '0')}`,
    expression,
    { hidden: index % 4 === 0, formatString: null },
  );
});

const projectionMeasures = Array.from({ length: stress.projections }, (_, index) => {
  const model = semanticModels[(index + 9) % semanticModels.length]!;
  const period = ['YTD', 'MTD', 'QTD', 'PY', 'Rolling 13 Weeks', 'YoY %'][index % 6]!;
  return measure(
    `measure-projection-${String(index + 1).padStart(3, '0')}`,
    model.id,
    'Projections',
    `Enterprise KPI ${String((index % stress.kpiConcepts) + 1).padStart(3, '0')} ${period}`,
    period === 'YoY %'
      ? `DIVIDE([Enterprise KPI ${String((index % stress.kpiConcepts) + 1).padStart(3, '0')}] - [Enterprise KPI ${String((index % stress.kpiConcepts) + 1).padStart(3, '0')} PY], [Enterprise KPI ${String((index % stress.kpiConcepts) + 1).padStart(3, '0')} PY])`
      : `CALCULATE([Enterprise KPI ${String((index % stress.kpiConcepts) + 1).padStart(3, '0')}], DATESYTD(Date[Date]))`,
    { formatString: period === 'YoY %' ? '0.0%' : '$#,0;($#,0);-' },
  );
});

const helperMeasures = Array.from({ length: stress.helpers }, (_, index) => {
  const model = semanticModels[(index + 13) % semanticModels.length]!;
  return measure(
    `measure-helper-${String(index + 1).padStart(3, '0')}`,
    model.id,
    'Helpers',
    `Base Component ${String(index + 1).padStart(3, '0')}`,
    `SUM(Component${index + 1}[Amount])`,
    { hidden: true },
  );
});

const unresolvedMeasureCount =
  stress.observedMeasures -
  (curatedMeasures.length +
    generatedKpiMeasures.length +
    conflictingMeasures.length +
    replicatedMeasures.length +
    placeholderMeasures.length +
    projectionMeasures.length +
    helperMeasures.length);

const unresolvedMeasures = Array.from({ length: unresolvedMeasureCount }, (_, index) => {
  const model = semanticModels[(index + 17) % semanticModels.length]!;
  return measure(
    `measure-unresolved-${String(index + 1).padStart(3, '0')}`,
    model.id,
    'Unresolved',
    `Local Experiment ${String(index + 1).padStart(3, '0')}`,
    `SUMX(LocalExperiment${index + 1}, LocalExperiment${index + 1}[Value] * LocalExperiment${index + 1}[Weight])`,
    { coverage: index % 2 === 0 ? 'PARTIAL' : 'UNKNOWN' },
  );
});

export const observedMeasures: ObservedMeasure[] = [
  ...curatedMeasures,
  ...generatedKpiMeasures,
  ...conflictingMeasures,
  ...replicatedMeasures,
  ...placeholderMeasures,
  ...projectionMeasures,
  ...helperMeasures,
  ...unresolvedMeasures,
];

export const observedDimensions: ObservedDimension[] = semanticModels.flatMap((model) =>
  ['Date.Date', 'Region.Region', 'Product.Product', 'Channel.Channel', 'Customer.Customer'].map(
    (qualified, index) => {
      const [tableName, columnName] = qualified.split('.') as [string, string];
      return {
        ...base,
        id: `dimension-${model.id}-${columnName.toLowerCase()}`,
        semanticModelId: model.id,
        sourceId: `${tableName}.${columnName}`,
        tableName,
        columnName,
        dataType: index === 0 ? 'dateTime' : 'string',
        hidden: false,
        provenance: syntheticProvenance(`dimension-${model.id}-${columnName.toLowerCase()}`),
      };
    },
  ),
);

const measureById = new Map(observedMeasures.map((item) => [item.id, item]));
const dimensionsByModelId = new Map<string, ObservedDimension[]>();
for (const dimension of observedDimensions) {
  const dimensions = dimensionsByModelId.get(dimension.semanticModelId) ?? [];
  dimensions.push(dimension);
  dimensionsByModelId.set(dimension.semanticModelId, dimensions);
}

const visibleReports = reports.filter((report) => report.provenance.coverageState === 'COMPLETE');
const visiblePageByReportId = new Map<string, ReportPage>();
for (const page of reportPages) {
  if (!page.hidden && !visiblePageByReportId.has(page.reportId)) {
    visiblePageByReportId.set(page.reportId, page);
  }
}
const visualsByPageId = new Map<string, ReportVisual[]>();
for (const visual of reportVisuals) {
  const visuals = visualsByPageId.get(visual.reportPageId) ?? [];
  visuals.push(visual);
  visualsByPageId.set(visual.reportPageId, visuals);
}
const visualByReport = new Map(
  visibleReports.flatMap((report) => {
    const page = visiblePageByReportId.get(report.id);
    const visuals = page ? (visualsByPageId.get(page.id) ?? []) : [];
    return visuals.map((visual) => [`${report.id}:${visual.sourceId}`, visual] as const);
  }),
);

function reportForMeasure(index: number): Report | null {
  return visibleReports[index % visibleReports.length] ?? null;
}

function visualFor(report: Report, measureIndex: number): ReportVisual | null {
  return visualByReport.get(`${report.id}:visual-${(measureIndex % 3) + 1}`) ?? null;
}

function usageClassFor(measureItem: ObservedMeasure): UsageClass {
  if (/Color/i.test(measureItem.name)) return 'CONDITIONAL_PRESENTATION';
  if (/Title/i.test(measureItem.name)) return 'TEXT_NAVIGATION';
  if (/YTD|MTD|QTD|PY|Rolling|YoY/i.test(measureItem.name)) return 'COMPARATIVE';
  if (measureItem.hidden) return 'HIDDEN_SUPPORT';
  return 'PRIMARY_QUANTITATIVE';
}

export const usageObservations: UsageObservation[] = observedMeasures.flatMap(
  (measureItem, index) => {
    if (measureItem.id === 'measure-unused-diagnostic') return [];
    if (/^measure-placeholder-|^measure-unresolved-/.test(measureItem.id)) return [];
    const report = reportForMeasure(index);
    if (!report) return [];
    const visual = visualFor(report, index);
    const page = visiblePageByReportId.get(report.id);
    const usageClass = usageClassFor(measureItem);
    return [
      {
        ...base,
        id: `usage-${measureItem.id}`,
        measureId: measureItem.id,
        reportId: report.id,
        pageId: page?.id ?? null,
        visualId: visual?.id ?? null,
        visualRole:
          usageClass === 'HIDDEN_SUPPORT' ||
          usageClass === 'CONDITIONAL_PRESENTATION' ||
          usageClass === 'TEXT_NAVIGATION'
            ? 'support'
            : usageClass === 'COMPARATIVE'
              ? 'comparison'
              : 'value',
        usageClass,
        direct: usageClass !== 'HIDDEN_SUPPORT',
        provenance: syntheticProvenance(`usage-${measureItem.id}`),
      },
    ];
  },
);

export const dimensionUsageObservations: DimensionUsageObservation[] = usageObservations
  .filter((usage) => usage.direct && usage.visualId)
  .map((usage, index) => {
    const measureItem = measureById.get(usage.measureId);
    const dimensionPool = dimensionsByModelId.get(measureItem?.semanticModelId ?? '') ?? [];
    const dimension =
      dimensionPool[index % dimensionPool.length] ??
      observedDimensions[index % observedDimensions.length]!;
    return {
      ...base,
      id: `dimension-usage-${usage.id}`,
      dimensionId: dimension.id,
      reportId: usage.reportId,
      pageId: usage.pageId,
      visualId: usage.visualId,
      visualRole: index % 2 === 0 ? 'Category' : 'Series',
      direct: true,
      provenance: syntheticProvenance(`dimension-usage-${usage.id}`),
    };
  });

export const kpiConcepts: KPIConcept[] = Array.from({ length: stress.kpiConcepts }, (_, index) => {
  const pinned = [
    ['kpi-net-revenue', 'Net Revenue', 'Finance', 'CRITICAL'],
    ['kpi-win-rate', 'Win Rate', 'Sales', 'HIGH'],
    ['kpi-retention', 'Customer Retention Rate', 'Customer', 'HIGH'],
  ][index];
  const name = pinned?.[1] ?? `Enterprise KPI ${String(index + 1).padStart(3, '0')}`;
  return {
    ...base,
    id: pinned?.[0] ?? `kpi-enterprise-${String(index + 1).padStart(3, '0')}`,
    name,
    aliases: pinned ? [name.replace(' Rate', ''), `${name} Metric`] : [`EKPI ${index + 1}`],
    businessQuestion: `What does ${name} tell leaders about current enterprise performance?`,
    domain: pinned?.[2] ?? ['Finance', 'Sales', 'Customer', 'Operations'][index % 4]!,
    ownerId: index < 55 ? `owner-kpi-${index + 1}` : '',
    stewardId: index < 55 ? `steward-kpi-${index + 1}` : '',
    lifecycle: 'APPROVED',
    criticality: (pinned?.[3] ??
      (index % 4 === 0 ? 'CRITICAL' : 'HIGH')) as KPIConcept['criticality'],
  };
});

export const contractVersions: KPIContractVersion[] = kpiConcepts.map((concept, index) => ({
  ...base,
  id:
    concept.id === 'kpi-net-revenue' ? 'contract-net-revenue-2026' : `contract-${concept.id}-2026`,
  kpiConceptId: concept.id,
  version: 1,
  definition:
    concept.id === 'kpi-net-revenue'
      ? 'Revenue recognized at shipment, net of returns, discounts, rebates, and approved exclusions.'
      : `Approved enterprise definition for ${concept.name}.`,
  numerator: null,
  denominator: null,
  inclusions: ['Approved enterprise source transactions'],
  exclusions: index % 5 === 0 ? ['Manual adjustments pending steward review'] : [],
  filters: ['Current operating scope'],
  grain: 'Business unit and day',
  timeBasis: 'Transaction date',
  unit: index % 3 === 0 ? 'Percent' : 'Reporting currency',
  format: index % 3 === 0 ? '0.0%' : '$#,0;($#,0);-',
  limitations: index % 4 === 0 ? ['Known regional implementation drift remains unresolved.'] : [],
  approverId: index < 80 ? `approver-${index + 1}` : null,
  lifecycle: 'APPROVED',
  immutable: true,
  validFrom: '2026-01-01',
  validTo: null,
  systemFrom: '2025-11-18T15:00:00.000Z',
  systemTo: null,
}));

export const projections: KPIProjection[] = kpiConcepts.slice(0, 150).flatMap((concept) =>
  ['CURRENT_PERIOD', 'YTD', 'PRIOR_YEAR', 'TARGET', 'VARIANCE'].map((type) => ({
    ...base,
    id: `projection-${concept.id}-${type.toLowerCase()}`,
    kpiConceptId: concept.id,
    type: type as KPIProjection['type'],
    name: `${concept.name} ${type.replace('_', ' ')}`,
    description: `${type.replace('_', ' ')} perspective of ${concept.name}; not a separate KPI identity.`,
  })),
);

export const variants: KPIVariant[] = kpiConcepts
  .slice(0, stress.variants)
  .map((concept, index) => ({
    ...base,
    id: `variant-${concept.id}-region-${index + 1}`,
    kpiConceptId: concept.id,
    type: index % 2 === 0 ? 'REGULATORY' : 'GEOGRAPHIC',
    name: `${concept.name} exception ${index + 1}`,
    scopePredicate: { region: index % 2 === 0 ? 'Regulated Region A' : 'West' },
    changedClauses: ['exclusions'],
    businessJustification: 'Enterprise fixture variant used to exercise governed exception review.',
    ownerId: `owner-variant-${index + 1}`,
    approverId: index < 12 ? `approver-${index + 1}` : null,
    precedence: 80 - index,
    lifecycle: index % 5 === 0 ? 'IN_REVIEW' : 'APPROVED',
    validFrom: '2026-01-01',
    validTo: null,
    systemFrom: '2025-12-01T00:00:00.000Z',
    systemTo: null,
  }));

export const contextSlices: ContextSlice[] = kpiConcepts.slice(0, 120).flatMap((concept) =>
  (
    [
      ['region', 'Canada'],
      ['channel', 'Direct'],
      ['product', 'Enterprise'],
    ] satisfies Array<[string, string]>
  ).map(([dimension, value]) => ({
    ...base,
    id: `slice-${concept.id}-${dimension}-${value.toLowerCase()}`,
    kpiConceptId: concept.id,
    dimensions: { [dimension]: value },
    label: `${concept.name} ${value} ${dimension} slice`,
  })),
);

const bindingMeasureIds = [
  'measure-net-revenue',
  'measure-win-rate',
  'measure-retention',
  ...generatedKpiMeasures.map(({ id }) => id),
].slice(0, stress.kpiConcepts);

export const implementationBindings: ImplementationBinding[] = bindingMeasureIds.map(
  (measureId, index) => ({
    ...base,
    id: `binding-enterprise-${String(index + 1).padStart(3, '0')}`,
    contractVersionId: contractVersions[index]!.id,
    variantId: null,
    projectionId: null,
    measureId,
    conformance: index % 11 === 0 ? 'APPROXIMATE' : 'EXACT',
    validationState: index % 11 === 0 ? 'WARNING' : 'PASSED',
  }),
);

export const sandboxMetrics: SandboxMetric[] = Array.from(
  { length: stress.sandboxMetrics },
  (_, index) => ({
    ...base,
    id:
      index === 0
        ? 'sandbox-rebate-simulation'
        : index === 1
          ? 'sandbox-retention-ab'
          : `sandbox-enterprise-${index + 1}`,
    type: index % 3 === 0 ? 'SIMULATION' : index % 3 === 1 ? 'AB_METRIC' : 'PROTOTYPE_REPLACEMENT',
    name:
      index === 0
        ? 'Net Revenue - Rebate Timing Simulation'
        : index === 1
          ? 'Retention with Reactivations'
          : `Enterprise Sandbox Metric ${index + 1}`,
    purpose: 'Exercise sandbox governance, expiry, and production-consumption controls.',
    audience: ['Finance Transformation', 'Enterprise Analytics'],
    sourceKpiId: kpiConcepts[index % kpiConcepts.length]!.id,
    formulaReference: `notebook://enterprise/sandbox-${index + 1}`,
    ownerId: `owner-sandbox-${index + 1}`,
    startsAt: '2026-06-01T00:00:00.000Z',
    expiresAt: index < 10 ? '2026-08-01T00:00:00.000Z' : '2026-09-15T00:00:00.000Z',
    successCriteria: 'Decision usefulness confirmed with business owner.',
    promotionCriteria: 'Controller approval and stable monthly evidence.',
    disposalRule: 'Archive evidence and remove experimental report bindings.',
    lifecycle: 'ACTIVE',
    trustZone: 'SANDBOX',
    productionConsumptionCount: index < 7 ? index + 1 : 0,
  }),
);

// Keep the scale fixture's generated bindings stable. Only loaded WWI projects
// contribute WWI observations. Never assign unrelated visuals by array index.
semanticModels.push(...wwi.semanticModels);
reports.push(...wwi.reports);
reportPages.push(...wwi.reportPages);
reportVisuals.push(...wwi.reportVisuals);
observedMeasures.splice(curatedMeasures.length, 0, ...wwi.observedMeasures);
observedDimensions.push(...wwi.observedDimensions);
usageObservations.push(...wwi.usageObservations);
dimensionUsageObservations.push(...wwi.dimensionUsageObservations);
kpiConcepts.push(...wwi.kpiConcepts);
contractVersions.push(...wwi.contractVersions);
implementationBindings.push(...wwi.implementationBindings);

const graphNodeSeed: Array<
  [string, string, string, string, number, number, number, Record<string, unknown>]
> = [
  [
    'graph-kpi-net-revenue',
    'KPIConcept',
    'kpi-net-revenue',
    'Net Revenue',
    0,
    0,
    0,
    { status: 'Approved', domain: 'Finance', health: 41 },
  ],
  [
    'graph-contract-2026',
    'KPIContractVersion',
    'contract-net-revenue-2026',
    '2026 Contract',
    -150,
    -60,
    35,
    { status: 'Approved' },
  ],
  [
    'graph-variant-region',
    'KPIVariant',
    'variant-kpi-net-revenue-region-1',
    'Regulated Region A',
    155,
    -75,
    -25,
    { status: 'In review', precedence: 80 },
  ],
  [
    'graph-projection-ytd',
    'KPIProjection',
    'projection-kpi-net-revenue-ytd',
    'Net Revenue YTD',
    -80,
    115,
    25,
    { type: 'YTD' },
  ],
  [
    'graph-projection-yoy',
    'KPIProjection',
    'projection-kpi-net-revenue-variance',
    'Revenue YoY %',
    85,
    120,
    -15,
    { type: 'VARIANCE' },
  ],
  [
    'graph-measure-finance',
    'ObservedMeasure',
    'measure-net-revenue',
    'Finance.[Net Revenue]',
    -90,
    35,
    90,
    {
      status: 'GOVERNED_KPI',
      conformance: 'Exact',
      classification: 'CANONICAL_KPI_CANDIDATE',
      candidateEvidence: 'KPI candidate evidence present',
    },
  ],
  [
    'graph-measure-sales',
    'ObservedMeasure',
    'measure-sales-revenue-net',
    'Sales.[Revenue Net]',
    95,
    35,
    75,
    {
      status: 'REPLICATED_MEASURE',
      conformance: 'Unmapped duplicate',
      classification: 'PRESENTED_METRIC_CANDIDATE',
      candidateEvidence: 'KPI candidate evidence present',
    },
  ],
  [
    'graph-measure-conflict',
    'ObservedMeasure',
    'measure-executive-net-sales',
    'Executive.[Net Revenue]',
    8,
    -100,
    85,
    {
      status: 'CONFLICTING_MEASURE',
      conformance: 'Conflicting',
      classification: 'PRESENTED_METRIC_CANDIDATE',
      candidateEvidence: 'KPI candidate evidence present',
    },
  ],
  [
    'graph-helper-gross',
    'ObservedMeasure',
    'measure-gross-sales',
    'Gross Sales',
    -150,
    65,
    140,
    {
      status: 'HELPER_MEASURE',
      role: 'Component',
      classification: 'CANONICAL_KPI_CANDIDATE',
      candidateEvidence: 'KPI candidate evidence present',
    },
  ],
  [
    'graph-helper-returns',
    'ObservedMeasure',
    'measure-returns',
    'Returns',
    -55,
    -130,
    140,
    {
      status: 'HELPER_MEASURE',
      role: 'Component',
      classification: 'HELPER_OR_COMPONENT_MEASURE',
      candidateEvidence: 'No KPI candidate classification',
    },
  ],
  [
    'graph-dimension-date',
    'ObservedDimension',
    'dimension-model-finance-date',
    'Date',
    -215,
    115,
    -65,
    { relationship: 'SCOPED_BY_CONTRACT' },
  ],
  [
    'graph-dimension-region',
    'ObservedDimension',
    'dimension-model-finance-region',
    'Region',
    220,
    95,
    -72,
    { relationship: 'USED_AS_AXIS_WITH' },
  ],
  [
    'graph-report-executive',
    'Report',
    'report-executive-scorecard',
    'Executive Scorecard',
    -250,
    0,
    110,
    { endorsement: 'Certified' },
  ],
  [
    'graph-report-finance',
    'Report',
    'report-finance-monthly',
    'Finance Monthly',
    255,
    10,
    115,
    { endorsement: 'Promoted' },
  ],
  [
    'graph-sandbox-rebate',
    'SandboxMetric',
    'sandbox-rebate-simulation',
    'Rebate Timing Simulation',
    0,
    -190,
    -110,
    { expiresInDays: -3 },
  ],
];

function graphNode(
  id: string,
  kind: string,
  sourceRecordId: string,
  label: string,
  x: number,
  y: number,
  z: number,
  properties: Record<string, unknown> = {},
): GraphNode {
  return {
    ...base,
    id,
    kind,
    sourceRecordId,
    sourceRecordVersion: '1',
    label,
    properties,
    layout: { x, y, z },
    projectionCheckpoint: 1,
  };
}

const seededGraphNodes: GraphNode[] = graphNodeSeed.map(
  ([id, kind, sourceRecordId, label, x, y, z, properties]) =>
    graphNode(id, kind, sourceRecordId, label, x, y, z, properties),
);

const seededSourceIds = new Set(seededGraphNodes.map(({ sourceRecordId }) => sourceRecordId));
const modelById = new Map(semanticModels.map((model) => [model.id, model]));
const workspaceById = new Map(workspaces.map((workspace) => [workspace.workspaceId, workspace]));
const workspaceIndexById = new Map(
  workspaces.map((workspace, index) => [workspace.workspaceId, index]),
);
const bindingsByMeasureId = new Map(
  implementationBindings.map((binding) => [binding.measureId, binding]),
);
const graphReportDefinitionCoverage =
  reports.filter(({ provenance }) => provenance.coverageState === 'COMPLETE').length /
  reports.length;
const usageByMeasureId = new Map<string, UsageObservation[]>();
for (const usage of usageObservations) {
  const observations = usageByMeasureId.get(usage.measureId) ?? [];
  observations.push(usage);
  usageByMeasureId.set(usage.measureId, observations);
}
const inboundDependencyCountByName = new Map<string, number>();
for (const measureItem of observedMeasures) {
  for (const match of measureItem.expression.matchAll(/\[([^\]]+)\]/g)) {
    const referencedName = match[1]!;
    inboundDependencyCountByName.set(
      referencedName,
      (inboundDependencyCountByName.get(referencedName) ?? 0) + 1,
    );
  }
}
const measureClassificationById = new Map<string, string>();
const reportOrdinalByWorkspace = new Map<string, number>();
const measureOrdinalByWorkspace = new Map<string, number>();
const domainNames = ['Finance', 'Sales', 'Customer', 'Operations', 'Executive'];

function workspaceColumn(workspaceId: string | undefined): number {
  return workspaceIndexById.get(workspaceId ?? '') ?? 0;
}

function workspaceX(workspaceIndex: number): number {
  return -430 + workspaceIndex * 215;
}

function reportLayout(report: Report): { x: number; y: number; z: number } {
  const column = workspaceColumn(report.workspaceId);
  const ordinal = reportOrdinalByWorkspace.get(report.workspaceId) ?? 0;
  reportOrdinalByWorkspace.set(report.workspaceId, ordinal + 1);
  return {
    x: workspaceX(column) + (ordinal % 5) * 34 - 68,
    y: -215 + Math.floor(ordinal / 5) * 30,
    z: -70 + ((ordinal + column) % 5) * 25,
  };
}

function measureLayout(measureItem: ObservedMeasure): { x: number; y: number; z: number } {
  const workspaceId = modelById.get(measureItem.semanticModelId)?.workspaceId;
  const column = workspaceColumn(workspaceId);
  const ordinal = measureOrdinalByWorkspace.get(workspaceId ?? 'unknown') ?? 0;
  measureOrdinalByWorkspace.set(workspaceId ?? 'unknown', ordinal + 1);
  return {
    x: workspaceX(column) + (ordinal % 20) * 8 - 76,
    y: -20 + Math.floor(ordinal / 20) * 11,
    z: -110 + ((ordinal + column) % 11) * 18,
  };
}

function measureGraphClassification(measureItem: ObservedMeasure): string {
  const cached = measureClassificationById.get(measureItem.id);
  if (cached) return cached;
  const classification = classifyMeasure({
    measure: measureItem,
    usage: usageByMeasureId.get(measureItem.id) ?? [],
    inboundDependencyCount: inboundDependencyCountByName.get(measureItem.name) ?? 0,
    outboundDependencyCount: (measureItem.expression.match(/\[[^\]]+\]/g) ?? []).length,
    dependencyDepth: measureItem.hidden ? 2 : 1,
    containingModelEndorsement: modelById.get(measureItem.semanticModelId)?.endorsement ?? null,
    reportDefinitionCoverage: graphReportDefinitionCoverage,
    targetRelationships: /target|plan|budget/i.test(measureItem.name) ? 1 : 0,
  }).classification;
  measureClassificationById.set(measureItem.id, classification);
  return classification;
}

function isKpiCandidateClassification(classification: string): boolean {
  return ['CANONICAL_KPI_CANDIDATE', 'PRESENTED_METRIC_CANDIDATE'].includes(classification);
}

function measureGraphStatus(measureItem: ObservedMeasure): string {
  if (measureItem.id === 'wwi-sales-net-revenue') return 'CONFLICTING_MEASURE';
  const binding = bindingsByMeasureId.get(measureItem.id);
  if (binding)
    return binding.validationState === 'NOT_RUN' ? 'KPI_CANDIDATE_MEASURE' : 'GOVERNED_KPI';
  if (/^measure-conflict-/.test(measureItem.id)) return 'CONFLICTING_MEASURE';
  if (/^measure-replica-/.test(measureItem.id)) return 'REPLICATED_MEASURE';
  if (/^measure-placeholder-/.test(measureItem.id)) return 'PLACEHOLDER_MEASURE';
  const classification = measureGraphClassification(measureItem);
  if (isKpiCandidateClassification(classification)) return 'KPI_CANDIDATE_MEASURE';
  if (classification === 'KPI_PROJECTION' || /^measure-projection-/.test(measureItem.id))
    return 'KPI_PROJECTION';
  if (
    ['HELPER_OR_COMPONENT_MEASURE', 'FORMAT_OR_TEXT_HELPER'].includes(classification) ||
    measureItem.hidden
  )
    return 'HELPER_MEASURE';
  return 'UNRESOLVED_MEASURE';
}

const enterpriseGraphNodes: GraphNode[] = [
  graphNode(
    'graph-enterprise-estate',
    'DataProduct',
    'enterprise-estate',
    'Enterprise KPI estate',
    0,
    -330,
    0,
    {
      purpose: 'KPI governance operating model',
      workspaces: workspaces.length,
      reports: reports.length,
      measures: observedMeasures.length,
      governedKpis: kpiConcepts.length,
      health: 'LOW',
    },
  ),
  ...domainNames.map((domain, index) =>
    graphNode(
      `graph-purpose-${domain.toLowerCase()}`,
      'DataProduct',
      `purpose-${domain.toLowerCase()}`,
      `${domain} data product`,
      -430 + index * 215,
      -280,
      25,
      { purpose: domain, status: 'Purpose node', visualRule: 'Workspace is rendered as container' },
    ),
  ),
];

const generatedKpiGraphNodes: GraphNode[] = kpiConcepts
  .filter(({ id }) => !seededSourceIds.has(id))
  .map((concept, index) =>
    graphNode(
      `graph-kpi-${concept.id}`,
      'KPIConcept',
      concept.id,
      concept.name,
      -400 + (index % 10) * 90,
      -115 + Math.floor(index / 10) * 18,
      130,
      {
        status: concept.lifecycle,
        criticality: concept.criticality,
        domain: concept.domain,
        ownerId: concept.ownerId || 'Missing owner',
      },
    ),
  );

const generatedReportGraphNodes: GraphNode[] = reports
  .filter(({ id }) => !seededSourceIds.has(id))
  .map((report) => {
    const model = report.semanticModelId ? modelById.get(report.semanticModelId) : null;
    const workspace = workspaceById.get(report.workspaceId);
    const layout = reportLayout(report);
    return graphNode(
      `graph-report-${report.id}`,
      'Report',
      report.id,
      report.name,
      layout.x,
      layout.y,
      layout.z,
      {
        status: report.semanticModelId ? 'Mapped to model' : 'Orphaned from model',
        workspaceId: report.workspaceId,
        workspaceName: workspace?.displayName ?? 'Unknown workspace',
        semanticModelId: report.semanticModelId ?? 'Missing datasetId',
        semanticModelName: model?.name ?? 'Unknown semantic model',
        endorsement: report.endorsement ?? 'None',
        coverage: report.provenance.coverageState,
      },
    );
  });

const generatedMeasureGraphNodes: GraphNode[] = observedMeasures
  .filter(({ id }) => !seededSourceIds.has(id))
  .map((measureItem) => {
    const model = modelById.get(measureItem.semanticModelId);
    const workspace = model ? workspaceById.get(model.workspaceId) : null;
    const layout = measureLayout(measureItem);
    const classification = measureGraphClassification(measureItem);
    return graphNode(
      `graph-measure-${measureItem.id}`,
      'ObservedMeasure',
      measureItem.id,
      measureItem.name,
      layout.x,
      layout.y,
      layout.z,
      {
        status: measureGraphStatus(measureItem),
        classification,
        candidateEvidence: isKpiCandidateClassification(classification)
          ? 'KPI candidate evidence present'
          : 'No KPI candidate classification',
        tableName: measureItem.tableName,
        semanticModelId: measureItem.semanticModelId,
        semanticModelName: model?.name ?? 'Unknown semantic model',
        workspaceId: model?.workspaceId ?? 'Unknown workspace',
        workspaceName: workspace?.displayName ?? 'Unknown workspace',
        dax: measureItem.expression,
        coverage: measureItem.provenance.coverageState,
      },
    );
  });

export const graphNodes: GraphNode[] = [
  ...seededGraphNodes.map((node) => {
    const m = node.kind === 'ObservedMeasure' ? measureById.get(node.sourceRecordId) : undefined;
    return m
      ? { ...node, properties: { ...node.properties, semanticModelId: m.semanticModelId } }
      : node;
  }),
  ...enterpriseGraphNodes,
  ...generatedKpiGraphNodes,
  ...generatedReportGraphNodes,
  ...generatedMeasureGraphNodes,
];

const graphNodeIdBySourceId = new Map(graphNodes.map((node) => [node.sourceRecordId, node.id]));

const edgeSeed: Array<[string, string, string]> = [
  ['graph-kpi-net-revenue', 'graph-contract-2026', 'HAS_VERSION'],
  ['graph-variant-region', 'graph-kpi-net-revenue', 'VARIANT_OF'],
  ['graph-projection-ytd', 'graph-kpi-net-revenue', 'PROJECTS'],
  ['graph-projection-yoy', 'graph-kpi-net-revenue', 'PROJECTS'],
  ['graph-measure-finance', 'graph-contract-2026', 'IMPLEMENTS'],
  ['graph-measure-sales', 'graph-contract-2026', 'SIMILAR_TO'],
  ['graph-measure-conflict', 'graph-kpi-net-revenue', 'CONFLICTS_WITH'],
  ['graph-measure-finance', 'graph-helper-gross', 'DEPENDS_ON'],
  ['graph-measure-finance', 'graph-helper-returns', 'DEPENDS_ON'],
  ['graph-kpi-net-revenue', 'graph-dimension-date', 'SCOPED_TO'],
  ['graph-kpi-net-revenue', 'graph-dimension-region', 'SCOPED_TO'],
  ['graph-sandbox-rebate', 'graph-kpi-net-revenue', 'DERIVED_FROM'],
];

const generatedEdgeSeed: Array<[string, string, string]> = [
  ...wwiModels.flatMap((m) =>
    m.measures.flatMap((measure) =>
      measure.dependencies.flatMap((dep) =>
        graphNodeIdBySourceId.has(dep)
          ? [
              [
                graphNodeIdBySourceId.get(measure.id)!,
                graphNodeIdBySourceId.get(dep)!,
                'DEPENDS_ON',
              ] as [string, string, string],
            ]
          : [],
      ),
    ),
  ),
  [
    graphNodeIdBySourceId.get('wwi-sales-net-revenue')!,
    graphNodeIdBySourceId.get('wwi-finance-net-revenue')!,
    'CONFLICTS_WITH',
  ],
  ...domainNames.map(
    (domain) =>
      ['graph-enterprise-estate', `graph-purpose-${domain.toLowerCase()}`, 'HAS_DATA_PRODUCT'] as [
        string,
        string,
        string,
      ],
  ),
  ...kpiConcepts.flatMap((concept) => {
    const source = `graph-purpose-${concept.domain.toLowerCase()}`;
    const target = graphNodeIdBySourceId.get(concept.id);
    return target ? ([[source, target, 'GOVERNS_KPI']] as Array<[string, string, string]>) : [];
  }),
  ...implementationBindings.flatMap((binding) => {
    const measureNode = graphNodeIdBySourceId.get(binding.measureId);
    const contract = contractVersions.find(({ id }) => id === binding.contractVersionId);
    const kpiNode = contract ? graphNodeIdBySourceId.get(contract.kpiConceptId) : null;
    return measureNode && kpiNode
      ? ([[measureNode, kpiNode, 'IMPLEMENTS']] as Array<[string, string, string]>)
      : [];
  }),
  ...reports.flatMap((report) => {
    const reportNode = graphNodeIdBySourceId.get(report.id);
    const domain =
      report.semanticModelId === 'wwi-operations'
        ? 'Operations'
        : workspaceById.get(report.workspaceId)?.displayName.includes('Executive')
          ? 'Executive'
          : workspaceById.get(report.workspaceId)?.displayName.includes('Sales')
            ? 'Sales'
            : 'Finance';
    return reportNode
      ? ([[`graph-purpose-${domain.toLowerCase()}`, reportNode, 'PUBLISHES_REPORT']] as Array<
          [string, string, string]
        >)
      : [];
  }),
  ...observedMeasures.flatMap((measureItem) => {
    const measureNode = graphNodeIdBySourceId.get(measureItem.id);
    const model = modelById.get(measureItem.semanticModelId);
    const workspace = model ? workspaceById.get(model.workspaceId) : null;
    const domain =
      measureItem.semanticModelId === 'wwi-operations'
        ? 'Operations'
        : workspace?.displayName.includes('Executive')
          ? 'Executive'
          : workspace?.displayName.includes('Sales')
            ? 'Sales'
            : measureItem.tableName === 'Customer'
              ? 'Customer'
              : measureItem.tableName === 'Operations'
                ? 'Operations'
                : 'Finance';
    return measureNode
      ? ([[`graph-purpose-${domain.toLowerCase()}`, measureNode, 'CONTAINS_MEASURE']] as Array<
          [string, string, string]
        >)
      : [];
  }),
  ...usageObservations.flatMap((usage) => {
    const reportNode = graphNodeIdBySourceId.get(usage.reportId);
    const measureNode = graphNodeIdBySourceId.get(usage.measureId);
    return usage.direct && reportNode && measureNode
      ? ([[reportNode, measureNode, 'DISPLAYS']] as Array<[string, string, string]>)
      : [];
  }),
  ...Array.from({ length: stress.conflictPairs }, (_, index): Array<[string, string, string]> => {
    const suffix = String(index + 1).padStart(3, '0');
    const source = graphNodeIdBySourceId.get(`measure-conflict-${suffix}-a`);
    const target = graphNodeIdBySourceId.get(`measure-conflict-${suffix}-b`);
    return source && target ? [[source, target, 'CONFLICTS_WITH']] : [];
  }).flat(),
  ...Array.from({ length: stress.replicaPairs }, (_, index): Array<[string, string, string]> => {
    const suffix = String(index + 1).padStart(3, '0');
    const source = graphNodeIdBySourceId.get(`measure-replica-${suffix}-a`);
    const target = graphNodeIdBySourceId.get(`measure-replica-${suffix}-b`);
    return source && target ? [[source, target, 'SIMILAR_TO']] : [];
  }).flat(),
];

export const graphEdges: GraphEdge[] = [...edgeSeed, ...generatedEdgeSeed].map(
  ([sourceNodeId, targetNodeId, type], index) => ({
    ...base,
    id: `graph-edge-${index + 1}`,
    sourceNodeId,
    targetNodeId,
    type,
    provenance: syntheticProvenance(`graph-edge-${index + 1}`),
    properties: {
      ...(type === 'DISPLAYS' ? { direct: true } : {}),
      evidenceType: type === 'IMPLEMENTS' ? 'OBSERVED_BINDING' : 'SYNTHETIC_OBSERVATION',
    },
    projectionCheckpoint: 1,
  }),
);

export const coverageObservations: CoverageObservation[] = reports.map((report) => ({
  ...base,
  id: `coverage-${report.id}`,
  scanJobId: 'scan-demo-complete',
  subjectType: 'REPORT',
  subjectId: report.id,
  inventory: 'COMPLETE',
  semanticMetadata: 'COMPLETE',
  visualUsage: report.provenance.coverageState,
  dependency: report.provenance.coverageState === 'UNAVAILABLE' ? 'PARTIAL' : 'COMPLETE',
  restrictionReason: report.provenance.coverageLimitations[0] ?? null,
  observedAt,
}));

export const externalEvidenceBoundaries: ExternalEvidenceBoundary[] = reports
  .filter((report) => !report.semanticModelId)
  .slice(0, 8)
  .map((report, index) => ({
    ...base,
    id: `boundary-orphan-report-${index + 1}`,
    scopeId: 'scope-enterprise-demo',
    sourceItemId: report.id,
    externalWorkspaceId: workspaces[(index + 1) % workspaces.length]!.workspaceId,
    externalItemId: `external-model-${index + 1}`,
    boundaryType: 'REFERENCED_MODEL',
    status: 'UNKNOWN',
    evidenceOnly: true,
    provenance: syntheticProvenance(`boundary-orphan-report-${index + 1}`, 'UNKNOWN', [
      'Report lineage did not resolve to an in-scope semantic model.',
    ]),
  }));

export const syntheticEstate = {
  observedAt,
  workspaces,
  semanticModels,
  reports,
  reportPages,
  reportVisuals,
  observedMeasures,
  observedDimensions,
  usageObservations,
  dimensionUsageObservations,
  kpiConcepts,
  contractVersions,
  projections,
  variants,
  contextSlices,
  implementationBindings,
  sandboxMetrics,
  graphNodes,
  graphEdges,
  coverageObservations,
  externalEvidenceBoundaries,
};

export type SyntheticEstate = typeof syntheticEstate;
