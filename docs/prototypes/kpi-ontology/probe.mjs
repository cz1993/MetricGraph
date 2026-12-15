// Replay the historical synthetic study from the repository root with Node 24.
// Use --committed-only to exclude both local comparisons. No services or installs required.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const revision = 'cae8c115a1d6b84508559d971f9544d3df78eed5';
const committedOnly = process.argv.includes('--committed-only');
if (!process.versions.node.startsWith('24.')) {
  throw new Error('Use Node 24 for the TypeScript transform API used in this study.');
}

// Restrict Git reads to committed files at the recorded revision.
const gitEnv = { ...process.env };
if (Number(gitEnv.GIT_CONFIG_COUNT) > 0 && !('GIT_CONFIG_KEY_0' in gitEnv)) {
  delete gitEnv.GIT_CONFIG_COUNT;
}
const committed = (file) =>
  execFileSync('git', ['show', revision + ':' + file], {
    encoding: 'utf8',
    env: gitEnv,
  });
const moduleURL = (js) => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64');
const transform = (src) => stripTypeScriptTypes(src, { mode: 'transform' });
const fromGit = (file) => import(moduleURL(transform(committed(file))));
const skipped = [];

async function localComparison(file, expectedHash) {
  if (committedOnly) {
    skipped.push({ file, reason: 'committed-only replay' });
    return null;
  }
  let source;
  try {
    source = readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    skipped.push({ file, reason: 'local study file absent' });
    return null;
  }
  if (createHash('sha256').update(source).digest('hex') !== expectedHash) {
    skipped.push({ file, reason: 'local file changed since the study' });
    return null;
  }
  let js = transform(source);
  if (file.endsWith('integrations/src/index.ts')) {
    // Only the planner is under test. Do not import unrelated PBIR dependencies.
    const reexport = /export\s*\{[^}]*createPbirArtifact[^}]*\}\s*from\s*['"]\.\/pbir\.js['"];?/;
    assert.match(js, reexport);
    js = js.replace(reexport, '');
  }
  return import(moduleURL(js));
}

const classifier = moduleURL(transform(committed('packages/classification/src/classifier.ts')));
const estateSource = transform(committed('packages/test-fixtures/src/estate.ts'));
const { syntheticEstate: e } = await import(
  moduleURL(estateSource.replace('@metricgraph/classification', classifier))
);
const { resolveKpiForContext, GovernanceConflictError } = await fromGit(
  'packages/domain/src/temporal.ts',
);
const { projectRegistryGraph } = await fromGit('packages/graph/src/projector.ts');
const { boundedNeighborhood, shortestExplanationPath } = await fromGit(
  'packages/graph/src/graph.ts',
);
const original = await fromGit('packages/reconciliation/src/reconcile.ts');
const working = await localComparison(
  'packages/reconciliation/src/reconcile.ts',
  '177f1f208230da62aa69028a3562b27ff4d9aae55bd1c465f191e4fcbee580f6',
);
const planner = await localComparison(
  'packages/powerbi-integrations/src/index.ts',
  'f2f86395742e743357e220f8d290bada75d0bf27524ea9cb8cf0faa1c1815f44',
);
const byId = (list, id) => {
  const item = list.find((x) => x.id === id);
  assert.ok(item, id);
  return item;
};
const net = byId(e.observedMeasures, 'measure-net-revenue');
const execNet = byId(e.observedMeasures, 'measure-executive-net-sales');

