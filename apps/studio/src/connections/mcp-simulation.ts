import { mcpResponseSchemas, type McpTool } from '@metricgraph/contracts';
import {
  filterLabel,
  modelName,
  rebateId,
  netId,
  reconcile,
  type RevenueSnapshot,
  type RevenueModel,
} from '../revenue/evidence.js';
import { isAmount, requiredScope, type DemoScope, type Intent } from './revenue-questions.js';

export type ToolPreview = {
  comparison?: { modelId: string; observedAt: string };
  tool: string;
  reviewId: string | null;
  observedAt: string;
  result: unknown;
};
type MetricRead = {
  tool: McpTool;
  model: RevenueModel | 'both';
  summary: string;
  payload: unknown;
};
export type DemoRead =
  | (MetricRead & { provider: 'MetricGraph' })
  | {
      provider: 'Microsoft Fabric IQ';
      tool: 'GetSemanticModelSchema' | 'ExecuteQuery';
      model: RevenueModel;
      summary: string;
      payload: unknown;
    };
type Access = {
  signal: AbortSignal;
  expiresAt: number;
  scope: DemoScope;
  observedAt?: string;
};
type Sources = {
  preview: (model: RevenueModel, tool: McpTool) => Promise<ToolPreview>;
  summary: () => Promise<RevenueSnapshot>;
};
function check(condition: unknown): asserts condition {
  if (!condition)
    throw new Error('The sample evidence does not match the requested model and measure.');
}
type Trace = ReturnType<typeof mcpResponseSchemas.mg_trace_business_lineage.parse>;
type Usage = ReturnType<typeof mcpResponseSchemas.mg_assess_change_impact.parse>;
type List = ReturnType<typeof mcpResponseSchemas.mg_resolve_metric.parse>;
function visualMatches(list: List, trace: Trace, usage: Usage, mode: Intent['usage']) {
  const metricId = trace.measure.id;
  const dependents = new Map(trace.downstream.measures.map((m) => [m.id, m.name]));
  const groups = new Map<
    string,
    {
      report: string;
      page: string;
      visuals: Array<{ id: string; name: string; type: string; direct: boolean; via: string[] }>;
    }
  >();
  for (const report of usage.reports) {
    for (const visual of report.visuals) {
      const measures = visual.fields.filter((f) => f.kind === 'MEASURE');
      const direct = measures.some((f) => f.id === metricId);
      const via = [
        ...new Set(measures.flatMap((f) => (dependents.has(f.id) ? [dependents.get(f.id)!] : []))),
      ];
      if (!direct && !via.length) continue;
      if ((mode === 'direct' && !direct) || (mode === 'indirect' && direct)) continue;
      const key = JSON.stringify([report.id, visual.page.id]);
      if (!groups.has(key))
        groups.set(key, { report: report.name, page: visual.page.name, visuals: [] });
      const group = groups.get(key)!;
      if (!group.visuals.some((v) => v.id === visual.id))
        group.visuals.push({ id: visual.id, name: visual.name, type: visual.type, direct, via });
    }
  }
  const pages = [...groups.values()];
  const visuals = pages.flatMap((p) => p.visuals);
  const count = visuals.length;
  const direct = visuals.filter((v) => v.direct).length;
  const partial =
    [list, trace, usage].some((r) => r.coverage.state === 'PARTIAL') ||
    usage.reports.some((r) => r.coverage === 'PARTIAL');
  return { pages, count, direct, partial, measureId: metricId };
}

