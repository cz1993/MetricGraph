import type {
  CoverageObservation,
  ContextSlice,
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
  UsageObservation,
} from '@metricgraph/contracts';

const observedAt = '2026-08-04T05:00:00.000Z';

export function syntheticProvenance(
  sourceId: string,
  coverageState: Provenance['coverageState'] = 'COMPLETE',
  limitations: string[] = [],
): Provenance {
  return {
    provider: 'SYNTHETIC_FABRIC',
    sourceId,
    parserVersion: 'fixture-1.0.0',
    apiVersion: 'synthetic-v1',
    evidenceState: 'OBSERVED',
    confidence: coverageState === 'COMPLETE' ? 1 : 0.72,
    coverageState,
    coverageLimitations: limitations,
    firstObservedAt: observedAt,
    lastObservedAt: observedAt,
  };
}

const base = { createdAt: observedAt, updatedAt: observedAt };

export const workspaces: FabricWorkspace[] = [
  {
    ...base,
    id: 'workspace-finance',
    tenantId: 'synthetic-tenant',
    workspaceId: '6e335e92-a2a2-4b5a-970a-bd6a89fbb765',
    displayName: 'Corporate Finance',
    capacityId: 'a1111111-1111-4111-8111-111111111111',
    domainId: 'd1111111-1111-4111-8111-111111111111',
    state: 'Active',
    provenance: syntheticProvenance('6e335e92-a2a2-4b5a-970a-bd6a89fbb765'),
  },
  {
    ...base,
    id: 'workspace-executive',
    tenantId: 'synthetic-tenant',
    workspaceId: 'cfafbeb1-8037-4d0c-896e-a46fb27ff229',
    displayName: 'Executive Analytics',
    capacityId: 'a1111111-1111-4111-8111-111111111111',
    domainId: 'd2222222-2222-4222-8222-222222222222',
    state: 'Active',
    provenance: syntheticProvenance('cfafbeb1-8037-4d0c-896e-a46fb27ff229'),
  },
  {
    ...base,
    id: 'workspace-sales',
    tenantId: 'synthetic-tenant',
    workspaceId: '3546052c-ae64-4526-b1a8-52af7761426f',
    displayName: 'Sales Analytics',
    capacityId: 'a2222222-2222-4222-8222-222222222222',
    domainId: 'd3333333-3333-4333-8333-333333333333',
    state: 'Active',
    provenance: syntheticProvenance('3546052c-ae64-4526-b1a8-52af7761426f'),
  },
  {
    ...base,
    id: 'workspace-regional-sales-east',
    tenantId: 'synthetic-tenant',
    workspaceId: '44444444-4444-4444-8444-444444444441',
    displayName: 'Regional Sales',
    capacityId: 'a2222222-2222-4222-8222-222222222222',
    domainId: 'd3333333-3333-4333-8333-333333333333',
    state: 'Active',
    provenance: syntheticProvenance('44444444-4444-4444-8444-444444444441'),
  },
  {
    ...base,
    id: 'workspace-regional-sales-west',
    tenantId: 'synthetic-tenant',
    workspaceId: '44444444-4444-4444-8444-444444444442',
    displayName: 'Regional Sales',
    capacityId: 'a2222222-2222-4222-8222-222222222222',
    domainId: 'd3333333-3333-4333-8333-333333333333',
    state: 'Active',
    provenance: syntheticProvenance('44444444-4444-4444-8444-444444444442'),
  },
  {
    ...base,
    id: 'workspace-shared-models',
    tenantId: 'synthetic-tenant',
    workspaceId: '55555555-5555-4555-8555-555555555555',
    displayName: 'Shared Semantic Models',
    capacityId: 'a1111111-1111-4111-8111-111111111111',
    domainId: 'd1111111-1111-4111-8111-111111111111',
    state: 'Active',
    provenance: syntheticProvenance('55555555-5555-4555-8555-555555555555'),
  },
];

