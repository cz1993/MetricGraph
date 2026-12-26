import type {
  LineageDimension,
  LineageIndexItem,
  LineageMeasure,
  LineageReport,
  ModelLineage,
  ModelSources,
  ObservedMeasure,
} from '@metricgraph/contracts';

type Field = { id: string; table: string; name: string; kind: 'MEASURE' | 'DIMENSION' };

// Keep qualified names separate from unqualified names, even when the
// field itself contains a dot. A duplicate key never resolves by row order.
export function fieldIndex(fields: Field[]) {
  const byKey = new Map<string, Field | null>();
  const key = (table: string | null, name: string, kind?: Field['kind']) =>
    JSON.stringify([table?.toLowerCase(), name.toLowerCase(), kind]);
  for (const field of fields) {
    for (const table of [field.table, null]) {
      for (const kind of [field.kind, undefined]) {
        const k = key(table, field.name, kind);
        byKey.set(k, byKey.has(k) ? null : field);
      }
    }
  }
  return (table: string | null, name: string, kind?: Field['kind']) =>
    byKey.get(key(table, name, kind));
}

// This is a conservative DAX reference extractor, not a runtime evaluation.
// Skip literals and comments. Never recover an unknown qualifier by name.
export function daxReferences(
  expression: string,
  resolve: ReturnType<typeof fieldIndex>,
  tables = new Map<string, string>(),
) {
  const references = new Map<string, Field>();
  const tableDependencies = new Set<string>();
  let unresolved = expression.trim() ? 0 : 1;
  const tokens =
    /"(?:[^"]|"")*(?:"|$)|(?:\/\/|--)[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{N}_]*))?\[((?:[^\]]|\]\])+)\]|\b(?:COUNTROWS|ALL|ALLSELECTED|ALLEXCEPT|ALLNOBLANKROW|REMOVEFILTERS|FILTER|CALCULATETABLE|RELATEDTABLE|SUMX|MINX|MAXX|AVERAGEX|COUNTX|DISTINCT|VALUES)\s*\(\s*(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{N}_]*))\s*(?=[,;)])/giu;
  for (const [, quoted, plain, field, quotedTable, plainTable] of expression.matchAll(tokens)) {
    const tableName = quotedTable?.replaceAll("''", "'") ?? plainTable;
    if (tableName) {
      const resolved = tables.get(tableName.toLowerCase());
      if (resolved) tableDependencies.add(resolved);
      else unresolved++;
      continue;
    }
    if (!field) continue;
    const table = quoted?.replaceAll("''", "'") ?? plain ?? null;
    const name = field.replaceAll(']]', ']');
    // An unqualified DAX reference resolves a model measure first.
    const match =
      table === null
        ? (resolve(null, name, 'MEASURE') ?? resolve(null, name))
        : resolve(table, name);
    if (!match) unresolved++;
    else references.set(match.id, match);
  }
  return {
    references: [...references.values()],
    tableDependencies: [...tableDependencies],
    unresolved,
  };
}

export function buildLineage(
  index: LineageIndexItem,
  checksum: string,
  sources: ModelSources,
  measures: ObservedMeasure[],
  columns: LineageDimension[],
  reports: LineageReport[],
): ModelLineage {
  const dimensions = columns.map(({ id, tableName, columnName, dataType, hidden }) => ({
    id,
    tableName,
    columnName,
    dataType,
    hidden,
  }));
  const resolve = fieldIndex([
    ...measures.map((m) => ({
      id: m.id,
      table: m.tableName,
      name: m.name,
      kind: 'MEASURE' as const,
    })),
    ...dimensions.map((d) => ({
      id: d.id,
      table: d.tableName,
      name: d.columnName,
      kind: 'DIMENSION' as const,
    })),
  ]);
  const tables = new Map(sources.tables.map((t) => [t.name.toLowerCase(), t.name]));
  const metrics: LineageMeasure[] = measures.map(
    ({
      id,
      tableName,
      name,
      expression,
      expressionHash,
      description,
      formatString,
      displayFolder,
      hidden,
    }) => {
      const parsed = daxReferences(expression, resolve, tables);
      return {
        id,
        tableName,
        name,
        expression,
        expressionHash,
        description,
        formatString,
        displayFolder,
        hidden,
        tableDependencies: parsed.tableDependencies,
        dependencies: parsed.references.filter((r) => r.id !== id).map((r) => r.id),
        unresolved: parsed.unresolved + Number(parsed.references.some((r) => r.id === id)),
      };
    },
  );
  const gaps = new Set(sources.gaps);
  if (metrics.some((m) => m.unresolved))
    gaps.add('Some DAX expressions or field references could not be resolved.');
  if (reports.some((r) => r.coverage !== 'COMPLETE'))
    gaps.add('Some report visuals could not be inspected.');
  if (!reports.length) gaps.add('No bound reports were observed in this scope.');
  const mapped = new Set(sources.tables.filter((t) => t.sourceIds.length).map((t) => t.name));
  if (
    dimensions.some((d) => !mapped.has(d.tableName)) ||
    metrics.some((m) => m.tableDependencies.some((t) => !mapped.has(t)))
  )
    gaps.add(
      'Some tables lack a verified source mapping. Model inputs alone cannot establish a field’s origin.',
    );
  return {
    ...index,
    ...sources,
    checksum,
    dimensions,
    measures: metrics,
    reports,
    gaps: [...gaps],
  };
}

