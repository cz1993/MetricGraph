import { demoLineage } from '@metricgraph/test-fixtures';
import type { McpTool } from '@metricgraph/contracts';
import { readMetadata } from '../../../../tools/mcp/read.js';
import { askDemo, type ToolPreview, type DemoRead } from './mcp-simulation.js';

async function askAboutVisuals(
  load: (tool: McpTool) => Promise<ToolPreview>,
  read: (entry: DemoRead) => void,
  signal: AbortSignal,
  expiresAt: number,
) {
  const answer = await askDemo(
    { topic: 'visuals', model: 'wwi-finance', filter: { period: '', territory: '' }, usage: 'all' },
    { signal, expiresAt, scope: { metricGraph: 'finance', fabricIq: false } },
    { preview: (_model, tool) => load(tool), summary: vi.fn() },
    read,
  );
  if (answer.kind !== 'visuals') throw new Error('Expected visual bindings');
  return answer.matches[0]!;
}
const model = demoLineage('wwi-finance')!;
const measureId = 'wwi-finance-net-revenue';
const preview = (tool: McpTool): ToolPreview => ({
  tool,
  reviewId: null,
  observedAt: model.observedAt,
  result: readMetadata(
    model,
    tool,
    tool === 'mg_resolve_metric' ? { search: 'Net Revenue' } : { measureId },
  ),
});
const load = async (tool: McpTool) => preview(tool);

afterEach(() => vi.restoreAllMocks());
it('builds the answer from WWI tool output and counts visuals once, including those with multiple bindings', async () => {
  const log = vi.fn<(entry: DemoRead) => void>();
  const answer = await askAboutVisuals(
    load,
    log,
    new AbortController().signal,
    Date.now() + 60_000,
  );
  expect(log.mock.calls.map(([entry]) => entry.tool)).toEqual([
    'mg_resolve_metric',
    'mg_trace_business_lineage',
    'mg_assess_change_impact',
  ]);
  expect(answer).toMatchObject({
    count: 4,
    direct: 2,
    partial: false,
    measureId,
    pages: [{ report: 'Revenue review', page: 'Revenue' }],
  });
  expect(answer.pages[0]?.visuals).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: 'Monthly results',
        direct: false,
        via: ['Net Revenue MTD', 'Revenue YoY %'],
      }),
      expect.objectContaining({
        name: 'Cumulative revenue',
        direct: false,
        via: ['Net Revenue YTD'],
      }),
      expect.objectContaining({ name: 'Revenue by territory', direct: true }),
      expect.objectContaining({ name: 'Net revenue KPI', direct: true }),
    ]),
  );
});
it('uses actual bindings, preserves partial coverage and ignores unrelated visuals', async () => {
  const subset = structuredClone(model);
  const report = subset.reports.find((r) =>
    r.visuals.some((v) => v.name === 'Cumulative revenue'),
  )!;
  subset.reports = [report];
  report.coverage = 'PARTIAL';
  report.visuals = report.visuals.filter((v) => v.name === 'Cumulative revenue');
  report.visuals[0]!.name = 'Revised card';
  const answer = await askAboutVisuals(
    async (tool) => ({
      ...preview(tool),
      result: readMetadata(
        subset,
        tool,
        tool === 'mg_resolve_metric' ? { search: 'Net Revenue' } : { measureId },
      ),
    }),
    vi.fn(),
    new AbortController().signal,
    Date.now() + 60000,
  );
  expect(answer).toMatchObject({
    count: 1,
    direct: 0,
    partial: true,
    pages: [{ visuals: [{ name: 'Revised card' }] }],
  });
});
it.each([
  'live',
  'other model',
  'changed snapshot',
  'extra field',
  'real grant',
  'wrong tool',
  'wrong measure',
])('rejects %s before exposing a response', async (issue) => {
  const log = vi.fn<(entry: DemoRead) => void>();
  const bad = async (tool: McpTool) => {
    const data = preview(tool);
    if (tool !== 'mg_trace_business_lineage') return data;
    const result = data.result as {
      model: { id: string };
      coverage: { synthetic: boolean; observedAt: string };
      measure: { id: string };
    };
    switch (issue) {
      case 'live':
        result.coverage.synthetic = false;
        break;
      case 'other model':
        result.model.id = 'unknown';
        break;
      case 'changed snapshot':
        data.observedAt = result.coverage.observedAt = '2001-01-01T00:00:00Z';
        break;
      case 'extra field':
        Object.assign(result, { expression: 'EXCLUDED' });
        break;
      case 'real grant':
        data.reviewId = 'unexpected';
        break;
      case 'wrong tool':
        data.tool = 'unknown';
        break;
      case 'wrong measure':
        result.measure.id = 'different';
        break;
    }
    return data;
  };
  await expect(
    askAboutVisuals(bad, log, new AbortController().signal, Date.now() + 60_000),
  ).rejects.toThrow();
  expect(log).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledWith(expect.objectContaining({ tool: 'mg_resolve_metric' }));
});
it.each(['revoked', 'expired'])(
  'discards an outstanding read when access is %s',
  async (reason) => {
    const now = Date.now();
    const log = vi.fn<(entry: DemoRead) => void>();
    const controller = new AbortController();
    const pending = vi.fn(async (tool: McpTool) => {
      if (reason === 'revoked') controller.abort();
      else vi.spyOn(Date, 'now').mockReturnValue(now + 60000);
      return preview(tool);
    });
    await expect(askAboutVisuals(pending, log, controller.signal, now + 60000)).rejects.toThrow();
    expect(log).not.toHaveBeenCalled();
    expect(pending).toHaveBeenCalledTimes(1);
  },
);
it('performs no read for an already invalid grant', async () => {
  const read = vi.fn(load);
  await expect(
    askAboutVisuals(read, vi.fn(), new AbortController().signal, Date.now()),
  ).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
});
