import { createHash } from 'node:crypto';
import { buildLineage } from '@metricgraph/graph';
import type {
  LineageReport,
  ModelLineage,
  ObservedMeasure,
  SourceAsset,
  WwiSummary,
} from '@metricgraph/contracts';
import { currency, definitions, designs, type ModelName } from './metrics.js';

export const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const slug = (s: string) =>
  s
    .toLowerCase()
    .replaceAll('%', 'percent')
    .replace(/[^a-z0-9]+/g, '-');
const workspaces = {
  finance: ['6e335e92-a2a2-4b5a-970a-bd6a89fbb765', 'Corporate Finance'],
  sales: ['3546052c-ae64-4526-b1a8-52af7761426f', 'Sales Analytics'],
  operations: ['55555555-5555-4555-8555-555555555551', 'Operations Analytics'],
} as const;
const names: Record<string, string> = {
  silver_Invoices: 'Prepare invoices',
  silver_Ledger: 'Post to ledger',
  silver_Orders: 'Prepare orders',
  supplement_Register: 'Demo allowances',
};

function assetsFor(data: WwiSummary, tables: string[]) {
  const ids = new Set(tables.map((t) => 'gold_' + t));
  const output: SourceAsset[] = [];
  for (const key of ids) {
    const source = data.source.tables.find((t) => t.table === key);
    const upstream = data.inputs[key] ?? [];
    for (const item of upstream) ids.add(item);
    const supplement = key === 'supplement_Register';
    const origin = source || supplement;
    if (!origin && !upstream.length) throw new Error('Missing WWI lineage for ' + key);
    const name = source?.source ?? names[key] ?? key.replace('gold_', 'Gold · ');
    const id = 'wwi:' + key;
    const kind = origin ? 'Source' : key.startsWith('gold_') ? 'Warehouse table' : 'Transformation';
    const stage = source
      ? 'Microsoft WWI · SQL Server'
      : supplement
        ? 'Synthetic post-invoice register'
        : key.startsWith('gold_')
          ? 'Gold · SQLite → CSV'
          : 'Silver · SQLite';
    output.push({
      id,
      kind,
      name,
      connector: stage + ' · ' + data.counts[key]!.toLocaleString('en-US') + ' rows',
      upstream: upstream.map((k) => 'wwi:' + k),
    });
  }
  return output;
}

