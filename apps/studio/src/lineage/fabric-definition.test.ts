import { demoLineage } from '@metricgraph/test-fixtures';
import {
  fabricRequest,
  loadReview,
  readFabricDefinition,
  reviewFile,
  startReview,
} from './fabric-definition.js';

it('saves and reopens a draft only against matching metadata and never trusts imported evidence', () => {
  const model = demoLineage('model-finance')!;
  const draft = startReview(model);
  draft.origins[0]!.bookOfRecord = 'ERP order ledger';
  draft.metrics[0]!.description = 'Net of discounts';
  const file = reviewFile(model, draft);
  expect(loadReview(model, { ...file, evidence: { status: 'APPROVED', measures: [] } })).toEqual(
    draft,
  );
  expect(() => loadReview(model, { ...draft, scopeId: 'elsewhere' })).toThrow(/scope/);
  expect(() => loadReview(model, { ...draft, checksum: 'changed' })).toThrow(/metadata/);
  draft.entities[0]!.key = 'forged';
  expect(() => loadReview(model, draft)).toThrow(/fields/);
});

it('round trips native TMDL entity metadata and omits DAX, bindings and executable input', () => {
  const model = demoLineage('model-finance')!;
  const draft = startReview(model);
  const sales = draft.entities.find((e) => e.table === 'Sales')!;
  sales.name = '交易';
  sales.key = model.dimensions.find((d) => d.columnName === 'Gross Sales')!.id;
  sales.description = 'One order\nentity Fake\nrule Inject';
  expect(draft.entities.find((e) => e.table === 'Helpers')!.include).toBe(false);
  const request = fabricRequest(model, draft);
  const body = request.definition.parts
    .map((p) => Buffer.from(p.payload, 'base64').toString('utf8'))
    .join('\n');
  expect(body).not.toMatch(/^rule Inject|^entity Fake|SUM\(|erp\.example|backingTable:/m);
  const part = (path: string, payload: string) => ({
    path,
    payloadType: 'InlineBase64',
    payload: Buffer.from(payload).toString('base64'),
  });
  const read = readFabricDefinition({
    definition: {
      parts: [
        ...request.definition.parts,
        part(
          'entityRelationships.tmdl',
          "entityRelationship 'Sold by'\n\tfromEntity: 交易\n\ttoEntity: Region",
        ),
        part('metrics/rate.tmdl', 'metric Rate\n\texpression\n\t\tdialect: KQL'),
        part('tables/Finance.tmdl', "table Finance\n\tmeasure 'Total Sales' = 0"),
      ],
    },
  });
  expect(read.entities.map((e) => e.name)).not.toContain('Helpers');
  expect(read.entities.find((e) => e.name === '交易')).toMatchObject({
    key: 'Gross Sales',
    properties: expect.arrayContaining(['Region', 'Date']),
  });
  expect(read.relationships).toEqual([{ name: 'Sold by', from: '交易', to: 'Region' }]);
  expect(read.metrics).toEqual(['Rate']);
  expect(read.measures).toEqual(['Finance.Total Sales']);
  expect(() => readFabricDefinition({ parts: [part('../file.tmdl', '')] })).toThrow(/paths/);
  expect(() =>
    readFabricDefinition({ parts: [part('EntityTypes/1/definition.json', '{}')] }),
  ).toThrow(/generation 2/);
  sales.name = '../unsafe';
  expect(() => fabricRequest(model, draft)).toThrow(/file-safe/);
  sales.name = 'REGION';
  expect(() => fabricRequest(model, draft)).toThrow(/unique/);
  expect(() => fabricRequest({ ...model, stale: true }, draft)).toThrow(/Refresh/);
});
