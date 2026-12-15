import { demoEvidence } from '@metricgraph/test-fixtures';
import { resolveGovernedKpi as resolve, type KpiQuestion } from './resolve.js';

const question: KpiQuestion = {
  description: 'Show Gross Sales.',
  semanticModelId: 'model-finance',
  effectiveDate: '2026-08-04',
};
const fixture = () => structuredClone(demoEvidence('model-finance')!);
it('uses the scoped definition and requires the correct variant even when the base passed', () => {
  const data = demoEvidence('model-sales')!;
  const input = { ...question, description: 'Win Rate', semanticModelId: 'model-sales' };
  expect(resolve(input, data)).toMatchObject({ state: 'CLARIFY', reason: 'CONTEXT_REQUIRED' });
  expect(resolve({ ...input, businessContext: { region: 'West' } }, data)).toMatchObject({
    state: 'WITHHOLD',
    reason: 'NO_BINDING',
    variantId: 'variant-kpi-win-rate-region-2',
  });
  expect(resolve({ ...input, businessContext: { region: 'East' } }, data)).toMatchObject({
    state: 'WITHHOLD',
    variantId: null,
  });
});
it('keeps permitted observations separate when the implementation is approximate', () => {
  const data = fixture();
  const result = resolve({ ...question, description: 'Net Revenue' }, data);
  expect(result).toMatchObject({
    state: 'WITHHOLD',
    reason: 'UNVALIDATED',
    usage: [{ kind: 'DIRECT', reportId: 'report-executive-scorecard' }],
  });
  expect(result.measureId).toBeUndefined();
  expect(resolve({ ...question, semanticModelId: 'private' }, data)).toMatchObject({
    state: 'WITHHOLD',
    sourceRefs: [],
    usage: [],
  });
});
it('rejects stale, ambiguous, unapproved and incompatible reviews', () => {
  const data = fixture();
  const registry = data.registry;
  const binding = registry.implementationBindings.find((b) => b.id === 'binding-gross')!;
  const review = registry.bindingReviews[0]!;
  const contract = registry.contractVersions.find((c) => c.id === 'gross-2026')!;
  expect(resolve(question, data)).toMatchObject({
    state: 'RECOMMEND',
    measureId: 'measure-gross-sales',
  });
  for (const key of ['timeBasis', 'grain', 'format', 'unit'] as const) {
    const original = review[key];
    review[key] = 'other';
    expect(resolve(question, data).reason).toBe('SEMANTICS');
    review[key] = original;
  }
  for (const key of [
    'semanticModelId',
    'sourceId',
    'sourceChecksum',
    'expressionHash',
    'measureId',
    'contractVersionId',
    'variantId',
    'projectionId',
  ] as const) {
    const modified = fixture();
    modified.registry.bindingReviews[0]![key] = 'changed';
    expect(resolve(question, modified).reason).toBe('STALE_REVIEW');
  }
  binding.conformance = 'EQUIVALENT';
  expect(resolve(question, data).reason).toBe('STALE_REVIEW');
  review.conformance = 'EQUIVALENT';
  expect(resolve(question, data).state).toBe('RECOMMEND');
  registry.implementationBindings.push({ ...binding, id: 'duplicate' });
  expect(resolve(question, data).reason).toBe('MULTIPLE_BINDINGS');
  registry.implementationBindings.pop();
  contract.immutable = false;
  expect(resolve(question, data).reason).toBe('UNREVIEWED');
  contract.immutable = true;
  registry.kpiConcepts.push({ ...registry.kpiConcepts.at(-1)!, id: 'alias-collision' });
  expect(resolve(question, data).reason).toBe('AMBIGUOUS_TERM');
  registry.kpiConcepts.pop();
  data.model.provenance.coverageState = 'PARTIAL';
  expect(resolve(question, data).reason).toBe('COVERAGE');
});
it('does not trust a changed direction, revoked role, ambiguous period or unsupported axis', () => {
  const input = { ...question, regionRole: 'CUSTOMER_REGION' as const };
  for (const change of [
    { direction: 'BOTH' as const },
    { sourceChecksum: 'mismatch' },
    { active: false },
    { cardinality: 'MANY_TO_MANY' as const },
    { validTo: '2026-03-01' },
    { dimensionSourceId: 'changed' },
    { measureId: 'private' },
  ]) {
    const data = fixture();
    Object.assign(data.registry.regionPaths[0]!, change);
    expect(resolve(input, data).reason).toBe('UNSUPPORTED_PATH');
  }
  const data = fixture();
  expect(resolve({ ...question, description: 'Gross Sales by region' }, data).state).toBe(
    'CLARIFY',
  );
  expect(resolve({ ...question, description: 'Gross Sales MTD YTD' }, data).reason).toBe(
    'PERIOD_REQUIRED',
  );
  expect(
    resolve(
      { ...question, description: 'Gross Sales in West', businessContext: { region: 'East' } },
      data,
    ).reason,
  ).toBe('CONTEXT_REQUIRED');
  expect(resolve({ ...question, description: 'Gross Sales by campaign' }, data).reason).toBe(
    'UNSUPPORTED_BREAKDOWN',
  );
  expect(
    resolve({ ...input, description: 'Gross Sales by shipment destination' }, data).reason,
  ).toBe('ROLE_REQUIRED');
});
it('canonicalizes known context values and refuses unknown scopes', () => {
  const data = demoEvidence('model-sales')!;
  for (const region of ['west', 'WEST', ' West ']) {
    expect(
      resolve(
        {
          ...question,
          semanticModelId: 'model-sales',
          description: 'Show Win Rate in West.',
          businessContext: { region },
        },
        data,
      ),
    ).toMatchObject({
      state: 'WITHHOLD',
      reason: 'NO_BINDING',
      variantId: 'variant-kpi-win-rate-region-2',
    });
  }
  expect(resolve({ ...question, businessContext: { region: 'Wset' } }, fixture()).reason).toBe(
    'UNKNOWN_CONTEXT',
  );
});
it('deduplicates authorized report observations and declares truncation', () => {
  const data = fixture();
  const report = data.reports[0]!;
  const usage = data.usage[0]!;
  data.reports = Array.from({ length: 11 }, (_, i) => ({ ...report, id: 'visible-' + i }));
  data.usage = data.reports.flatMap((r, i) =>
    [1, 2].map((j) => ({
      ...usage,
      direct: true,
      reportId: r.id,
      measureId: 'measure-gross-sales',
      id: 'usage-' + i + '-' + j,
    })),
  );
  const decision = resolve(question, data);
  expect(new Set(decision.usage.map((link) => link.reportId)).size).toBe(10);
  expect(decision.gaps.join(' ')).toContain('limited to ten');
  expect(decision.coverage).toBe('PARTIAL');
});
