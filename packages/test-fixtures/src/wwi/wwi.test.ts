import { readFileSync } from 'node:fs';
import { traceMeasure } from '@metricgraph/graph';
import { wwiData, wwiModels, wwiRegistry } from './index.js';
import { buildModels, digest } from './models.js';
import snapshot from './snapshot.json' with { type: 'json' };

describe('Wide World Importers demo evidence', () => {
  it('matches the transformation, model definitions and current report designs', () => {
    expect(wwiData.transformHash).toBe(
      digest(readFileSync(new URL('../../../../tools/wwi/transform.sql', import.meta.url), 'utf8')),
    );
    expect(snapshot.fingerprint).toBe(
      digest(JSON.stringify([wwiData, buildModels(wwiData, '2000-01-01T00:00:00.000Z')])),
    );
    expect(wwiData.source.tables).toHaveLength(19);
    expect(wwiData.source.archives).toHaveLength(2);
    expect(wwiData.checks).toHaveLength(28);
    for (const item of wwiData.checks) expect(item.actual, item.name).toBe(item.expected);
    const planned = buildModels(wwiData, snapshot.observedAt);
    const bindings = (models: typeof wwiModels) =>
      models.flatMap((m) =>
        m.reports.map((r) => [
          r.name,
          r.visuals.map((v) => [v.name, v.pageName, v.type, v.fields.map((f) => f.fieldId).sort()]),
        ]),
      );
    expect(bindings(wwiModels)).toEqual(bindings(planned));
  });
  it('preserves each month and territory in cents and quantifies the impact of omitting rebates', () => {
    const totals = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const keys = new Set<string>();
    for (const row of wwiData.rows) {
      const [month, territory, , , gross, returns, discounts, rebates, sales, finance] = row;
      expect(row).toHaveLength(11);
      keys.add(month + ':' + territory);
      expect(sales).toBe(gross - returns - discounts);
      expect(finance).toBe(sales - rebates);
      totals.forEach((n, i) => {
        totals[i] = n + Number(row[i + 2]);
      });
    }
    expect(keys.size).toBe(wwiData.rows.length);
    expect(totals).toEqual([
      228265, 70510, 17226134120, 319401950, 68107210, 84851450, 16838624960, 16753773510,
      2578209825,
    ]);
  });
  it('separates the invoice and adjustment sources from ledger controls and resolves every visual', () => {
    const finance = wwiModels.find((m) => m.modelId === 'wwi-finance')!;
    const trace = traceMeasure(finance, 'wwi-finance-net-revenue');
    for (const id of [
      'raw_Invoices',
      'raw_InvoiceLines',
      'gold_Sales',
      'supplement_Register',
      'gold_Adjustments',
    ])
      expect(trace.sources.has('wwi:' + id)).toBe(true);
    expect(trace.sources.has('wwi:raw_CustomerTransactions')).toBe(false);
    expect(trace.cycle).toBe(false);
    expect(trace.measures.map((m) => m.name).sort()).toEqual([
      'Discounts',
      'Gross Sales',
      'Rebates',
      'Returns',
    ]);
    expect(trace.consumers.has('wwi-finance-net-revenue-ytd')).toBe(true);
    expect(wwiRegistry.observedMeasures).toHaveLength(71);
    expect(wwiRegistry.reportVisuals).toHaveLength(44);
    expect(wwiRegistry.reports).toHaveLength(5);
    for (const m of wwiModels) {
      expect(m.gaps).toEqual([]);
      for (const r of m.reports)
        for (const v of r.visuals) {
          expect(v.fields.some((f) => f.kind === 'MEASURE')).toBe(true);
          for (const f of v.fields)
            expect(
              (f.kind === 'MEASURE' ? m.measures : m.dimensions).some(
                (field) => field.id === f.fieldId,
              ),
            ).toBe(true);
        }
    }
    expect(
      wwiRegistry.contractVersions.every(
        (c) => c.lifecycle === 'IN_REVIEW' && c.approverId === null,
      ),
    ).toBe(true);
    expect(wwiRegistry.implementationBindings.every((c) => c.validationState === 'NOT_RUN')).toBe(
      true,
    );
  });
});