export const semanticModels: SemanticModel[] = [
  ['model-finance', workspaces[0]?.workspaceId, 'Finance Model', 'Certified'],
  ['model-planning', workspaces[0]?.workspaceId, 'Finance Planning', 'Promoted'],
  ['model-executive', workspaces[1]?.workspaceId, 'Executive Scorecard Model', 'Certified'],
  ['model-sales', workspaces[2]?.workspaceId, 'Sales Performance', 'Promoted'],
  ['model-customer', workspaces[2]?.workspaceId, 'Customer Health', null],
  ['model-enterprise-shared', workspaces[5]?.workspaceId, 'Enterprise Metrics', 'Certified'],
].map(([id, workspaceId, name, endorsement]) => ({
  ...base,
  id: String(id),
  workspaceId: String(workspaceId),
  sourceId: String(id),
  name: String(name),
  description: `${String(name)} synthetic semantic model.`,
  endorsement: endorsement === null ? null : String(endorsement),
  sensitivityLabel: 'Internal',
  ownerId: 'owner-bi-platform',
  provenance: syntheticProvenance(String(id)),
}));

const reportDefinitions: Array<[string, string, string, string | null, string, boolean]> = [
  [
    'report-executive-scorecard',
    workspaces[1]!.workspaceId,
    'Executive Scorecard',
    'model-finance',
    'PBIR',
    true,
  ],
  [
    'report-finance-monthly',
    workspaces[0]!.workspaceId,
    'Finance Monthly',
    'model-finance',
    'PBIR',
    true,
  ],
  [
    'report-close-control',
    workspaces[0]!.workspaceId,
    'Close Control',
    'model-finance',
    'PBIRLegacy',
    true,
  ],
  [
    'report-plan-variance',
    workspaces[0]!.workspaceId,
    'Plan Variance',
    'model-planning',
    'PBIR',
    true,
  ],
  ['report-sales-pulse', workspaces[2]!.workspaceId, 'Sales Pulse', 'model-sales', 'PBIR', true],
  [
    'report-pipeline-detail',
    workspaces[2]!.workspaceId,
    'Pipeline Detail',
    'model-sales',
    'PBIR',
    true,
  ],
  [
    'report-customer-retention',
    workspaces[2]!.workspaceId,
    'Customer Retention',
    'model-customer',
    'PBIR',
    true,
  ],
  [
    'report-board-pack',
    workspaces[1]!.workspaceId,
    'Board Performance Pack',
    'model-enterprise-shared',
    'PBIR',
    true,
  ],
  [
    'report-regulatory-legacy',
    workspaces[0]!.workspaceId,
    'Regulatory Revenue',
    'model-finance',
    'PBIRLegacy',
    false,
  ],
];

export const reports: Report[] = reportDefinitions.map(
  ([id, workspaceId, name, modelId, format, visualCoverage]) => ({
    ...base,
    id,
    workspaceId,
    semanticModelId: modelId,
    sourceId: id,
    name,
    format,
    endorsement: name.includes('Executive') || name.includes('Board') ? 'Certified' : 'Promoted',
    sensitivityLabel: visualCoverage ? 'Internal' : 'Encrypted - Confidential',
    ownerId: 'owner-analytics',
    provenance: visualCoverage
      ? syntheticProvenance(id)
      : syntheticProvenance(id, 'PARTIAL', [
          'Encrypted sensitivity label blocks definition retrieval.',
        ]),
  }),
);

export const reportPages: ReportPage[] = reports.flatMap((report, reportIndex) =>
  ['Summary', 'Detail'].map((displayName, pageIndex) => ({
    ...base,
    id: `${report.id}-page-${pageIndex + 1}`,
    reportId: report.id,
    sourceId: `page-${pageIndex + 1}`,
    name: `Page${pageIndex + 1}`,
    displayName,
    hidden: pageIndex === 1 && reportIndex % 3 === 0,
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
        ? 'Net Revenue'
        : visualIndex === 1
          ? 'Revenue trend'
          : 'Performance detail',
    visualType,
    hidden: page.hidden && visualIndex === 2,
    provenance: page.provenance,
  })),
);

