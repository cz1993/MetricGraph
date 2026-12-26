import { PbirVisualUsageProvider } from './pbir.js';
import {
  normalizeScannerWorkspace,
  readDatasources,
  sourceInventory,
  type SourceWorkspace,
} from './lineage.js';

it('keeps visual filters separate from page filters, nonbinding references and projections', async () => {
  const part = (path: string, json: unknown) => ({
    path,
    payloadType: 'InlineBase64' as const,
    payload: Buffer.from(JSON.stringify(json)).toString('base64'),
  });
  const Expression = { SourceRef: { Entity: 'Sales' } };
  const filterConfig = { filters: [{ field: { Column: { Expression, Property: 'Region' } } }] };
  const visual = part('definition/pages/Revenue/visuals/Matrix/visual.json', {
    visual: {
      visualType: 'matrix',
      query: {
        queryState: {
          Values: { projections: [{ field: { Measure: { Expression, Property: 'Total' } } }] },
        },
      },
    },
    filterConfig,
  });
  const parser = new PbirVisualUsageProvider();
  const result = await parser.extractVisualUsage({
    format: 'PBIR',
    coverage: 'COMPLETE',
    limitation: null,
    parts: [
      visual,
      part('definition/pages/Revenue/visuals/Unknown/visual.json', {
        projections: [
          { Measure: { Property: 'Total', Expression: { SourceRef: { Source: 's' } } } },
        ],
      }),
      part('definition/pages/Revenue/page.json', { filterConfig }),
      part('definition/report.json', { filterConfig }),
    ],
  });
  expect(result.observations).toMatchObject([
    { role: 'Values', field: 'Total' },
    { role: 'Visual filter', field: 'Region' },
  ]);
  expect(result.coverage).toBe('PARTIAL');
  expect(result.warnings.join(' ')).toContain('page filters');
  expect(result.warnings.join(' ')).toContain('lacks a table');
  const legacy = await parser.extractVisualUsage({
    format: 'PBIRLegacy',
    coverage: 'COMPLETE',
    limitation: null,
    parts: [part('report.json', { filterConfig })],
  });
  expect(legacy).toMatchObject({ observations: [], coverage: 'PARTIAL' });
});

it('limits endpoints to unambiguous M inputs, rejects connection secrets and stops cycles at the scan boundary', () => {
  const sources = readDatasources([
    {
      datasourceId: 'sql',
      datasourceType: 'Sql',
      connectionDetails: { server: 'one', database: 'erp', password: 'omitted' },
    },
    {
      datasourceId: 'dupe',
      datasourceType: 'Sql',
      connectionDetails: { server: 'one', database: 'erp' },
    },
    {
      datasourceId: 'file',
      connectionDetails: { server: 'https://example/secret', database: 'access_token=value' },
    },
  ]);
  expect(sources[2]).toEqual({ id: 'file', connector: 'Unknown connector' });
  const input = normalizeScannerWorkspace(
    {
      id: 'w',
      datasets: [
        {
          name: 'Ledger',
          id: 'm',
          datasourceUsages: [{ datasourceInstanceId: 'sql' }, { datasourceInstanceId: 'dupe' }],
          upstreamDataflows: [{ groupId: 'w', targetDataflowId: 'flow' }],
          tables: [
            { name: 'Fact', source: [{ expression: 'Sql.Database("one","erp")' }] },
            {
              name: 'Dim',
              source: [
                { expression: '// Sql.Database("one","erp")\n"Sql.Database(""one"",""erp"")"' },
              ],
            },
          ],
        },
      ],
      dataflows: [
        {
          name: 'Flow',
          objectId: 'flow',
          upstreamDatasets: [{ targetWorkspaceId: 'w', targetDatasetId: 'm' }],
        },
      ],
    },
    sources,
  ) as SourceWorkspace;
  const result = sourceInventory([input], () => sources)('w', input.datasets![0]!);
  expect(result.tables.every((t) => t.sourceIds.length === 0)).toBe(true);
  expect(result.gaps.join(' ')).toContain('cycle');
  expect(JSON.stringify(input)).not.toContain('Sql.Database');
});