// This adapter maps a validated fixture to single-model responses. The
// connector itself cannot receive query arguments or execute a DAX query.
function simulateFabricIq(
  data: RevenueSnapshot,
  intent: Intent,
  models: RevenueModel[],
  snapshot: string | undefined,
  ensureActive: () => void,
  read: (event: DemoRead) => void,
) {
  check(Number.isFinite(Date.parse(data.observedAt)));
  const amounts = reconcile(data, intent.filter, snapshot ?? data.observedAt);
  // Microsoft queries target individual models. Only project the measures
  // requested in this turn into the simulated client's response and activity.
  const totals = models.map((model) => {
    ensureActive();
    const includeRebates = model === 'wwi-finance' && isAmount(intent);
    const measures = includeRebates ? ['Net Revenue', 'Rebates'] : ['Net Revenue'];
    const context = { model, observedAt: data.observedAt, simulated: true };
    read({
      provider: 'Microsoft Fabric IQ',
      model,
      tool: 'GetSemanticModelSchema',
      summary: modelName(model) + ' · ' + measures.join(', '),
      payload: { ...context, measures, filters: ['Month', 'Territory'] },
    });
    ensureActive();
    const cents = model === 'wwi-finance' ? amounts.finance : amounts.sales;
    read({
      provider: 'Microsoft Fabric IQ',
      model,
      tool: 'ExecuteQuery',
      summary: 'Net Revenue · ' + filterLabel(intent.filter),
      payload: {
        ...context,
        filter: intent.filter,
        unit: 'USD cents',
        values: { 'Net Revenue': cents, ...(includeRebates ? { Rebates: amounts.rebates } : {}) },
      },
    });
    return { model, cents };
  });
  ensureActive();
  if (intent.topic === 'total')
    return { kind: 'total' as const, totals, observedAt: data.observedAt };
  const [finance, sales] = totals;
  check(finance && sales && sales.cents - finance.cents === amounts.rebates);
  return {
    kind: 'amounts' as const,
    amounts: { finance: finance.cents, sales: sales.cents, rebates: amounts.rebates },
    observedAt: data.observedAt,
  };
}