const measureDefinitions: Array<[string, string, string, string, string, string | null, boolean]> =
  [
    [
      'measure-net-revenue',
      'model-finance',
      'Finance',
      'Net Revenue',
      'SUM(Sales[Gross Sales]) - [Returns] - [Discounts & Rebates]',
      'Revenue recognized net of returns, discounts, and rebates.',
      false,
    ],
    [
      'measure-net-revenue-ytd',
      'model-finance',
      'Finance',
      'Net Revenue YTD',
      'CALCULATE([Net Revenue], DATESYTD(Date[Date]))',
      null,
      false,
    ],
    [
      'measure-net-revenue-mtd',
      'model-finance',
      'Finance',
      'Net Revenue MTD',
      'CALCULATE([Net Revenue], DATESMTD(Date[Date]))',
      null,
      false,
    ],
    [
      'measure-net-revenue-py',
      'model-finance',
      'Finance',
      'Net Revenue PY',
      'CALCULATE([Net Revenue], SAMEPERIODLASTYEAR(Date[Date]))',
      null,
      false,
    ],
    [
      'measure-revenue-yoy',
      'model-finance',
      'Finance',
      'Revenue YoY %',
      'DIVIDE([Net Revenue] - [Net Revenue PY], [Net Revenue PY])',
      null,
      false,
    ],
    [
      'measure-gross-sales',
      'model-finance',
      'Finance',
      'Gross Sales',
      'SUM(Sales[Gross Sales])',
      'Gross sales before deductions.',
      false,
    ],
    ['measure-returns', 'model-finance', 'Finance', 'Returns', 'SUM(Sales[Returns])', null, true],
    [
      'measure-discounts',
      'model-finance',
      'Finance',
      'Discounts & Rebates',
      'SUM(Sales[Discounts]) + SUM(Sales[Rebates])',
      null,
      true,
    ],
    [
      'measure-revenue-color',
      'model-finance',
      'Presentation',
      'Revenue Status Color',
      'IF([Revenue YoY %] >= 0, "#23B574", "#D65A6F")',
      null,
      true,
    ],
    [
      'measure-revenue-title',
      'model-finance',
      'Presentation',
      'Revenue Dynamic Title',
      '"Revenue through " & FORMAT(MAX(Date[Date]), "mmm yyyy")',
      null,
      true,
    ],
    [
      'measure-plan',
      'model-planning',
      'Planning',
      'Revenue Plan',
      'SUM(Plan[Revenue Plan])',
      'Approved revenue plan.',
      false,
    ],
    [
      'measure-variance-plan',
      'model-planning',
      'Planning',
      'Revenue vs Plan',
      '[Net Revenue] - [Revenue Plan]',
      null,
      false,
    ],
    [
      'measure-executive-net-sales',
      'model-executive',
      'Executive',
      'Net Revenue',
      'SUM(Sales[Gross Sales]) - SUM(Sales[Returns])',
      'Executive revenue excluding returns only.',
      false,
    ],
    [
      'measure-sales-revenue-net',
      'model-sales',
      'Sales',
      'Revenue Net',
      'SUM(Sales[Gross Sales]) - SUM(Sales[Returns]) - SUM(Sales[Discounts]) - SUM(Sales[Rebates])',
      null,
      false,
    ],
    [
      'measure-pipeline',
      'model-sales',
      'Sales',
      'Qualified Pipeline',
      'CALCULATE(SUM(Opportunity[Value]), Opportunity[Stage] IN {"Qualified","Proposal"})',
      'Open qualified pipeline.',
      false,
    ],
    [
      'measure-win-rate',
      'model-sales',
      'Sales',
      'Win Rate',
      'DIVIDE([Won Opportunities], [Closed Opportunities])',
      'Share of closed opportunities won.',
      false,
    ],
    [
      'measure-won-opps',
      'model-sales',
      'Sales',
      'Won Opportunities',
      'CALCULATE(COUNTROWS(Opportunity), Opportunity[Status] = "Won")',
      null,
      true,
    ],
    [
      'measure-closed-opps',
      'model-sales',
      'Sales',
      'Closed Opportunities',
      'CALCULATE(COUNTROWS(Opportunity), Opportunity[Status] IN {"Won","Lost"})',
      null,
      true,
    ],
    [
      'measure-retention',
      'model-customer',
      'Customer',
      'Customer Retention Rate',
      'DIVIDE([Retained Customers], [Eligible Customers])',
      'Customers retained from the eligible opening cohort.',
      false,
    ],
    [
      'measure-retention-proposed',
      'model-customer',
      'Customer',
      'Proposed Retention Rate',
      'DIVIDE([Retained Customers] + [Reactivated Customers], [Eligible Customers])',
      null,
      false,
    ],
    [
      'measure-shared-net-revenue',
      'model-enterprise-shared',
      'Finance',
      'Net Revenue',
      'SUM(Sales[Gross Sales]) - [Returns] - [Discounts & Rebates]',
      'Enterprise implementation of governed Net Revenue.',
      false,
    ],
    [
      'measure-unused-diagnostic',
      'model-finance',
      'Diagnostics',
      '_Last Refresh Age',
      'DATEDIFF(MAX(Refresh[CompletedAt]), NOW(), HOUR)',
      null,
      true,
    ],
  ];