function runPlanner(createReportDesignPlan) {
  const finance = byId(e.semanticModels, net.semanticModelId);
  const measures = e.observedMeasures.filter((m) => m.semanticModelId === finance.id);
  const ids = new Set(measures.map((m) => m.id));
  const context = {
    model: finance,
    measures,
    dimensions: e.observedDimensions.filter((d) => d.semanticModelId === finance.id),
    reports: e.reports.filter((r) => r.semanticModelId === finance.id),
    usage: e.usageObservations.filter((u) => ids.has(u.measureId)),
  };
  const prompt = 'Show Net Revenue by region for Finance.';
  function design(description = prompt, ontology) {
    return createReportDesignPlan(
      {
        description,
        semanticModelId: finance.id,
        confirmedModel: true,
        ...(ontology ? { integrationEvidence: { ontology } } : {}),
      },
      context,
    );
  }
  const empty = {
    ontologyItem: 'Research',
    version: '1',
    source: 'synthetic',
    entities: [],
    relationships: [],
    businessRules: [],
  };
  const shape = {
    ...empty,
    entities: ['Finance', 'Region'].map((name) => ({ name, properties: [] })),
  };
  const forward = {
    ...shape,
    relationships: [{ from: 'Finance', to: 'Region', cardinality: 'many-to-one' }],
  };
  const reverse = {
    ...shape,
    relationships: [{ from: 'Region', to: 'Finance', cardinality: 'many-to-many' }],
  };
  const baseline = design(),
    blank = design(prompt, empty),
    a = design(prompt, forward),
    b = design(prompt, reverse);
  const unsupported = design('Show advertising spend by campaign.');
  const selected = (x) => x.evidence.selectedMeasureIds;
  assert.deepEqual(selected(baseline), selected(blank));
  assert.deepEqual(baseline.pages, blank.pages);
  assert.equal(blank.optimization.score - baseline.optimization.score, 5);
  assert.deepEqual(a, b);
  assert.equal(baseline.optimization.score, 82);
  assert.equal(blank.optimization.score, 87);
  assert.equal(unsupported.validation.state, 'PASSED');
  assert.equal(selected(unsupported).length, 5);
  const termPattern = /\b(advertising|spend|campaign)\b/i;
  assert.equal(
    measures.some((m) => termPattern.test([m.name, m.description, m.displayFolder].join(' '))),
    false,
  );
  assert.equal(
    context.dimensions.some((d) => termPattern.test(d.columnName)),
    false,
  );
  assert.equal(
    e.kpiConcepts.some((k) => [k.name, ...k.aliases].some((t) => termPattern.test(t))),
    false,
  );
  return {
    prompt,
    noOntology: baseline.optimization.score,
    emptyOntology: blank.optimization.score,
    samePages: true,
    selected: selected(baseline),
    reversedRelationshipSamePlan: true,
    unsupported: { validation: unsupported.validation.state, selected: selected(unsupported) },
  };
}

function projection(reconcile) {
  const cases = reconcile(e.observedMeasures);
  const result = projectRegistryGraph({ ...e, reconciliationCases: cases }, 1);
  const review = result.edges.filter((x) => ['CONFLICTS_WITH', 'SIMILAR_TO'].includes(x.type));
  const inconsistent = review.filter(
    (x) =>
      x.properties.decision === 'PENDING' &&
      x.provenance.evidenceState === 'APPROVED' &&
      x.provenance.confidence === 1,
  );
  assert.equal(inconsistent.length, cases.length);
  assert.equal(cases.length, 13499);
  return {
    result,
    counts: { cases: cases.length, pendingWithApprovedProvenance: inconsistent.length },
  };
}
const pinned = projection(original.reconcileMeasures);
const local = working && projection(working.reconcileMeasures);
const graph = (local ?? pinned).result;
const committedCounts = pinned.counts;
const localCounts = local?.counts ?? null;
const measure = 'projection:ObservedMeasure:' + net.id;
const concept = 'projection:KPIConcept:kpi-net-revenue';
const binding = graph.edges.find((x) => x.type === 'IMPLEMENTS' && x.sourceNodeId === measure);
const conflict = graph.edges.find(
  (x) =>
    x.sourceNodeId === measure &&
    x.targetNodeId === 'projection:ObservedMeasure:' + execNet.id &&
    x.type === 'CONFLICTS_WITH',
);
assert.equal(conflict.properties.decision, 'PENDING');
assert.equal(binding.properties.conformance, 'APPROXIMATE');
assert.equal(binding.properties.validationState, 'WARNING');
const netMeasures = e.observedMeasures.filter((m) => m.name === net.name);
assert.equal(netMeasures.length, 3);
assert.equal(net.expression, byId(netMeasures, 'measure-shared-net-revenue').expression);
assert.notEqual(net.expression, execNet.expression);
const relational = e.usageObservations
  .filter((u) => u.measureId === net.id && u.direct)
  .map((u) => u.reportId);
