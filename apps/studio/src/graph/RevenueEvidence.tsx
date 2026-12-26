import { useQuery } from '@tanstack/react-query';
import { DismissRegular, ArrowUpRightRegular } from '@fluentui/react-icons';
import type { ModelLineage } from '@metricgraph/contracts';
import { api } from '../api.js';
import { Link, useSearchParams } from '../router.js';
import {
  demoScope,
  filterLabel,
  money,
  netId,
  rebateId,
  reconcile,
  revenueDefinition,
  revenueGraph,
  type RevenueSnapshot,
} from '../revenue/evidence.js';
import type { MeasureLens } from './MeasureLens.js';

// Keep the two scanned graphs independent. Only the amount labels are projected
// onto the selected slice, with no cross-model lineage edge or draft change.
export function useRevenueEvidence(
  model: ModelLineage | undefined,
  measureId: string,
  params: URLSearchParams,
) {
  const active =
    !!model?.synthetic &&
    model.scopeId === demoScope &&
    (model.modelId === 'wwi-finance' || model.modelId === 'wwi-sales') &&
    (measureId === netId(model.modelId) ||
      (model.modelId === 'wwi-finance' && measureId === rebateId)) &&
    params.get('evidence') === 'rebates';
  const period = params.get('period') ?? '',
    territory = params.get('territory') ?? '';
  const observedAt = params.get('snapshot') ?? '';
  const query = useQuery({
    queryKey: [
      'wwi-comparison',
      model?.modelId,
      model?.checksum,
      model?.observedAt,
      model?.stale,
      observedAt,
      period,
      territory,
    ],
    enabled: active,
    retry: false,
    queryFn: async ({ signal }) => {
      const isSales = model!.modelId === 'wwi-sales';
      const other = isSales ? 'wwi-finance' : 'wwi-sales';
      const [second, summary] = await Promise.all([
        api<ModelLineage>('/api/v1/lineage/' + other + '?scopeId=' + demoScope, { signal }),
        api<RevenueSnapshot>('/api/v1/demo/wwi', { signal }),
      ]);
      const finance = revenueDefinition(isSales ? second : model!, 'wwi-finance', observedAt);
      const sales = revenueDefinition(isSales ? model! : second, 'wwi-sales', observedAt);
      const filter = { period, territory };
      const amounts = reconcile(summary, filter, observedAt);
      const id = model!.modelId;
      const sampleAmounts = {
        [id + '-net-revenue']: isSales ? amounts.sales : amounts.finance,
        [id + '-gross-sales']: amounts.gross,
        [id + '-returns']: amounts.returns,
        [id + '-discounts']: amounts.discounts,
        [id + '-rebates']: amounts.rebates,
      };
      return { amounts, filter, finance, sales, sampleAmounts, observedAt };
    },
  });
  const data = active && query.isSuccess ? query.data : undefined;
  const revenuePath = data ? '/revenue?' + new URLSearchParams(data.filter).toString() : '/revenue';
  return { active, query, data, revenuePath };
}

export function RevenueEvidence({ lens }: { lens: MeasureLens }) {
  const [params, navigate] = useSearchParams();
  const { active, data, query } = lens.evidence;
  if (!active) return null;
  function close() {
    const next = new URLSearchParams(params);
    for (const key of ['evidence', 'period', 'territory', 'snapshot']) next.delete(key);
    navigate(Object.fromEntries(next), { preserveScroll: true });
  }
  const dismiss = (
    <button type="button" className="evidence-close" aria-label="Close comparison" onClick={close}>
      <DismissRegular />
    </button>
  );
  if (!data)
    return (
      <div className="revenue-evidence">
        <div role="status">
          {query.isError
            ? 'This comparison could not be verified. Graph values below cover the full sample.'
            : 'Checking both definitions and sample totals…'}
          {dismiss}
        </div>
      </div>
    );
  const { amounts, filter, observedAt } = data;
  const selected = lens.measure?.id;
  const targets = [
    ['wwi-finance', 'WWI Finance', amounts.finance, data.finance],
    ['wwi-sales', 'WWI Sales', amounts.sales, data.sales],
    ['rebates', 'Rebates', amounts.rebates, 'Simulated post-invoice adjustment'],
  ] as const;
  return (
    <section className="revenue-evidence" aria-label="Net Revenue comparison">
      <div>
        <strong>Finance deducts rebates. Sales leaves them out.</strong>
        <span>{filterLabel(filter)} · USD</span>
        <Link to={lens.evidence.revenuePath} className="text-link">
          Reconcile totals <ArrowUpRightRegular aria-hidden />
        </Link>
        {dismiss}
      </div>
      <nav aria-label="Center graph on comparison evidence">
        {targets.map(([id, title, amount, description]) => {
          const rebate = id === 'rebates';
          const measureId = rebate ? rebateId : netId(id);
          const to = revenueGraph(
            rebate ? 'wwi-finance' : id,
            rebate ? 'rebates' : 'comparison',
            observedAt,
            filter,
          );
          return (
            <Link
              key={id}
              aria-current={selected === measureId ? 'true' : undefined}
              to={to + (params.get('view') === '3d' ? '&view=3d' : '')}
            >
              <span>{title}</span>
              <strong>{money(amount)}</strong>
              <small>{description}</small>
            </Link>
          );
        })}
      </nav>
    </section>
  );
}