// An observation stays at the granularity of a single report, page and visual.
// Never materialize a Cartesian product of fields that merely share a model.
export function visualPairs(model: ModelLineage) {
  return model.reports.flatMap((report) =>
    report.visuals.flatMap((visual) => {
      const dimensions = visual.fields.filter((f) => f.kind === 'DIMENSION');
      return visual.fields
        .filter((f) => f.kind === 'MEASURE')
        .map((measure) => ({ report, visual, measure, dimensions }));
    }),
  );
}

function downstream(model: ModelLineage, seeds: string[]) {
  const consumers = new Set(seeds);
  const reverse = new Map<string, string[]>();
  for (const metric of model.measures)
    for (const target of metric.dependencies) {
      const list = reverse.get(target) ?? [];
      list.push(metric.id);
      reverse.set(target, list);
    }
  for (const current of consumers)
    for (const dependent of reverse.get(current) ?? []) consumers.add(dependent);
  return { consumers, reverse };
}

function tableConsumers(model: ModelLineage, tables: Set<string>) {
  return downstream(model, [
    ...model.dimensions.filter((d) => tables.has(d.tableName)).map((d) => d.id),
    ...model.measures
      .filter((m) => m.tableDependencies.some((t) => tables.has(t)))
      .map((m) => m.id),
  ]).consumers;
}

// A measure's home table can be a display folder with no physical fields.
// Keep storage, calculation and visual context as distinct reasons for a link.
export function entityMetrics(model: ModelLineage, table: string) {
  const consumers = tableConsumers(model, new Set([table]));
  const properties = new Set(
    model.dimensions.filter((d) => d.tableName === table).map((d) => d.id),
  );
  const byMeasure = new Map<string, ReturnType<typeof visualPairs>>();
  for (const binding of visualPairs(model)) {
    const id = binding.measure.fieldId;
    const uses = byMeasure.get(id) ?? [];
    uses.push(binding);
    byMeasure.set(id, uses);
  }
  return model.measures.flatMap((measure) => {
    const uses = byMeasure.get(measure.id) ?? [];
    const input = consumers.has(measure.id);
    const context = uses.some((u) => u.dimensions.some((d) => properties.has(d.fieldId)));
    if (measure.tableName !== table && !input && !context) return [];
    return [{ measure, input, context, uses }];
  });
}

export function sourceImpact(model: ModelLineage, id: string) {
  const affected = new Set([id]);
  // Items can feed several flows, with paths converging on one model.
  const next = new Map<string, string[]>();
  for (const a of model.assets)
    for (const source of a.upstream) {
      const consumers = next.get(source) ?? [];
      consumers.push(a.id);
      next.set(source, consumers);
    }
  for (const source of affected) for (const target of next.get(source) ?? []) affected.add(target);
  const tables = new Set(
    model.tables.filter((t) => t.sourceIds.some((s) => affected.has(s))).map((t) => t.name),
  );
  const fields = tableConsumers(model, tables);
  const measures = model.measures.filter((m) => fields.has(m.id));
  const visuals = model.reports.flatMap((r) =>
    r.visuals
      .filter((v) => v.fields.some((f) => fields.has(f.fieldId)))
      .map((v) => ({ report: r.name, visual: v })),
  );
  return { tables, measures, visuals };
}

export function traceMeasure(model: ModelLineage, id: string) {
  const byId = new Map(model.measures.map((m) => [m.id, m]));
  const upstream = new Set<string>();
  const { consumers, reverse } = downstream(model, [id]);
  const frontier = [id];
  let cycle = false;
  const visited = new Set<string>();
  const active = new Set<string>();
  // Explicit stack so long chains and cycles cannot overflow the call stack.
  while (frontier.length) {
    const current = frontier.at(-1)!;
    if (active.has(current)) {
      active.delete(current);
      frontier.pop();
      continue;
    }
    if (visited.has(current)) {
      frontier.pop();
      continue;
    }
    visited.add(current);
    active.add(current);
    for (const target of byId.get(current)?.dependencies ?? []) {
      if (active.has(target)) {
        cycle = true;
        continue;
      }
      upstream.add(target);
      if (!visited.has(target)) frontier.push(target);
    }
  }
  const dimensions = model.dimensions.filter((d) => upstream.has(d.id));
  const tables = new Set(dimensions.map((d) => d.tableName));
  for (const field of visited)
    for (const table of byId.get(field)?.tableDependencies ?? []) tables.add(table);
  const sources = new Set(
    model.tables.filter((t) => tables.has(t.name)).flatMap((t) => t.sourceIds),
  );
  const assets = new Map(model.assets.map((a) => [a.id, a]));
  for (const source of sources)
    for (const parent of assets.get(source)?.upstream ?? []) sources.add(parent);
  const uses = visualPairs(model).filter((pair) => consumers.has(pair.measure.fieldId));
  return {
    measures: model.measures.filter((m) => upstream.has(m.id)),
    dimensions,
    sources,
    tables,
    uses,
    consumers,
    reverse,
    cycle,
  };
}