function normalizeExpression(expression: string): string {
  return expression.replace(/\s+/g, '').toUpperCase();
}

export const observedMeasures: ObservedMeasure[] = measureDefinitions.map(
  ([id, semanticModelId, tableName, name, expression, description, hidden]) => ({
    ...base,
    id,
    semanticModelId,
    sourceId: id,
    tableName,
    name,
    description,
    expression,
    normalizedExpression: normalizeExpression(expression),
    formatString: name.includes('%') || name.includes('Rate') ? '0.0%' : '$#,0;($#,0);-',
    displayFolder: tableName,
    hidden,
    expressionHash: normalizeExpression(expression),
    provenance: syntheticProvenance(id),
  }),
);

export const observedDimensions: ObservedDimension[] = [
  'Date',
  'Region',
  'Product',
  'Channel',
  'Customer',
].map((name, index) => ({
  ...base,
  id: `dimension-${name.toLowerCase()}`,
  semanticModelId: 'model-finance',
  sourceId: `column-${name.toLowerCase()}`,
  tableName: name,
  columnName: index === 0 ? 'Date' : name,
  dataType: index === 0 ? 'dateTime' : 'string',
  hidden: false,
  provenance: syntheticProvenance(`dimension-${name.toLowerCase()}`),
}));

const visibleReportIds = reports.filter((report) => report.provenance.coverageState === 'COMPLETE');
export const usageObservations: UsageObservation[] = observedMeasures.flatMap(
  (measure, measureIndex) => {
    if (measure.id === 'measure-unused-diagnostic') return [];
    const report = visibleReportIds[measureIndex % visibleReportIds.length];
    if (!report) return [];
    const page = reportPages.find(
      (candidate) => candidate.reportId === report.id && !candidate.hidden,
    );
    const visual = reportVisuals.find((candidate) => candidate.reportPageId === page?.id);
    const isHelper =
      measure.hidden || measure.name.includes('Color') || measure.name.includes('Title');
    const usageClass = measure.name.includes('Color')
      ? 'CONDITIONAL_PRESENTATION'
      : measure.name.includes('Title')
        ? 'TEXT_NAVIGATION'
        : measure.name.includes('YTD') ||
            measure.name.includes('MTD') ||
            measure.name.includes('PY')
          ? 'COMPARATIVE'
          : 'PRIMARY_QUANTITATIVE';
    return [
      {
        ...base,
        id: `usage-${measure.id}`,
        measureId: measure.id,
        reportId: report.id,
        pageId: page?.id ?? null,
        visualId: visual?.id ?? null,
        visualRole: isHelper ? 'support' : 'value',
        usageClass,
        direct: !isHelper,
        provenance: syntheticProvenance(`usage-${measure.id}`),
      },
    ];
  },
);

export const kpiConcepts: KPIConcept[] = [
  {
    ...base,
    id: 'kpi-net-revenue',
    name: 'Net Revenue',
    aliases: ['Revenue Net', 'Recognized Revenue'],
    businessQuestion: 'How much recognized revenue did the organization earn?',
    domain: 'Finance',
    ownerId: 'owner-corporate-finance',
    stewardId: 'steward-finance-data',
    lifecycle: 'APPROVED',
    criticality: 'CRITICAL',
  },
  {
    ...base,
    id: 'kpi-win-rate',
    name: 'Win Rate',
    aliases: ['Opportunity Win Rate'],
    businessQuestion: 'What share of closed sales opportunities did we win?',
    domain: 'Sales',
    ownerId: 'owner-sales-operations',
    stewardId: 'steward-sales-data',
    lifecycle: 'APPROVED',
    criticality: 'HIGH',
  },
  {
    ...base,
    id: 'kpi-retention',
    name: 'Customer Retention Rate',
    aliases: ['Retention'],
    businessQuestion: 'What share of eligible customers remained active?',
    domain: 'Customer',
    ownerId: 'owner-customer-success',
    stewardId: 'steward-customer-data',
    lifecycle: 'IN_REVIEW',
    criticality: 'HIGH',
  },
];

