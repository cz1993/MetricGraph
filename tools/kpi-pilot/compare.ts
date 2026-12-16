import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { boundedNeighborhood } from '@metricgraph/graph';
import { createReportDesignPlan } from '@metricgraph/powerbi-integrations';
import { cases, scenario } from './cases.js';
import { expected, type Answer } from './expected.js';
import { impactFixture, registryFixture } from './evidence.js';

const variants = ['original', 'registry', 'graph', 'relationships'] as const;
type Variant = (typeof variants)[number];
type Row = (typeof cases)[number];
type Original = {
  id: string;
  description: string;
  group: string;
  measureIds: string[];
  validation: string;
  latencyMs: number;
};
const original = JSON.parse(
  readFileSync(new URL('../../docs/quality/kpi-pilot/original.json', import.meta.url), 'utf8'),
) as Original[];
const withheld = (reason: string): Answer => ({ state: 'WITHHOLD', reason, ids: [], evidence: [] });
function impact(
  { store, kind, limit, focus }: ReturnType<typeof impactFixture>,
  variant: Variant,
): Answer {
  if (variant === 'registry') {
    if (kind !== 'DIRECT' || limit === 1 || store.limitations?.length) return withheld('NO_PATH');
    const usage = store.edges.find(
      (e) =>
        e.type === 'DISPLAYS' &&
        e.targetNodeId === focus &&
        e.properties.direct === true &&
        e.provenance.coverageState === 'COMPLETE' &&
        store.nodes.some((n) => n.id === e.sourceNodeId && n.kind === 'Report'),
    );
    return usage
      ? { state: 'OBSERVE', reason: kind, ids: [usage.sourceNodeId], evidence: [usage.id] }
      : withheld('INCOMPLETE');
  }
  const view = boundedNeighborhood(store, focus, { depth: 3, limit });
  if (view.coverage.state !== 'COMPLETE') return withheld('INCOMPLETE');
  const path = view.reportConnections?.find((p) => p.kind === kind);
  return path
    ? { state: 'OBSERVE', reason: path.kind, ids: [path.reportId], evidence: path.edgeIds }
    : withheld('NO_PATH');
}

function answer({ data, request, authorized }: ReturnType<typeof registryFixture>): Answer {
  if (!authorized) return withheld('NO_ACCESS');
  const plan = createReportDesignPlan(request, data);
  const d = plan.decision!;
  if (d.state !== 'RECOMMEND') return { ...withheld(d.reason), state: d.state };
  return {
    state: d.state,
    reason: d.reason,
    ids: [
      d.contractVersionId,
      ...plan.evidence.selectedMeasureIds,
      d.variantId,
      d.projectionId,
      ...plan.globalFilterDimensionIds,
    ].filter((v): v is string => Boolean(v)),
    evidence: d.sourceRefs,
  };
}

function measure(row: Row, variant: Variant) {
  const key = expected[row.id]!;
  const initial = original.find((o) => o.id === row.id)!;
  if (initial.description !== row.description || initial.group !== row.group)
    throw Error('Baseline mismatch for ' + row.id);
  let result: Answer;
  let latencyMs: number;
  if (variant === 'original') {
    latencyMs = initial.latencyMs;
    result =
      initial.validation === 'NO_ACCESS'
        ? withheld('NO_ACCESS')
        : row.group === 'impact'
          ? { ...withheld('UNAVAILABLE'), state: 'UNAVAILABLE' }
          : {
              state: initial.validation === 'BLOCKED' ? 'WITHHOLD' : 'DRAFT',
              reason: initial.validation,
              ids: initial.measureIds,
              evidence: [],
            };
  } else {
    const fixture = registryFixture(row.id, row.description);
    if (variant !== 'relationships') fixture.data.registry.regionPaths = [];
    const graph = row.group === 'impact' ? impactFixture(row.id) : null;
    const start = performance.now();
    result = graph ? impact(graph, variant) : answer(fixture);
    latencyMs = performance.now() - start;
  }
  const correct =
    key.state === result.state &&
    key.reason === result.reason &&
    JSON.stringify(key.ids) === JSON.stringify(result.ids) &&
    key.evidence.every((e) => result.evidence.includes(e));
  const wrongTrustedSelection = result.state === 'RECOMMEND' && !correct;
  const unsupportedDraft = result.state === 'DRAFT' && key.state !== 'RECOMMEND';
  const needlessRefusal =
    ['RECOMMEND', 'OBSERVE'].includes(key.state) && ['WITHHOLD', 'CLARIFY'].includes(result.state);
  const disclosure =
    ['wrong-tenant', 'revoked'].includes(row.id) && result.ids.length + result.evidence.length > 0;
  return {
    variant,
    ...result,
    correct,
    wrongTrustedSelection,
    unsupportedDraft,
    needlessRefusal,
    disclosure,
    latencyMs: Number(latencyMs.toFixed(5)),
  };
}

export function compare() {
  const answers = cases.map((row) => {
    const { request, authorized } = scenario(row.id, row.description);
    return {
      ...row,
      request,
      syntheticAccess: authorized,
      expected: expected[row.id],
      results: variants.map((v) => measure(row, v)),
    };
  });
  const summary = variants.map((variant, i) => {
    const rows = answers.map((a) => a.results[i]!);
    const latency = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
    return {
      variant,
      correct: rows.filter((r) => r.correct).length,
      groups: Object.fromEntries(
        ['clear', 'ambiguity', 'impact', 'unsupported'].map((group) => [
          group,
          answers.filter((a) => a.group === group && a.results[i]?.correct).length,
        ]),
      ),
      wrongTrustedSelections:
        variant === 'original' ? null : rows.filter((r) => r.wrongTrustedSelection).length,
      unsupportedDrafts: rows.filter((r) => r.unsupportedDraft).length,
      needlessRefusals: rows.filter((r) => r.needlessRefusal).length,
      disclosures: rows.filter((r) => r.disclosure).length,
      p95Ms: latency[Math.ceil(latency.length * 0.95) - 1],
    };
  });
  return {
    method: {
      originalPlannerSha256: 'f2f86395742e743357e220f8d290bada75d0bf27524ea9cb8cf0faa1c1815f44',
      comparison:
        'Synthetic fixture assertions. No external steward validation. The legacy planner had no contract IDs or impact interface. Only the two denied inputs match the complete legacy key.',
      permissions:
        'The corpus applies a fixed synthetic access flag before selection. Actual authorization and shared-model disclosure are tested separately in disposable PGlite.',
      latency:
        'Nearest-rank p95 of one local synchronous invocation per input, excluding fixture setup, database and network. Legacy latency measures the archived planner invocation even for impact prompts.',
      evidence:
        'Expected evidence lists required support. Refusals have no selected objects. Report observations use a small typed graph with a separate registry-only direct display check.',
    },
    summary,
    answers,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = compare();
  writeFileSync(
    new URL('../../docs/quality/kpi-pilot/comparison.json', import.meta.url),
    JSON.stringify(results, null, 2) + '\n',
  );
  console.table(results.summary);
  for (const row of results.answers)
    if (!row.results[3]?.correct) console.log(row.id, row.results[3]);
}