export function buildModels(
  data: WwiSummary,
  at: string,
  bindings?: LineageReport[][],
): ModelLineage[] {
  return (['finance', 'sales', 'operations'] as const).map((domain, idx) => {
    const modelId = 'wwi-' + domain;
    const [workspaceId, workspaceName] = workspaces[domain];
    const name = 'WWI ' + domain[0]!.toUpperCase() + domain.slice(1);
    const measures = makeMeasures(domain, at);
    const selected = new Set(measures.map((m) => m.tableName));
    if (selected.has('Sales')) selected.add('Adjustments');
    // Include dimensions by their declared foreign keys (including Customer → Geography).
    for (const t of selected)
      for (const target of Object.values(data.tables[t]!.relationships)) selected.add(target);
    const names = [...selected];
    const dimensions = names.flatMap((tableName) =>
      Object.entries(data.tables[tableName]!.columns).map(([columnName, dataType]) => ({
        id: modelId + '-' + tableName + '-' + columnName,
        tableName,
        columnName,
        dataType,
        hidden:
          columnName.endsWith('Key') && !(tableName === 'Calendar' && columnName === 'DateKey'),
      })),
    );
    const assets = assetsFor(data, names);
    const index = {
      scopeId: 'scope-enterprise-demo',
      scopeName: 'Enterprise KPI scope',
      workspaceId,
      workspaceName,
      modelId,
      name,
      sourceId: modelId,
      observedAt: at,
      stale: false,
      synthetic: true,
      sources: assets.filter((a) => a.kind === 'Source').map(({ id, name }) => ({ id, name })),
    };
    const sources = {
      assets,
      inputs: names.map((n) => 'wwi:gold_' + n),
      tables: names.map((name) => ({
        name,
        sourceIds: ['wwi:gold_' + name],
        keyColumn: data.tables[name]!.key,
      })),
      relationships: names.flatMap((fromTable) =>
        Object.entries(data.tables[fromTable]!.relationships).map(([fromColumn, toTable]) => ({
          name: fromTable + ' by ' + toTable,
          fromTable,
          fromColumn,
          toTable,
          toColumn: data.tables[toTable]!.key,
          active: true,
        })),
      ),
      gaps: [],
    };
    const reports: LineageReport[] =
      bindings?.[idx] ??
      Object.entries(designs[domain]).map(([title, pages]) => ({
        id: modelId + '-' + slug(title),
        name: title,
        coverage: 'COMPLETE',
        visuals: Object.entries(pages).flatMap(([pageName, charts]) =>
          charts.map(([label, type, values, groups], i) => {
            const matrix = type === 'pivotTable';
            return {
              id: slug(title + '-' + pageName) + '-' + i,
              pageName,
              pageId: slug(title + '-' + pageName),
              name: label,
              type,
              fields: [
                ...values.map((value) => ({
                  kind: 'MEASURE' as const,
                  fieldId: measures.find((m) => m.name === value)!.id,
                  role: matrix ? 'Values' : type === 'cardVisual' ? 'Data' : 'Y',
                })),
                ...groups.map((field) => ({
                  kind: 'DIMENSION' as const,
                  fieldId: dimensions.find((c) => c.tableName + '.' + c.columnName === field)!.id,
                  role: matrix ? 'Rows' : 'Category',
                })),
              ],
            };
          }),
        ),
      }));
    const checksum = digest(
      JSON.stringify([
        sources,
        measures,
        dimensions,
        reports,
        data.transformHash,
        data.source.archives,
      ]),
    );
    const model = buildLineage(index, checksum, sources, measures, dimensions, reports);
    if (model.gaps.length)
      throw new Error(
        name +
          ': ' +
          model.gaps.join(', ') +
          ' ' +
          model.measures
            .filter((m) => m.unresolved)
            .map((m) => m.name)
            .join(', '),
      );
    if (domain !== 'operations') {
      const sum = (i: 4 | 5 | 6 | 7 | 8 | 9 | 10) => data.rows.reduce((n, r) => n + r[i], 0);
      model.sampleAmounts = {
        [modelId + '-net-revenue']: sum(domain === 'sales' ? 8 : 9),
        [modelId + '-gross-sales']: sum(4),
        [modelId + '-returns']: sum(5),
        [modelId + '-discounts']: sum(6),
        [modelId + '-rebates']: sum(7),
        [modelId + '-tax-charged']: sum(10),
      };
    }
    return model;
  });
}

export function makeMeasures(domain: ModelName, at: string): ObservedMeasure[] {
  const semanticModelId = 'wwi-' + domain;
  return Object.entries(definitions(domain)).flatMap(([tableName, defs]) =>
    defs.map(([name, expression, formatString = currency, description]) => {
      const id = semanticModelId + '-' + slug(name);
      return {
        id,
        semanticModelId,
        sourceId: id,
        tableName,
        name,
        expression,
        normalizedExpression: expression.replace(/\s+/g, '').toUpperCase(),
        expressionHash: digest(expression),
        formatString,
        displayFolder: tableName,
        hidden: false,
        description: description ?? null,
        createdAt: at,
        updatedAt: at,
        provenance: {
          provider: 'WWI_DEMO',
          sourceId: id,
          parserVersion: 'wwi-v1',
          apiVersion: 'v1',
          evidenceState: 'OBSERVED',
          confidence: 1,
          coverageState: 'COMPLETE',
          coverageLimitations: [],
          firstObservedAt: at,
          lastObservedAt: at,
        },
      };
    }),
  );
}
