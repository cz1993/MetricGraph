import { demoLineage, wwiData } from '@metricgraph/test-fixtures';
import { mcpResponseSchemas, type McpTool } from '@metricgraph/contracts';
import { readMetadata, previewArguments } from '../../../../tools/mcp/read.js';
import {
  netId,
  reconcile,
  revenueDefinition,
  revenueGraph,
  type RevenueModel,
} from '../revenue/evidence.js';
import { askDemo, type DemoRead } from './mcp-simulation.js';
import {
  compareQuestion,
  interpret,
  question,
  suggestions,
  type Intent,
} from './revenue-questions.js';

function intent(text: string, previous?: Intent) {
  const result = interpret(text, previous);
  if (typeof result === 'string') throw new Error(text + ' · ' + result);
  return result;
}
const visuals = intent(question);
const comparison = intent(compareQuestion, visuals);
const may = intent('What about May 2016?', comparison);
const southwest = intent('And in the Southwest?', may);
const { observedAt } = demoLineage('wwi-finance')!;
const sample = { ...wwiData, observedAt };
const access = () => ({
  expiresAt: Date.now() + 60000,
  signal: new AbortController().signal,
  scope: { metricGraph: 'both', fabricIq: true } as const,
});
function sources() {
  return {
    preview: vi.fn(async (id: RevenueModel, tool: McpTool) => {
      const model = demoLineage(id)!;
      return {
        reviewId: null,
        tool,
        observedAt,
        result: readMetadata(
          model,
          tool,
          previewArguments(model, tool, netId(id), demoLineage('wwi-sales')!),
          { comparison: demoLineage('wwi-sales')! },
        ),
      };
    }),
    summary: vi.fn(async () => sample),
  };
}

