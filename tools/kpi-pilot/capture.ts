import { createHash } from 'node:crypto';
import { createReportDesignPlan } from '@metricgraph/powerbi-integrations';
import { cases, scenario } from './cases.js';
import { readFileSync, writeFileSync } from 'node:fs';
if (
  createHash('sha256')
    .update(readFileSync('packages/powerbi-integrations/src/index.ts'))
    .digest('hex') !== 'f2f86395742e743357e220f8d290bada75d0bf27524ea9cb8cf0faa1c1815f44'
)
  throw new Error('Capture requires the original local planner. Use compare.ts for current runs.');
const results = cases.map(({ id, description, group }) => {
  const { context, request, authorized } = scenario(id, description);
  // Historical interface predates the reviewed registry parameter.
  const legacyPlanner = createReportDesignPlan as unknown as (
    query: typeof request,
    data: typeof context,
  ) => ReturnType<typeof createReportDesignPlan>;
  const start = performance.now();
  const plan = authorized ? legacyPlanner(request, context) : null;
  return {
    id,
    description,
    group,
    latencyMs: performance.now() - start,
    validation: plan?.validation.state ?? 'NO_ACCESS',
    measureIds: plan?.evidence.selectedMeasureIds ?? [],
    dimensionIds: plan?.globalFilterDimensionIds ?? [],
    score: plan?.optimization.score ?? null,
  };
});
writeFileSync('docs/quality/kpi-pilot/original.json', JSON.stringify(results, null, 2) + '\n', {
  flag: 'wx',
});
