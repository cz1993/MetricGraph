import { mcpResponseSchemas, type McpTool } from '@metricgraph/contracts';

export const demoSelection = { scopeId: 'scope-enterprise-demo', modelId: 'wwi-finance' };
export const question = 'Which Power BI visuals depend on Net Revenue?';
const metricId = 'wwi-finance-net-revenue';

export type ToolPreview = {
  tool: string;
  reviewId: string | null;
  observedAt: string;
  result: unknown;
};
export type DemoRead = { tool: McpTool; summary: string; payload: unknown };
export type DemoAnswer = Awaited<ReturnType<typeof askAboutVisuals>>;

function check(condition: unknown): asserts condition {
  if (!condition)
    throw new Error('The sample evidence does not match the requested model and measure.');
}

// Only the three sample previews are needed. The question never goes to an AI or grant endpoint.
export async function askAboutVisuals(
  load: (tool: McpTool) => Promise<ToolPreview>,
  read: (event: DemoRead) => void,
  signal: AbortSignal,
  expiresAt: number,
) {
  function ensureActive() {
    signal.throwIfAborted();
    if (Date.now() >= expiresAt) throw new Error('Demo access expired.');
  }
  let snapshot: string | undefined;
  async function call(tool: McpTool) {
    ensureActive();
    const preview = await load(tool);
    ensureActive();
    check(preview.tool === tool && preview.reviewId === null);
    const result = mcpResponseSchemas[tool].parse(preview.result);
    check(
      result.model.id === demoSelection.modelId &&
        result.coverage.synthetic &&
        result.coverage.observedAt === preview.observedAt &&
        (!snapshot || snapshot === preview.observedAt),
    );
    snapshot = preview.observedAt;
    return result;
  }
  const list = await call('list_measures');
  check('measures' in list);
  const metric = list.measures.find((m) => m.id === metricId && m.name === 'Net Revenue');
  check(metric);
  read({
    tool: 'list_measures',
    summary: 'Found Net Revenue among ' + list.measures.length + ' visible measures.',
    payload: list,
  });

  const trace = await call('trace_measure');
  check('downstream' in trace && trace.measure.id === metric.id);
  const dependents = new Map(trace.downstream.measures.map((m) => [m.id, m.name]));
  read({
    tool: 'trace_measure',
    summary: 'Found ' + dependents.size + ' dependent measures.',
    payload: trace,
  });

  const usage = await call('report_usage');
  check('reports' in usage && usage.measure.id === metric.id);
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
      const direct = measures.some((f) => f.id === metric.id);
      const via = [
        ...new Set(measures.flatMap((f) => (dependents.has(f.id) ? [dependents.get(f.id)!] : []))),
      ];
      if (!direct && !via.length) continue;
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
  ensureActive();
  read({
    tool: 'report_usage',
    summary: 'Matched ' + count + ' Power BI visual' + (count === 1 ? '' : 's') + '.',
    payload: usage,
  });
  return {
    pages,
    count,
    direct,
    partial,
    observedAt: usage.coverage.observedAt,
    measureId: metric.id,
  };
}