it('keeps model, date and territory across turns and resets each filter explicitly', () => {
  expect(visuals).toMatchObject({ topic: 'visuals', model: 'wwi-finance' });
  expect(comparison).toMatchObject({ topic: 'comparison', model: 'both' });
  expect(southwest).toMatchObject({
    topic: 'comparison',
    filter: { period: '2016-05', territory: 'Southwest' },
  });
  expect(intent('same for April', southwest).filter).toEqual({
    period: '2016-04',
    territory: 'Southwest',
  });
  expect(intent('all territories', southwest).filter).toEqual(may.filter);
  expect(intent('Show the full sample', southwest)).toEqual(comparison);
  expect(intent('What about 2015 in New England?', southwest).filter).toEqual({
    period: '2015',
    territory: 'New England',
  });
  expect(intent('How big is the gap?', southwest)).toEqual(southwest);
  expect(intent('Show the evidence in Graph Explorer', southwest)).toEqual({
    ...southwest,
    evidenceOnly: true,
  });
  expect(intent('Which reports are affected?', comparison)).toMatchObject({
    model: 'both',
    topic: 'visuals',
  });
  expect(intent('Why do Finance and Sales report different Net Revenue?')).toEqual(comparison);
  expect(intent('Show rebates', southwest)).toMatchObject({
    topic: 'rebates',
    filter: southwest.filter,
  });
  expect(intent('What if Sales deducted rebates?', southwest)).toMatchObject({
    topic: 'alignment',
    filter: southwest.filter,
  });
  expect(intent('what about Sales?', visuals)).toMatchObject({
    topic: 'visuals',
    model: 'wwi-sales',
  });
  for (const previous of [
    undefined,
    visuals,
    comparison,
    may,
    southwest,
    intent('What does it depend on?', visuals),
  ]) {
    for (const option of suggestions(previous))
      expect(typeof interpret(option, previous), option).toBe('object');
  }
});
it.each([
  'Forecast profit in Sales',
  'how much did we spend?',
  'Delete the reports',
  'Who owns Net Revenue?',
  'Inventory by month',
  'What about June 2016?',
  'Net Revenue in Q1 2016',
  'What about Canada?',
  'Compare 2014 to 2015',
  'January and May 2016',
  'Compare Southwest vs External',
  '2016-99',
  'May 2016 in London',
  'How big is the gap in London?',
  'Why is Net Revenue different between Finance and Sales in California?',
  'Which visuals use Rebates?',
  'Which visuals rely on Booked Sales?',
  'What measures depend on discounts?',
  'Which visuals use Order Volume?',
  'How are returns calculated?',
  '2027',
])('asks for clarification instead of silently generalizing %s', (text) => {
  expect(typeof interpret(text, comparison)).toBe('string');
});
it('keeps valid territories and pronouns distinct from unsupported names, even after filtering', () => {
  expect(interpret('How big is the gap in London?', southwest)).toMatch(/Choose one WWI territory/);
  expect(interpret('Which visuals use Rebates?', southwest)).toMatch(/Net Revenue only/);
  expect(intent('Which visuals use it?', southwest)).toMatchObject({
    topic: 'visuals',
    model: 'both',
  });
  expect(intent('Which visuals use the Sales Net Revenue measure?')).toMatchObject({
    topic: 'visuals',
    model: 'wwi-sales',
  });
  expect(
    intent('Why is Net Revenue different in Finance and Sales in Great Lakes?').filter.territory,
  ).toBe('Great Lakes');
  expect(intent('How can I see the DAX?', comparison).topic).toBe('inputs');
  expect(intent('Where is the evidence?', comparison).evidenceOnly).toBe(true);
});
it('uses both verified dependencies and the separately disclosed reconciliation in cents', async () => {
  const input = sources(),
    log = vi.fn<(event: DemoRead) => void>();
  const answer = await askDemo(comparison, access(), input, log);
  expect(input.preview.mock.calls).toEqual([
    ['wwi-finance', 'mg_explain_variance'],
    ['wwi-finance', 'mg_get_evidence_graph'],
  ]);
  expect(log.mock.calls.map(([r]) => r.tool)).toEqual([
    'mg_explain_variance',
    'mg_get_evidence_graph',
    'GetSemanticModelSchema',
    'ExecuteQuery',
    'GetSemanticModelSchema',
    'ExecuteQuery',
  ]);
  expect(log.mock.calls.at(-1)?.[0].payload).not.toHaveProperty('rows');
  expect(answer).toMatchObject({
    kind: 'amounts',
    amounts: { sales: 16838624960, finance: 16753773510, rebates: 84851450 },
    observedAt,
  });
  expect(await askDemo(may, access(), input, log)).toMatchObject({ amounts: { rebates: 2435940 } });
  expect(await askDemo(southwest, access(), input, log)).toMatchObject({
    amounts: { sales: 63536728, rebates: 247828, finance: 63288900 },
  });
});
it('scopes follow-up visuals, inputs and dependent measures to the requested models', async () => {
  const input = sources();
  for (const [text, model, count] of [
    ['Which are indirect?', 'wwi-finance', 2],
    ['Which Sales visuals are direct?', 'wwi-sales', 4],
  ] as const) {
    expect(await askDemo(intent(text, visuals), access(), input, vi.fn())).toMatchObject({
      kind: 'visuals',
      matches: [{ model, count }],
    });
  }
  expect(
    await askDemo(intent('What feeds it upstream?', comparison), access(), input, vi.fn()),
  ).toMatchObject({
    kind: 'paths',
    paths: [
      { names: ['Gross Sales', 'Returns', 'Discounts', 'Rebates'] },
      { names: ['Gross Sales', 'Returns', 'Discounts'] },
    ],
  });
  expect(
    await askDemo(intent('Which measures depend on it?', visuals), access(), input, vi.fn()),
  ).toMatchObject({
    paths: [{ names: expect.arrayContaining(['Net Revenue MTD', 'Revenue YoY %']) }],
  });
});
it('cannot start cross-model reads before opt-in or carry a different snapshot into a follow-up', async () => {
  const input = sources(),
    log = vi.fn();
  await expect(
    askDemo(
      comparison,
      { ...access(), scope: { metricGraph: 'finance', fabricIq: false } },
      input,
      log,
    ),
  ).rejects.toThrow();
  await expect(
    askDemo(
      intent('Which Sales visuals?', visuals),
      { ...access(), scope: { metricGraph: 'finance', fabricIq: false } },
      input,
      log,
    ),
  ).rejects.toThrow();
  expect(input.preview).not.toHaveBeenCalled();
  await expect(
    askDemo(comparison, { ...access(), observedAt: '2000-01-01T00:00:00Z' }, input, log),
  ).rejects.toThrow();
  expect(log).not.toHaveBeenCalled();
  expect(input.summary).not.toHaveBeenCalled();
});
it('rejects a partial or changed definition and ignores an aggregate response after revocation', async () => {
  for (const problem of ['partial', 'missing rebate']) {
    const input = sources();
    const finance = structuredClone(await input.preview('wwi-finance', 'mg_explain_variance'));
    const result = mcpResponseSchemas.mg_explain_variance.parse(finance.result);
    if (problem === 'partial') result.coverage.state = 'PARTIAL';
    else result.primaryOnlyInputs.pop();
    input.preview.mockResolvedValueOnce({ ...finance, result });
    await expect(askDemo(comparison, access(), input, vi.fn())).rejects.toThrow();
    expect(input.summary).not.toHaveBeenCalled();
  }
  const controller = new AbortController(),
    log = vi.fn();
  const input = sources();
  input.summary.mockImplementationOnce(async () => {
    controller.abort();
    return sample;
  });
  await expect(
    askDemo(comparison, { ...access(), signal: controller.signal }, input, log),
  ).rejects.toThrow();
  expect(log).toHaveBeenCalledTimes(2);
});
it('keeps graph links scoped and rejects changed formulas, sample versions and inconsistent aggregates', () => {
  const graph = revenueGraph('wwi-finance', 'rebates', observedAt, southwest.filter);
  const params = new URL(graph, 'https://example.invalid').searchParams;
  expect(Object.fromEntries(params)).toMatchObject({
    modelId: 'wwi-finance',
    measureId: 'wwi-finance-rebates',
    snapshot: observedAt,
    up: '1',
    evidence: 'rebates',
    period: '2016-05',
    territory: 'Southwest',
  });
  expect(revenueDefinition(demoLineage('wwi-finance')!, 'wwi-finance', observedAt)).toContain(
    '[Rebates]',
  );
  const changed = structuredClone(demoLineage('wwi-sales')!);
  changed.measures[0]!.expression += ' - [Rebates]';
  expect(() => revenueDefinition(changed, 'wwi-sales', observedAt)).toThrow();
  expect(() => reconcile(sample, may.filter, 'other')).toThrow();
  const broken = structuredClone(sample);
  broken.rows[0]![9]++;
  expect(() => reconcile(broken, may.filter, observedAt)).toThrow();
  expect(() =>
    reconcile({ ...sample, rows: sample.rows.slice(1) }, may.filter, observedAt),
  ).toThrow();
});

