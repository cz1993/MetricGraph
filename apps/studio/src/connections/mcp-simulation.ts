import { mcpResponseSchemas, type McpTool } from '@metricgraph/contracts';
import {
  filterLabel,
  netId,
  reconcile,
  type RevenueSnapshot,
  type RevenueModel,
} from '../revenue/evidence.js';
import { isAmount, requiredScope, type DemoScope, type Intent } from './revenue-questions.js';

export type ToolPreview = {
  tool: string;
  reviewId: string | null;
  observedAt: string;
  result: unknown;
};
export type DemoRead = {
  tool: McpTool | 'Studio totals';
  model: RevenueModel | 'both';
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
type Trace = ReturnType<typeof mcpResponseSchemas.trace_measure.parse>;
type Usage = ReturnType<typeof mcpResponseSchemas.report_usage.parse>;
type List = ReturnType<typeof mcpResponseSchemas.list_measures.parse>;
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

function verifyInputs(trace: Trace, model: RevenueModel) {
  const expected = ['Gross Sales', 'Returns', 'Discounts'];
  if (model === 'wwi-finance') expected.push('Rebates');
  const inputs = trace.upstream.measures;
  check(
    trace.coverage.state === 'COMPLETE' &&
      inputs.length === expected.length &&
      expected.every((name) =>
        inputs.some(
          (m) => m.name === name && m.id === model + '-' + name.toLowerCase().replaceAll(' ', '-'),
        ),
      ),
  );
}

// No prompt or chat history crosses this boundary. The demo rechecks the grant
// before and after each read, including Studio's separate local reconciliation.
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
  async function call<T extends McpTool>(model: RevenueModel, tool: T) {
    ensureActive();
    check(model === 'wwi-finance' || access.scope !== 'finance');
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
    snapshot = preview.observedAt;
    return result as ReturnType<(typeof mcpResponseSchemas)[T]['parse']>;
  }
  async function traceModel(model: RevenueModel) {
    const trace = await call(model, 'trace_measure');
    read({
      tool: 'trace_measure',
      model,
      summary: isAmount(intent)
        ? trace.upstream.measures.map((m) => m.name).join(' · ')
        : trace.upstream.measures.length +
          ' inputs and ' +
          trace.downstream.measures.length +
          ' dependent measures.',
      payload: trace,
    });
    return trace;
  }
  if (isAmount(intent)) {
    verifyInputs(await traceModel('wwi-finance'), 'wwi-finance');
    verifyInputs(await traceModel('wwi-sales'), 'wwi-sales');
    ensureActive();
    const data = await sources.summary();
    ensureActive();
    const amounts = reconcile(data, intent.filter, snapshot!);
    read({
      tool: 'Studio totals',
      model: 'both',
      summary: 'WWI reconciliation · ' + filterLabel(intent.filter),
      payload: { observedAt: snapshot, ...intent.filter, unit: 'USD cents', ...amounts },
    });
    return { kind: 'amounts' as const, amounts, observedAt: data.observedAt };
  }
  const models: RevenueModel[] =
    intent.model === 'both' ? ['wwi-finance', 'wwi-sales'] : [intent.model];
  if (intent.topic === 'visuals') {
    const matches = [];
    for (const model of models) {
      const list = await call(model, 'list_measures');
      check(list.measures.some((m) => m.id === netId(model) && m.name === 'Net Revenue'));
      read({
        tool: 'list_measures',
        model,
        summary: 'Found Net Revenue among ' + list.measures.length + ' visible measures.',
        payload: list,
      });
      const trace = await traceModel(model);
      const usage = await call(model, 'report_usage');
      const match = visualMatches(list, trace, usage, intent.usage);
      read({
        tool: 'report_usage',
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
      partial: trace.coverage.state === 'PARTIAL',
    });
  }
  return { kind: 'paths' as const, paths, observedAt: snapshot! };
}
export type DemoAnswer = Awaited<ReturnType<typeof askDemo>>;