export const contractVersions: KPIContractVersion[] = [
  {
    ...base,
    id: 'contract-net-revenue-2025',
    kpiConceptId: 'kpi-net-revenue',
    version: 1,
    definition: 'Revenue less returns, discounts, and rebates settled in period.',
    numerator: null,
    denominator: null,
    inclusions: ['Recognized gross sales'],
    exclusions: ['Returns', 'Discounts', 'Rebates'],
    filters: ['Posted transactions'],
    grain: 'Legal entity and day',
    timeBasis: 'Settlement date',
    unit: 'Reporting currency',
    format: '$#,0;($#,0);-',
    limitations: ['Superseded after 2025'],
    approverId: 'approver-controller',
    lifecycle: 'APPROVED',
    immutable: true,
    validFrom: '2025-01-01',
    validTo: '2025-12-31',
    systemFrom: '2025-01-01T00:00:00.000Z',
    systemTo: null,
  },
  {
    ...base,
    id: 'contract-net-revenue-2026',
    kpiConceptId: 'kpi-net-revenue',
    version: 2,
    definition:
      'Revenue recognized at shipment, net of returns, discounts, rebates, and approved exclusions.',
    numerator: null,
    denominator: null,
    inclusions: ['Recognized gross sales at shipment'],
    exclusions: ['Returns', 'Discounts', 'Rebates', 'Intercompany sales'],
    filters: ['Posted transactions', 'Shipment confirmed'],
    grain: 'Legal entity and day',
    timeBasis: 'Shipment date',
    unit: 'Reporting currency',
    format: '$#,0;($#,0);-',
    limitations: ['Regulated Region A uses an approved statutory variant.'],
    approverId: 'approver-controller',
    lifecycle: 'APPROVED',
    immutable: true,
    validFrom: '2026-01-01',
    validTo: null,
    systemFrom: '2025-11-18T15:00:00.000Z',
    systemTo: null,
  },
];

export const projections: KPIProjection[] = [
  'CURRENT_PERIOD',
  'MTD',
  'QTD',
  'YTD',
  'PRIOR_YEAR',
  'TARGET',
  'VARIANCE',
].map((type) => ({
  ...base,
  id: `projection-net-revenue-${type.toLowerCase()}`,
  kpiConceptId: 'kpi-net-revenue',
  type: type as KPIProjection['type'],
  name: `Net Revenue ${type.replace('_', ' ')}`,
  description: `${type.replace('_', ' ')} perspective of Net Revenue; not a separate KPI identity.`,
}));

export const variants: KPIVariant[] = [
  {
    ...base,
    id: 'variant-regulated-region',
    kpiConceptId: 'kpi-net-revenue',
    type: 'REGULATORY',
    name: 'Regulated Region A',
    scopePredicate: { region: 'Regulated Region A' },
    changedClauses: ['exclusions'],
    businessJustification: 'Statutory reporting excludes regulated pass-through revenue.',
    ownerId: 'owner-regional-finance',
    approverId: 'approver-controller',
    precedence: 80,
    lifecycle: 'APPROVED',
    validFrom: '2026-01-01',
    validTo: null,
    systemFrom: '2025-12-01T00:00:00.000Z',
    systemTo: null,
  },
];

export const contextSlices: ContextSlice[] = (
  [
    ['region', 'Canada'],
    ['channel', 'Direct'],
    ['product', 'Enterprise'],
  ] satisfies Array<[string, string]>
).map(([dimension, value]) => ({
  ...base,
  id: `slice-net-revenue-${dimension}-${value.toLowerCase()}`,
  kpiConceptId: 'kpi-net-revenue',
  dimensions: { [dimension]: value },
  label: `${value} ${dimension} slice`,
}));