const verifiedReport = byId(e.reports, relational[0]);
assert.deepEqual(relational, ['report-executive-scorecard']);
const reports = (v) => v.nodes.filter((n) => n.kind === 'Report');
const broad = boundedNeighborhood(graph, measure, { depth: 2, limit: 150 });
const usageLens = boundedNeighborhood(graph, measure, {
  depth: 2,
  limit: 150,
  edgeTypes: ['BINDS_TO', 'DISPLAYS', 'SLICES_BY', 'DEPENDS_ON', 'CONFLICTS_WITH'],
});
const displays = boundedNeighborhood(graph, measure, {
  depth: 1,
  direction: 'UPSTREAM',
  edgeTypes: ['DISPLAYS'],
});
const direct = reports(displays).filter((n) =>
  displays.edges.some(
    (edge) =>
      edge.sourceNodeId === n.id &&
      edge.targetNodeId === measure &&
      edge.properties.direct === true,
  ),
);
assert.deepEqual(
  direct.map((n) => n.sourceRecordId),
  relational,
);
assert.equal(broad.coverage.capped, false);
assert.equal(usageLens.coverage.capped, false);
assert.deepEqual([reports(broad).length, reports(usageLens).length, direct.length], [25, 2, 1]);
const routes = reports(broad).map((n) => {
  const path = shortestExplanationPath(broad, measure, n.id);
  return {
    report: n.label,
    route: path.edgeIds.map((id) => byId(broad.edges, id).type).join(' / '),
  };
});
const counts = Object.fromEntries(
  Object.entries(Object.groupBy(routes, (x) => x.route)).map(([k, v]) => [k, v.length]),
);
assert.deepEqual(counts, {
  DISPLAYS: 1,
  'DEFINED_IN / BINDS_TO': 21,
  'SIMILAR_TO / DISPLAYS': 2,
  'CONFLICTS_WITH / DISPLAYS': 1,
});
const pathView = boundedNeighborhood(graph, concept, {
  depth: 3,
  limit: 150,
  direction: 'UPSTREAM',
  edgeTypes: ['HAS_VERSION', 'IMPLEMENTS', 'DISPLAYS'],
});
const path = shortestExplanationPath(pathView, concept, direct[0].id);
assert.deepEqual(
  path.edgeIds.map((id) => byId(pathView.edges, id).type),
  ['HAS_VERSION', 'IMPLEMENTS', 'DISPLAYS'],
);
const limited = boundedNeighborhood(graph, concept, { depth: 3, limit: 2 });
assert.equal(limited.coverage.capped, true);
assert.equal(limited.coverage.state, 'COMPLETE');

function resolveVariant(conceptId, region, date = '2026-07-01', extra = []) {
  return resolveKpiForContext({
    versions: e.contractVersions.filter((v) => v.kpiConceptId === conceptId),
    variants: [...e.variants.filter((v) => v.kpiConceptId === conceptId), ...extra],
    date,
    context: { region },
  });
}
const netContract = resolveVariant('kpi-net-revenue', 'East').contract;
const west = resolveVariant('kpi-win-rate', 'West');
const east = resolveVariant('kpi-win-rate', 'East');
assert.equal(west.variant.id, 'variant-kpi-win-rate-region-2');
assert.equal(east.variant, null);
assert.equal(
  e.implementationBindings.some((x) => x.variantId === west.variant.id),
  false,
);
assert.throws(() => resolveVariant('kpi-win-rate', 'West', '2025-12-31'), GovernanceConflictError);
assert.throws(
  () =>
    resolveVariant('kpi-win-rate', 'West', '2026-07-01', [
      { ...west.variant, id: 'synthetic-tie' },
    ]),
  GovernanceConflictError,
);
assert.equal(e.variants.filter((x) => x.lifecycle === 'APPROVED').length, 96);
assert.equal(e.implementationBindings.filter((x) => x.variantId).length, 0);

console.log(
  JSON.stringify(
    {
      revision,
      node: process.version,
      skipped,
      graphInput: local ? 'study working tree' : 'study commit',
      fixture: {
        measures: e.observedMeasures.length,
        kpis: e.kpiConcepts.length,
        bindings: e.implementationBindings.length,
        approvedVariants: e.variants.filter((x) => x.lifecycle === 'APPROVED').length,
        variantSpecificBindings: 0,
      },
      planner: planner ? runPlanner(planner.createReportDesignPlan) : null,
      reconciliation: {
        committedCounts,
        localCounts,
        example: {
          properties: conflict.properties,
          provenance: conflict.provenance.evidenceState,
          confidence: conflict.provenance.confidence,
        },
      },
      retrieval: {
        allReports: reports(broad).length,
        usageLens: reports(usageLens).map((n) => n.label),
        direct: verifiedReport.name,
        shortestRoutes: counts,
        capExample: limited.coverage,
        kpiPath: path.nodeIds.map((id) => byId(pathView.nodes, id).label),
        routes,
      },
      eligibility: {
        netRevenueModels: netMeasures.map((m) => m.semanticModelId),
        netRevenueBinding: binding.properties,
        contractUnit: netContract.unit,
        measureFormat: net.formatString,
        winRateWest: west.variant.id,
        winRateEast: east.variant,
        westBinding: false,
        preContractAndTieRefused: true,
      },
    },
    null,
    2,
  ),
);
