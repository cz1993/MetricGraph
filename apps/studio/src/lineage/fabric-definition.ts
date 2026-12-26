import { z } from 'zod';
import type { ModelLineage } from '@metricgraph/contracts';

const name = z.string().max(512);
const note = z.string().max(2000);
const reviewSchema = z.object({
  format: z.literal('MetricGraph ontology draft v1'),
  scopeId: name,
  workspaceId: name,
  modelId: name,
  checksum: name,
  displayName: name,
  entities: z.array(
    z.object({ table: name, name, description: note, key: name, include: z.boolean() }),
  ),
  metrics: z.array(z.object({ id: name, description: note })),
  origins: z.array(z.object({ id: name, bookOfRecord: name, evidence: note })),
});
export type ReviewDraft = z.infer<typeof reviewSchema>;
export type EntityDraft = ReviewDraft['entities'][number];

const sampleBooks: Record<string, string> = {
  'wwi:raw_Invoices': 'WWI invoice register',
  'wwi:raw_Orders': 'WWI order register',
  'wwi:raw_CustomerTransactions': 'WWI customer ledger',
  'wwi:raw_StockItemTransactions': 'WWI stock register',
  'wwi:raw_PurchaseOrders': 'WWI purchasing register',
  'wwi:raw_StockItemHoldings': 'WWI stock count',
};
export function startReview(model: ModelLineage): ReviewDraft {
  const propertyTables = new Set(model.dimensions.map((d) => d.tableName));
  return {
    format: 'MetricGraph ontology draft v1',
    scopeId: model.scopeId,
    workspaceId: model.workspaceId,
    modelId: model.modelId,
    checksum: model.checksum,
    displayName: ('Ontology_' + model.name.replace(/[^a-zA-Z0-9_]/g, '_')).slice(0, 99),
    entities: model.tables
      .map((t) => ({
        table: t.name,
        name: t.name,
        key:
          model.dimensions.find((d) => d.tableName === t.name && d.columnName === t.keyColumn)
            ?.id ?? '',
        description: '',
        include: propertyTables.has(t.name),
      }))
      .sort((a, b) => Number(b.include) - Number(a.include)),
    metrics: model.measures.map((m) => ({
      id: m.id,
      description: (m.description ?? '').slice(0, 2000),
    })),
    origins: model.assets
      .filter((a) => a.kind === 'Source')
      .map((a) =>
        model.synthetic && a.id === 'source:demo-ledger'
          ? {
              id: a.id,
              bookOfRecord: 'Revenue register',
              evidence: 'Synthetic example. Steward confirmation pending.',
            }
          : model.synthetic && Object.hasOwn(sampleBooks, a.id)
            ? {
                id: a.id,
                bookOfRecord: sampleBooks[a.id]!,
                evidence:
                  'Proposed from Microsoft’s Wide World Importers sample · ' +
                  a.name +
                  '. Review before use.',
              }
            : model.synthetic && a.id === 'wwi:supplement_Register'
              ? {
                  id: a.id,
                  bookOfRecord: 'Demo adjustments',
                  evidence:
                    'Simulated post-invoice register keyed by invoice line. No source-system credits in this release.',
                }
              : { id: a.id, bookOfRecord: '', evidence: '' },
      ),
  };
}

// A review file contains proposed edits only. All authoritative metadata,
// fields, source connections and relationships come from the current scan.
export function loadReview(model: ModelLineage, value: unknown) {
  const result = reviewSchema.safeParse(value);
  if (!result.success) throw new Error('Choose a MetricGraph ontology draft.');
  const review = result.data;
  const expected = startReview(model);
  if (
    review.modelId !== model.modelId ||
    review.workspaceId !== model.workspaceId ||
    review.scopeId !== model.scopeId ||
    review.checksum !== model.checksum
  )
    throw new Error(
      'The model, scope or metadata version differs. Review the current scan before reusing edits.',
    );
  const same = (a: string[], b: string[]) =>
    new Set(a).size === a.length && JSON.stringify(a.sort()) === JSON.stringify(b.sort());
  if (
    !same(
      review.entities.map((e) => e.table),
      expected.entities.map((e) => e.table),
    ) ||
    !same(
      review.metrics.map((m) => m.id),
      expected.metrics.map((m) => m.id),
    ) ||
    !same(
      review.origins.map((o) => o.id),
      expected.origins.map((o) => o.id),
    ) ||
    review.entities.some(
      (e) => e.key && !model.dimensions.some((d) => d.id === e.key && d.tableName === e.table),
    )
  )
    throw new Error(
      'This draft refers to different fields or connections. Check the scan and start a new draft.',
    );
  return review;
}