// No prompts or history cross this boundary. The browser simulates Fabric IQ
// from a checked WWI aggregate fixture. It never opens a Microsoft connection.
export async function askDemo(
  intent: Intent,
  access: Access,
  sources: Sources,
  read: (event: DemoRead) => void,
) {
  function ensureActive() {
    access.signal.throwIfAborted();
    if (Date.now() >= access.expiresAt) throw new Error('Demo access expired.');
    check(requiredScope(access.scope, intent) === access.scope);
  }
  let snapshot = access.observedAt;
  const versions = new Map<RevenueModel, string>();
  function metric(event: MetricRead) {
    ensureActive();
    read({ ...event, provider: 'MetricGraph' });
  }
  async function call<T extends McpTool>(model: RevenueModel, tool: T) {
    ensureActive();
    check(
      access.scope.metricGraph !== 'off' &&
        (model === 'wwi-finance' || access.scope.metricGraph === 'both'),
    );
    const preview = await sources.preview(model, tool);
    ensureActive();
    check(preview.tool === tool && preview.reviewId === null);
    const result = mcpResponseSchemas[tool].parse(preview.result);
    check(
      result.model.id === model &&
        result.coverage.synthetic &&
        result.coverage.observedAt === preview.observedAt &&
        (!snapshot || snapshot === preview.observedAt),
    );
    if ('measure' in result)
      check(result.measure.id === netId(model) && result.measure.name === 'Net Revenue');
    check(!versions.has(model) || versions.get(model) === result.evidence.snapshotId);
    versions.set(model, result.evidence.snapshotId);
    snapshot = preview.observedAt;
    return result as ReturnType<(typeof mcpResponseSchemas)[T]['parse']>;
  }
  async function traceModel(model: RevenueModel) {
    const trace = await call(model, 'mg_trace_business_lineage');
    metric({
      tool: 'mg_trace_business_lineage',
      model,
      summary:
        trace.upstream.measures.length +
        ' inputs and ' +
        trace.downstream.measures.length +
        ' dependent measures.',
      payload: trace,
    });
    return trace;
  }
  const models: RevenueModel[] =
    intent.model === 'both' ? ['wwi-finance', 'wwi-sales'] : [intent.model];
  ensureActive();
  if (isAmount(intent) || intent.topic === 'definitions') {
    check(access.scope.metricGraph === 'both' && intent.model === 'both');
    const tool = intent.topic === 'definitions' ? 'mg_compare_definitions' : 'mg_explain_variance';
    const comparison = await call('wwi-finance', tool);
    const { peer, sharedInputs, primaryOnlyInputs, comparisonOnlyInputs } = comparison;
    check(
      peer.model.id === 'wwi-sales' &&
        peer.measure.id === netId('wwi-sales') &&
        peer.measure.name === 'Net Revenue' &&
        peer.coverage.synthetic &&
        peer.evidence.status === 'OBSERVED' &&
        peer.coverage.observedAt === snapshot &&
        peer.coverage.state === 'COMPLETE' &&
        comparison.coverage.state === 'COMPLETE' &&
        comparison.evidence.status === 'OBSERVED' &&
        comparison.definitionMatch === 'DIFFERENT' &&
        comparison.changedInputs.length === 0 &&
        sharedInputs.length === 3 &&
        ['Gross Sales', 'Returns', 'Discounts'].every((n) => sharedInputs.includes(n)) &&
        primaryOnlyInputs.length === 1 &&
        primaryOnlyInputs[0] === 'Rebates' &&
        comparisonOnlyInputs.length === 0 &&
        (!('explanation' in comparison) || comparison.explanation === 'DEFINITION_DIFFERENCE'),
    );
    metric({
      tool,
      model: 'both',
      summary: 'Only Finance includes the Rebates measure.',
      payload: comparison,
    });
    if (intent.topic === 'definitions')
      return {
        kind: 'definitions' as const,
        sharedInputs,
        primaryOnlyInputs,
        observedAt: snapshot,
      };
    const graph = await call('wwi-finance', 'mg_get_evidence_graph');
    check(
      !graph.truncated &&
        graph.evidence.status === 'OBSERVED' &&
        graph.edges.some(
          (e) =>
            e.from === 'measure:' + netId('wwi-finance') &&
            e.to === 'measure:' + rebateId &&
            e.kind === 'DEPENDS_ON',
        ),
    );
    metric({
      tool: 'mg_get_evidence_graph',
      model: 'wwi-finance',
      summary: 'Verified the Net Revenue → Rebates dependency.',
      payload: graph,
    });
  }
  if (isAmount(intent) || intent.topic === 'total') {
    ensureActive();
    check(access.scope.fabricIq);
    const data = await sources.summary();
    ensureActive();
    return simulateFabricIq(data, intent, models, snapshot, ensureActive, read);
  }
  if (intent.topic === 'governance' || intent.topic === 'drift') {
    const records = [];
    for (const model of models) {
      if (intent.topic === 'governance') {
        const tool = 'mg_get_governance_evidence';
        const result = await call(model, tool);
        const { governance } = result;
        check(governance.measureId === netId(model) && governance.observedAt === snapshot);
        // The WWI fixture has no approved binding or completed validation.
        check(!governance.approvalIds.length && governance.status !== 'APPROVED');
        const label = governance.status === 'IN_REVIEW' ? 'In review' : 'Approval unverified';
        metric({ tool, model, summary: label + ' · No verified approval.', payload: result });
        records.push({ model, label });
      } else {
        const tool = 'mg_detect_definition_drift';
        const result = await call(model, tool);
        check(result.status === 'BASELINE_REQUIRED' && result.baseline === null);
        metric({ tool, model, summary: 'No earlier WWI snapshot available.', payload: result });
        records.push({ model, label: 'Baseline required' });
      }
    }
    return { kind: 'records' as const, records, observedAt: snapshot! };
  }
  if (intent.topic === 'visuals') {
    const matches = [];
    for (const model of models) {
      const list = await call(model, 'mg_resolve_metric');
      check(list.measures.some((m) => m.id === netId(model) && m.name === 'Net Revenue'));
      metric({
        tool: 'mg_resolve_metric',
        model,
        summary: 'Found Net Revenue among ' + list.measures.length + ' visible measures.',
        payload: list,
      });
      const trace = await traceModel(model);
      const usage = await call(model, 'mg_assess_change_impact');
      const match = visualMatches(list, trace, usage, intent.usage);
      metric({
        tool: 'mg_assess_change_impact',
        model,
        summary:
          'Matched ' + match.count + ' Power BI visual' + (match.count === 1 ? '' : 's') + '.',
        payload: usage,
      });
      matches.push({ model, ...match });
    }
    return { kind: 'visuals' as const, matches, observedAt: snapshot! };
  }
  const paths = [];
  for (const model of models) {
    const trace = await traceModel(model);
    const measures =
      intent.topic === 'inputs' ? trace.upstream.measures : trace.downstream.measures;
    paths.push({
      model,
      names: measures.map((m) => m.name),
      origins: trace.sources.steps.filter((s) => s.kind === 'Source').length,
      transformations: trace.sources.steps.filter((s) => s.kind === 'Transformation').length,
      partial: trace.coverage.state === 'PARTIAL',
    });
  }
  return { kind: 'paths' as const, paths, observedAt: snapshot! };
}
export type DemoAnswer = Awaited<ReturnType<typeof askDemo>>;
