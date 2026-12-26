import type { ModelLineage, WwiSummary } from '@metricgraph/contracts';

export const demoScope = 'scope-enterprise-demo';
export type RevenueModel = 'wwi-finance' | 'wwi-sales';
export type RevenueFilter = { period: string; territory: string };
export type RevenueSnapshot = WwiSummary & { observedAt: string };
export const territories = [
  'External',
  'Far West',
  'Great Lakes',
  'Mideast',
  'New England',
  'Plains',
  'Rocky Mountain',
  'Southeast',
  'Southwest',
];
export const months = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleString('en-US', { month: 'long' }),
);
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (cents: number) => usd.format(cents / 100);
export const modelName = (id: RevenueModel) => (id === 'wwi-finance' ? 'WWI Finance' : 'WWI Sales');
export const netId = (id: RevenueModel) => id + '-net-revenue';
export const rebateId = 'wwi-finance-rebates';
export function filterLabel({ period, territory }: RevenueFilter) {
  const date =
    period.length === 7
      ? months[Number(period.slice(5)) - 1] + ' ' + period.slice(0, 4)
      : period === '2016'
        ? 'Jan – May 2016'
        : period || 'Jan 2013 – May 2016';
  return date + ' · ' + (territory || 'All territories');
}

export function validFilter({ period, territory }: RevenueFilter) {
  return (
    (!period || (/^201[3-6](-(?:0[1-9]|1[0-2]))?$/.test(period) && period <= '2016-05')) &&
    (!territory || territories.includes(territory))
  );
}

// The public sample has one reconciled cell per month and territory. Never present a
// partial slice or a changed snapshot as the original answer.
export function reconcile(data: RevenueSnapshot, filter: RevenueFilter, observedAt: string) {
  if (
    !validFilter(filter) ||
    data.observedAt !== observedAt ||
    data.start !== '2013-01-01' ||
    data.end !== '2016-05-31' ||
    data.rows.length !== 41 * territories.length
  )
    throw new Error('The WWI sample does not match this comparison.');
  const seen = new Set<string>();
  const amounts = { gross: 0, returns: 0, discounts: 0, rebates: 0, sales: 0, finance: 0 };
  for (const row of data.rows) {
    const [period, territory, , , gross, returns, discounts, rebates, sales, finance] = row;
    const key = period + ':' + territory;
    if (
      period.length !== 7 ||
      !territory ||
      !validFilter({ period, territory }) ||
      seen.has(key) ||
      ![gross, returns, discounts, rebates, sales, finance].every(Number.isSafeInteger) ||
      gross - returns - discounts !== sales ||
      sales - rebates !== finance
    )
      throw new Error('WWI totals do not reconcile.');
    seen.add(key);
    if (!period.startsWith(filter.period) || (filter.territory && territory !== filter.territory))
      continue;
    amounts.gross += gross;
    amounts.returns += returns;
    amounts.discounts += discounts;
    amounts.rebates += rebates;
    amounts.sales += sales;
    amounts.finance += finance;
  }
  return amounts;
}
export type RevenueAmounts = ReturnType<typeof reconcile>;

// Studio can inspect both actual model definitions. MCP clients never receive DAX.
export function revenueDefinition(model: ModelLineage, id: RevenueModel, observedAt: string) {
  const measure = model.measures.find((m) => m.id === netId(id) && !m.hidden);
  const common = '[Gross Sales] - [Returns] - [Discounts]';
  if (
    !model.synthetic ||
    model.stale ||
    model.scopeId !== demoScope ||
    model.modelId !== id ||
    model.observedAt !== observedAt ||
    measure?.name !== 'Net Revenue' ||
    measure.unresolved ||
    measure.expression !== (id === 'wwi-finance' ? common + ' - [Rebates]' : common)
  )
    throw new Error('The scanned definition changed.');
  return measure.expression;
}

export function revenueGraph(
  modelId: RevenueModel,
  target: 'visuals' | 'inputs' | 'dependents' | 'comparison' | 'rebates',
  observedAt: string,
  filter?: RevenueFilter,
) {
  const comparison = target === 'comparison' || target === 'rebates';
  const query = new URLSearchParams({
    scopeId: demoScope,
    modelId,
    measureId: target === 'rebates' ? rebateId : netId(modelId),
    lens: 'LINEAGE',
    layer: 'lineage',
    ...(target === 'visuals' || target === 'dependents' ? { down: '1' } : {}),
    ...(target === 'inputs' || target === 'rebates' ? { up: '1' } : {}),
    ...(comparison ? { evidence: 'rebates', snapshot: observedAt } : {}),
    ...(comparison && filter?.period ? { period: filter.period } : {}),
    ...(comparison && filter?.territory ? { territory: filter.territory } : {}),
  });
  return '/graph?' + query.toString();
}