export const implementationBindings: ImplementationBinding[] = [
  {
    ...base,
    id: 'binding-finance-net-revenue',
    contractVersionId: 'contract-net-revenue-2026',
    variantId: null,
    projectionId: null,
    measureId: 'measure-net-revenue',
    conformance: 'EXACT',
    validationState: 'PASSED',
  },
  {
    ...base,
    id: 'binding-sales-revenue-net',
    contractVersionId: 'contract-net-revenue-2026',
    variantId: null,
    projectionId: null,
    measureId: 'measure-sales-revenue-net',
    conformance: 'EQUIVALENT',
    validationState: 'PASSED',
  },
  {
    ...base,
    id: 'binding-executive-net-revenue',
    contractVersionId: 'contract-net-revenue-2026',
    variantId: null,
    projectionId: null,
    measureId: 'measure-executive-net-sales',
    conformance: 'CONFLICTING',
    validationState: 'FAILED',
  },
];

export const sandboxMetrics: SandboxMetric[] = [
  {
    ...base,
    id: 'sandbox-rebate-simulation',
    type: 'SIMULATION',
    name: 'Net Revenue — Rebate Timing Simulation',
    purpose: 'Evaluate proposed rebate recognition at invoice rather than shipment.',
    audience: ['Finance Transformation'],
    sourceKpiId: 'kpi-net-revenue',
    formulaReference: 'notebook://finance/rebate-timing-simulation',
    ownerId: 'owner-finance-transformation',
    startsAt: '2026-08-01T00:00:00.000Z',
    expiresAt: '2026-09-15T00:00:00.000Z',
    successCriteria: 'Stable close variance below 0.5% with clearer audit evidence.',
    promotionCriteria: 'Controller approval and two successful monthly closes.',
    disposalRule: 'Archive evidence and remove experimental report bindings.',
    lifecycle: 'ACTIVE',
    trustZone: 'SANDBOX',
    productionConsumptionCount: 0,
  },
  {
    ...base,
    id: 'sandbox-retention-ab',
    type: 'AB_METRIC',
    name: 'Retention with Reactivations',
    purpose: 'Compare whether reactivated customers belong in the retention numerator.',
    audience: ['Customer Success', 'Growth'],
    sourceKpiId: 'kpi-retention',
    formulaReference: 'Customer.[Proposed Retention Rate]',
    ownerId: 'owner-customer-success',
    startsAt: '2026-07-01T00:00:00.000Z',
    expiresAt: '2026-08-10T00:00:00.000Z',
    successCriteria: 'Decision usefulness confirmed in cohort review.',
    promotionCriteria: 'Agreement on cohort and reactivation clauses.',
    disposalRule: 'Remove prototype measure and archive comparison.',
    lifecycle: 'ACTIVE',
    trustZone: 'SANDBOX',
    productionConsumptionCount: 1,
  },
];

const graphNodeSeed: Array<
  [string, string, string, number, number, number, Record<string, unknown>]
> = [
  [
    'graph-kpi-net-revenue',
    'KPIConcept',
    'Net Revenue',
    0,
    0,
    0,
    { status: 'Approved', domain: 'Finance', health: 91 },
  ],
  [
    'graph-contract-2026',
    'KPIContractVersion',
    '2026 Contract',
    -150,
    -60,
    35,
    { status: 'Approved' },
  ],
  [
    'graph-variant-region',
    'KPIVariant',
    'Regulated Region A',
    155,
    -75,
    -25,
    { status: 'Approved', precedence: 80 },
  ],
  ['graph-projection-ytd', 'KPIProjection', 'Net Revenue YTD', -80, 115, 25, { type: 'YTD' }],
  ['graph-projection-yoy', 'KPIProjection', 'Revenue YoY %', 85, 120, -15, { type: 'VARIANCE' }],
  [
    'graph-measure-finance',
    'ObservedMeasure',
    'Finance.[Net Revenue]',
    -90,
    35,
    90,
    { conformance: 'Exact' },
  ],
  [
    'graph-measure-sales',
    'ObservedMeasure',
    'Sales.[Revenue Net]',
    95,
    35,
    75,
    { conformance: 'Equivalent' },
  ],
  [
    'graph-measure-conflict',
    'ObservedMeasure',
    'Executive.[Net Revenue]',
    8,
    -100,
    85,
    { conformance: 'Conflicting' },
  ],
  ['graph-helper-gross', 'ObservedMeasure', 'Gross Sales', -150, 65, 140, { role: 'Component' }],
  ['graph-helper-returns', 'ObservedMeasure', 'Returns', -55, -130, 140, { role: 'Component' }],
  [
    'graph-dimension-date',
    'ObservedDimension',
    'Date',
    -215,
    115,
    -65,
    { relationship: 'SCOPED_BY_CONTRACT' },
  ],
  [
    'graph-dimension-region',
    'ObservedDimension',
    'Region',
    220,
    95,
    -72,
    { relationship: 'USED_AS_AXIS_WITH' },
  ],
  [
    'graph-report-executive',
    'Report',
    'Executive Scorecard',
    -250,
    0,
    110,
    { endorsement: 'Certified' },
  ],
  ['graph-report-finance', 'Report', 'Finance Monthly', 255, 10, 115, { endorsement: 'Promoted' }],
  [
    'graph-sandbox-rebate',
    'SandboxMetric',
    'Rebate Timing Simulation',
    0,
    -190,
    -110,
    { expiresInDays: 42 },
  ],
];