export function reviewFile(model: ModelLineage, draft: ReviewDraft) {
  return {
    ...draft,
    evidence: {
      status: 'DRAFT',
      observedAt: model.observedAt,
      stale: model.stale,
      synthetic: model.synthetic,
      model: model.name,
      sourceId: model.sourceId,
      gaps: model.gaps,
      assets: model.assets,
      inputs: model.inputs,
      tables: model.tables,
      relationships: model.relationships,
      properties: model.dimensions,
      measures: model.measures,
      reports: model.reports,
    },
  };
}

const identifier = (value: string) => {
  if (!value.trim() || /[\p{Cc}\u2028\u2029]/u.test(value))
    throw new Error('A field name contains an unsupported control character.');
  return "'" + value.replaceAll("'", "''") + "'";
};
function dataType(value: string) {
  const types: Record<string, string> = {
    int64: 'int64',
    integer: 'int64',
    string: 'string',
    boolean: 'boolean',
    double: 'double',
    datetime: 'dateTime',
    date: 'dateTime',
    decimal: 'decimal',
  };
  const key = value.toLowerCase();
  if (!Object.hasOwn(types, key))
    throw new Error('Review unsupported property type ' + value + ' or exclude its entity.');
  return types[key]!;
}
function encode(text: string) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

// Native Create Ontology request for an unbound, ontology-first schema.
// Fabric's Generate Ontology action owns the semantic model bindings.
export function fabricRequest(model: ModelLineage, draft: ReviewDraft) {
  if (model.stale) throw new Error('Refresh this scope before preparing a Fabric schema.');
  const { displayName } = draft;
  if (!/^[A-Za-z][A-Za-z0-9_]{0,98}$/.test(displayName))
    throw new Error(
      'Start the ontology name with a letter. Use up to 99 letters, digits or underscores.',
    );
  const entities = draft.entities.filter((e) => e.include);
  if (!entities.length) throw new Error('Include at least one entity.');
  const names = new Set<string>();
  const parts: { path: string; payload: string; payloadType: 'InlineBase64' }[] = [];
  function part(path: string, text: string) {
    parts.push({ path, payloadType: 'InlineBase64', payload: encode(text + '\n') });
  }
  part(
    '.platform',
    JSON.stringify({
      $schema:
        'https://developer.microsoft.com/json-schemas/fabric/gitIntegration/platformProperties/2.0.0/schema.json',
      metadata: { type: 'Ontology', displayName },
      config: { version: '2.0', logicalId: crypto.randomUUID() },
    }),
  );
  part('database.tmdl', 'database\n\tcompatibilityLevel: 1000000');
  part('namespaces/default.tmdl', 'namespace default');
  for (const e of entities) {
    if (!/^[\p{L}\p{N}_][\p{L}\p{N} _-]{0,127}$/u.test(e.name) || e.name !== e.name.trim())
      throw new Error(
        'Choose a file-safe entity name for ' +
          e.table +
          ' using letters, numbers, spaces, underscores or hyphens.',
      );
    if (names.has(e.name.toLowerCase()))
      throw new Error('Entity names must be unique. Check ' + e.name + '.');
    names.add(e.name.toLowerCase());
    const columns = model.dimensions.filter((c) => c.tableName === e.table);
    const key = columns.find((c) => c.id === e.key);
    const lines = e.description.trim()
      ? e.description
          .trim()
          .split(/[\r\n\u2028\u2029]+/u)
          .map((s) => '/// ' + s)
      : [];
    lines.push('entity ' + identifier(e.name));
    if (key) lines.push('\tkeyProperty: ' + identifier(key.columnName));
    for (const c of columns)
      lines.push(
        '',
        '\tproperty ' + identifier(c.columnName),
        '\t\tdataType: ' + dataType(c.dataType),
      );
    part('entities/' + e.name + '.tmdl', lines.join('\n'));
  }
  part(
    'model.tmdl',
    [
      'model Model',
      '',
      ...entities.map((e) => 'ref entity ' + identifier(e.name)),
      '',
      'ref namespace default',
    ].join('\n'),
  );
  return { displayName, definition: { parts } };
}