it('routes total-only prompts to Fabric IQ and confines responses to the requested model', async () => {
  const input = sources(),
    log = vi.fn<(event: DemoRead) => void>();
  const turn = intent('What was Finance Net Revenue in May 2016?');
  const microsoft = { ...access(), scope: { metricGraph: 'off', fabricIq: true } as const };
  const result = await askDemo(turn, microsoft, input, log);
  expect(result).toMatchObject({
    kind: 'total',
    totals: [{ model: 'wwi-finance', cents: 483119999 }],
  });
  expect(input.preview).not.toHaveBeenCalled();
  expect(log.mock.calls.map(([r]) => [r.provider, r.tool])).toEqual([
    ['Microsoft Fabric IQ', 'GetSemanticModelSchema'],
    ['Microsoft Fabric IQ', 'ExecuteQuery'],
  ]);
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/Rebates|wwi-sales|rows/);
  expect(intent('What about Sales?', turn)).toMatchObject({
    topic: 'total',
    model: 'wwi-sales',
    filter: turn.filter,
  });
  await expect(askDemo(comparison, microsoft, input, log)).rejects.toThrow();
  expect(input.summary).toHaveBeenCalledTimes(1);
  expect(input.preview).not.toHaveBeenCalled();
});
it('keeps approval, definitions and drift in MetricGraph without querying data', async () => {
  const input = sources(),
    log = vi.fn<(event: DemoRead) => void>();
  const metadata = { ...access(), scope: { metricGraph: 'both', fabricIq: false } as const };
  const definitions = intent('Compare the Finance and Sales definitions of Net Revenue');
  expect(await askDemo(definitions, metadata, input, log)).toMatchObject({
    kind: 'definitions',
    primaryOnlyInputs: ['Rebates'],
  });
  const approval = intent('Is either definition approved for board reporting?', definitions);
  expect(await askDemo(approval, metadata, input, log)).toMatchObject({
    kind: 'records',
    records: [{ label: 'Approval unverified' }, { label: 'Approval unverified' }],
  });
  const drift = intent('When did the definitions diverge?', approval);
  expect(await askDemo(drift, metadata, input, log)).toMatchObject({
    kind: 'records',
    records: [{ label: 'Baseline required' }, { label: 'Baseline required' }],
  });
  expect(
    log.mock.calls.every(([r]) => r.provider === 'MetricGraph' && r.tool.startsWith('mg_')),
  ).toBe(true);
  expect(input.summary).not.toHaveBeenCalled();
  await expect(askDemo(comparison, metadata, input, log)).rejects.toThrow();
  expect(input.summary).not.toHaveBeenCalled();
});

it('separates impact, history and write prompts from query requests', () => {
  expect(
    intent('Which Power BI visuals would break if we changed Net Revenue?', comparison).topic,
  ).toBe('visuals');
  expect(intent('When did Net Revenue change?', comparison).topic).toBe('drift');
  expect(intent('Has Net Revenue changed since the last scan?', comparison).topic).toBe('drift');
  expect(intent('How is Net Revenue calculated in Finance and Sales?').topic).toBe('inputs');
  for (const q of [
    'Approve Net Revenue for board reporting',
    'Change Net Revenue',
    'Certify both definitions',
  ])
    expect(typeof interpret(q, comparison)).toBe('string');
});