export const graphNodes: GraphNode[] = graphNodeSeed.map(
  ([id, kind, label, x, y, z, properties]) => ({
    ...base,
    id,
    kind,
    sourceRecordId: id.replace('graph-', ''),
    sourceRecordVersion: '1',
    label,
    properties,
    layout: { x, y, z },
    projectionCheckpoint: 1,
  }),
);

const edgeSeed: Array<[string, string, string]> = [
  ['graph-kpi-net-revenue', 'graph-contract-2026', 'HAS_VERSION'],
  ['graph-variant-region', 'graph-kpi-net-revenue', 'VARIANT_OF'],
  ['graph-projection-ytd', 'graph-kpi-net-revenue', 'PROJECTS'],
  ['graph-projection-yoy', 'graph-kpi-net-revenue', 'PROJECTS'],
  ['graph-measure-finance', 'graph-contract-2026', 'IMPLEMENTS'],
  ['graph-measure-sales', 'graph-contract-2026', 'IMPLEMENTS'],
  ['graph-measure-conflict', 'graph-kpi-net-revenue', 'CONFLICTS_WITH'],
  ['graph-measure-finance', 'graph-helper-gross', 'DEPENDS_ON'],
  ['graph-measure-finance', 'graph-helper-returns', 'DEPENDS_ON'],
  ['graph-kpi-net-revenue', 'graph-dimension-date', 'SCOPED_TO'],
  ['graph-kpi-net-revenue', 'graph-dimension-region', 'SCOPED_TO'],
  ['graph-report-executive', 'graph-measure-finance', 'DISPLAYS'],
  ['graph-report-finance', 'graph-measure-finance', 'DISPLAYS'],
  ['graph-sandbox-rebate', 'graph-kpi-net-revenue', 'DERIVED_FROM'],
];

export const graphEdges: GraphEdge[] = edgeSeed.map(
  ([sourceNodeId, targetNodeId, type], index) => ({
    ...base,
    id: `graph-edge-${index + 1}`,
    sourceNodeId,
    targetNodeId,
    type,
    provenance: syntheticProvenance(`graph-edge-${index + 1}`),
    properties: {
      evidenceType: type === 'IMPLEMENTS' ? 'APPROVED_MAPPING' : 'SYNTHETIC_OBSERVATION',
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
  dependency: 'COMPLETE',
  restrictionReason: report.provenance.coverageLimitations[0] ?? null,
  observedAt,
}));

export const externalEvidenceBoundaries: ExternalEvidenceBoundary[] = [
  {
    ...base,
    id: 'boundary-board-pack-shared-model',
    scopeId: 'scope-enterprise-demo',
    sourceItemId: 'report-board-pack',
    externalWorkspaceId: workspaces[5]!.workspaceId,
    externalItemId: 'model-enterprise-shared',
    boundaryType: 'REFERENCED_MODEL',
    status: 'RESOLVED',
    evidenceOnly: true,
    provenance: syntheticProvenance('boundary-board-pack-shared-model'),
  },
];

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