export interface NativeEntity {
  name: string;
  table: string;
  key: string;
  properties: string[];
  lineageTag: string;
}
export interface NativeOntology {
  name: string;
  logicalId: string;
  version: string;
  entities: NativeEntity[];
  relationships: { name: string; from: string; to: string }[];
  metrics: string[];
  measures: string[];
}
const unquote = (text: string) =>
  text.startsWith("'") && text.endsWith("'") ? text.slice(1, -1).replaceAll("''", "'") : text;
const attribute = (lines: string[], key: string) =>
  unquote(
    lines
      .find((l) => l.startsWith(key + ':'))
      ?.slice(key.length + 1)
      .trim() ?? '',
  );
const nativeSchema = z.object({
  parts: z
    .array(
      z.object({
        path: z.string().max(600),
        payload: z.string(),
        payloadType: z.literal('InlineBase64'),
      }),
    )
    .min(1)
    .max(5000),
});

// Read only declarations. Do not evaluate formulas, rules, links or M.
// This is a comparison view, it never re-serializes an imported definition.
export function readFabricDefinition(raw: unknown): NativeOntology {
  const input = raw && typeof raw === 'object' && 'definition' in raw ? raw.definition : raw;
  const parsed = nativeSchema.safeParse(input);
  if (!parsed.success)
    throw new Error('Choose a Fabric Get Definition JSON file with InlineBase64 parts.');
  const parts = new Map<string, string>();
  let size = 0;
  for (const p of parsed.data.parts) {
    size += p.payload.length;
    if (
      size > 16_000_000 ||
      parts.has(p.path) ||
      p.path.includes('..') ||
      p.path.startsWith('/') ||
      p.path.includes('\\')
    )
      throw new Error('Check the definition size and part paths.');
    if (
      !/^(\.platform|database\.tmdl|entityRelationships\.tmdl|(?:entities|tables|metrics)\/[^/]+\.tmdl)$/.test(
        p.path,
      )
    )
      continue;
    const bytes = Uint8Array.from(atob(p.payload), (c) => c.charCodeAt(0));
    parts.set(p.path, new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  }
  if (!parts.has('.platform') || !parts.has('database.tmdl'))
    throw new Error('This view supports Fabric generation 2 ontology definitions in TMDL.');
  const platform = z
    .object({
      metadata: z.object({ type: z.literal('Ontology'), displayName: name }),
      config: z.object({ logicalId: name, version: name }),
    })
    .safeParse(JSON.parse(parts.get('.platform')!));
  if (!platform.success) throw new Error('The file is missing Fabric ontology identity metadata.');
  const result: NativeOntology = {
    name: platform.data.metadata.displayName,
    logicalId: platform.data.config.logicalId,
    version: platform.data.config.version,
    entities: [],
    relationships: [],
    metrics: [],
    measures: [],
  };
  for (const [path, text] of parts) {
    const lines = text.split(/\r?\n/).map((s) => s.trim());
    const declaration = (key: string) =>
      unquote(
        lines
          .find((l) => l.startsWith(key + ' '))
          ?.slice(key.length + 1)
          .trim() ?? '',
      );
    if (path.startsWith('entities/')) {
      const entity = declaration('entity');
      if (!entity) throw new Error('An entity declaration is missing.');
      const header = lines.slice(
        0,
        lines.findIndex((l) => l.startsWith('property ')) < 0
          ? lines.length
          : lines.findIndex((l) => l.startsWith('property ')),
      );
      result.entities.push({
        name: entity,
        table: attribute(header, 'backingTable'),
        key: attribute(header, 'keyProperty'),
        lineageTag: attribute(header, 'lineageTag'),
        properties: lines
          .filter((l) => l.startsWith('property '))
          .map((l) => unquote(l.slice(9).trim())),
      });
    }
    if (path === 'entityRelationships.tmdl')
      for (const block of text.split(/^entityRelationship[ \t]+/m).slice(1)) {
        const rows = block.split(/\r?\n/).map((s) => s.trim());
        result.relationships.push({
          name: unquote(rows[0]!),
          from: attribute(rows, 'fromEntity'),
          to: attribute(rows, 'toEntity'),
        });
      }
    if (path.startsWith('metrics/') && declaration('metric'))
      result.metrics.push(declaration('metric'));
    if (path.startsWith('tables/'))
      for (const line of lines) {
        const match = line.match(/^measure\s+('(?:[^']|'')+'|[^=]+?)\s*=/);
        if (match) result.measures.push(declaration('table') + '.' + unquote(match[1]!));
      }
  }
  return result;
}
