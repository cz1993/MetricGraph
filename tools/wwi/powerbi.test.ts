import { mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { ModelLineage } from '@metricgraph/contracts';
import { writePowerBi } from './powerbi.js';

export function exampleModel(): ModelLineage {
  return {
    sources: [],
    scopeId: 'wwi',
    scopeName: 'WWI',
    workspaceName: 'WWI',
    workspaceId: 'wwi',
    modelId: 'wwi-finance',
    sourceId: 'wwi-finance',
    name: 'WWI Finance',
    observedAt: '2016-06-01T00:00:00.000Z',
    stale: false,
    synthetic: true,
    checksum: 'sample',
    assets: [],
    inputs: [],
    gaps: [],
    tables: [
      { name: 'Sales', sourceIds: [] },
      { name: 'Date', sourceIds: [] },
    ],
    relationships: [
      {
        name: 'Sales by date',
        fromTable: 'Sales',
        fromColumn: 'Date',
        toTable: 'Date',
        toColumn: 'Date',
        active: true,
      },
    ],
    dimensions: [
      { id: 'date', tableName: 'Date', columnName: 'Date', dataType: 'dateTime', hidden: false },
      {
        id: 'sales-date',
        tableName: 'Sales',
        columnName: 'Date',
        dataType: 'dateTime',
        hidden: true,
      },
      {
        id: 'gross',
        tableName: 'Sales',
        columnName: 'Gross Sales',
        dataType: 'decimal',
        hidden: false,
      },
      {
        id: 'credits',
        tableName: 'Sales',
        columnName: 'Credits',
        dataType: 'decimal',
        hidden: false,
      },
    ],
    measures: [
      {
        id: 'net',
        tableName: 'Sales',
        name: 'Net Revenue',
        expression: 'SUM(Sales[Gross Sales]) - SUM(Sales[Credits])',
        expressionHash: 'sample',
        description: 'Revenue excluding tax.',
        formatString: '$#,0.00',
        displayFolder: 'Revenue',
        hidden: false,
        dependencies: ['gross', 'credits'],
        tableDependencies: [],
        unresolved: 0,
      },
    ],
    reports: [
      {
        id: 'revenue-report',
        name: 'Revenue',
        coverage: 'COMPLETE',
        visuals: [
          {
            pageId: 'summary',
            pageName: 'Overview',
            id: 'headline',
            name: "Net Revenue, customer's view",
            type: 'cardVisual',
            fields: [{ fieldId: 'net', kind: 'MEASURE', role: 'Data' }],
          },
          {
            pageId: 'summary',
            pageName: 'Overview',
            id: 'trend',
            name: 'Net Revenue by month',
            type: 'lineChart',
            fields: [
              { fieldId: 'net', kind: 'MEASURE', role: 'Y' },
              { fieldId: 'date', kind: 'DIMENSION', role: 'Category' },
            ],
          },
          {
            pageId: 'detail',
            pageName: 'Detail',
            id: 'matrix',
            name: 'Daily detail',
            type: 'pivotTable',
            fields: [
              { fieldId: 'net', kind: 'MEASURE', role: 'Values' },
              { fieldId: 'date', kind: 'DIMENSION', role: 'Rows' },
            ],
          },
        ],
      },
    ],
  };
}

let folder: string;
beforeEach(async () => {
  folder = resolve('artifacts/wwi/pbi-test', crypto.randomUUID());
  await mkdir(folder, { recursive: true });
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

it('exports CSV-backed TMDL and derives graph visual bindings from the produced PBIR', async () => {
  const model = exampleModel();
  const result = await writePowerBi(folder, [model], { validateOfficialSchemas: false });
  const report = result[0]!.reports[0]!;
  expect(report.id).toBe(model.reports[0]!.id);
  expect(report.visuals).toHaveLength(3);
  expect(report.visuals[0]!.name).toBe("Net Revenue, customer's view");
  expect(report.visuals[0]!.id).toMatch(/^[a-f0-9]{20}$/);
  expect(report.visuals[1]!.fields).toEqual([
    { kind: 'DIMENSION', fieldId: 'date', role: 'Category' },
    { kind: 'MEASURE', fieldId: 'net', role: 'Y' },
  ]);
  expect(report.visuals[1]!.pageName).toBe('Overview');
  expect(report.visuals[2]!.fields).toEqual(
    expect.arrayContaining([
      { kind: 'MEASURE', fieldId: 'net', role: 'Values' },
      { kind: 'DIMENSION', fieldId: 'date', role: 'Rows' },
    ]),
  );
  const files = await readdir(folder);
  const semantic = files.find((name) => name.endsWith('.SemanticModel'))!;
  const reportFolder = files.find((name) => name.endsWith('.Report'))!;
  const definition = JSON.parse(
    await readFile(join(folder, reportFolder, 'definition.pbir'), 'utf8'),
  );
  expect(definition.datasetReference).toEqual({ byPath: { path: `../${semantic}` } });
  const tmdl = await readFile(join(folder, semantic, 'definition/tables/Sales.tmdl'), 'utf8');
  expect(tmdl).toContain("measure 'Net Revenue'");
  expect(tmdl).toContain('SUM(Sales[Gross Sales]) - SUM(Sales[Credits])');
  expect(tmdl).toContain('Currency.Type');
  expect(tmdl).toContain('DataFolder & "/" & "Sales.csv"');
  const parameter = await readFile(join(folder, semantic, 'definition/expressions.tmdl'), 'utf8');
  expect(parameter).toContain('C:\\MetricGraph\\data');
  expect(parameter).not.toContain('/Users/');
  expect(parameter.match(/expression DataFolder/g)).toHaveLength(1);
  const manifest = JSON.parse(await readFile(join(folder, 'powerbi-manifest.json'), 'utf8')) as {
    files: { sha256: string }[];
  };
  expect(manifest).toMatchObject({
    officialSchemas: 'NOT_RUN',
    desktopRefresh: 'NOT_RUN',
    daxEngineExecution: 'NOT_RUN',
  });
  expect(manifest.files.every((f: { sha256: string }) => /^[a-f0-9]{64}$/.test(f.sha256))).toBe(
    true,
  );
  const first = await readFile(join(folder, 'powerbi-manifest.json'), 'utf8');
  await writePowerBi(folder, [model], { validateOfficialSchemas: false });
  expect(await readFile(join(folder, 'powerbi-manifest.json'), 'utf8')).toBe(first);
});

it('rejects missing visual references and mismatched kinds before creating project files', async () => {
  const model = exampleModel();
  model.reports[0]!.visuals[0]!.fields[0]!.fieldId = 'missing';
  await expect(writePowerBi(folder, [model], { validateOfficialSchemas: false })).rejects.toThrow(
    'Missing MEASURE',
  );
  expect(await readdir(folder)).toEqual([]);
  model.reports[0]!.visuals[0]!.fields[0] = { kind: 'DIMENSION', fieldId: 'net', role: 'Data' };
  await expect(writePowerBi(folder, [model], { validateOfficialSchemas: false })).rejects.toThrow(
    'Missing DIMENSION',
  );
});

it('rejects ambiguous model, column and measure identities', async () => {
  const model = exampleModel();
  await expect(
    writePowerBi(folder, [model, structuredClone(model)], { validateOfficialSchemas: false }),
  ).rejects.toThrow('Ambiguous semantic model');
  model.dimensions.push({ ...model.dimensions[0]!, id: 'duplicate', columnName: 'DATE' });
  await expect(writePowerBi(folder, [model], { validateOfficialSchemas: false })).rejects.toThrow(
    'Ambiguous column names',
  );
  model.dimensions.pop();
  model.measures.push({ ...model.measures[0]!, id: 'another' });
  await expect(writePowerBi(folder, [model], { validateOfficialSchemas: false })).rejects.toThrow(
    'Ambiguous measure names',
  );
});

it('refuses missing relationship columns and unsupported or truncated visual configurations', async () => {
  const model = exampleModel();
  model.relationships[0]!.toColumn = 'Missing';
  await expect(writePowerBi(folder, [model], { validateOfficialSchemas: false })).rejects.toThrow(
    'Missing relationship column',
  );
  model.relationships = [];
  model.reports[0]!.visuals[1]!.type = 'unknown';
  await expect(writePowerBi(folder, [model], { validateOfficialSchemas: false })).rejects.toThrow(
    'Unsupported report visual',
  );
  model.reports[0]!.visuals[1]!.type = 'lineChart';
  model.reports[0]!.visuals[1]!.fields = [{ fieldId: 'net', kind: 'MEASURE', role: 'Y' }];
  await expect(writePowerBi(folder, [model], { validateOfficialSchemas: false })).rejects.toThrow(
    'needs a category',
  );
});

it('marks Calendar.DateKey as the date table key for time intelligence', async () => {
  const model = exampleModel();
  model.dimensions = model.dimensions.map((d) =>
    d.tableName === 'Date' ? { ...d, tableName: 'Calendar', columnName: 'DateKey' } : d,
  );
  model.relationships[0]!.toTable = 'Calendar';
  model.relationships[0]!.toColumn = 'DateKey';
  await writePowerBi(folder, [model], { validateOfficialSchemas: false });
  const semantic = (await readdir(folder)).find((name) => name.endsWith('.SemanticModel'))!;
  const calendar = await readFile(
    join(folder, semantic, 'definition/tables/Calendar.tmdl'),
    'utf8',
  );
  expect(calendar).toContain('dataCategory: Time');
  expect(calendar).toContain('dataType: dateTime');
  expect(calendar).toContain('isKey');
});
