import type { ModelLineage } from '@metricgraph/contracts';
import { traceMeasure } from '@metricgraph/graph';
import { z } from 'zod';

export const toolNames = ['list_measures', 'trace_measure', 'report_usage'] as const;
export type ToolName = (typeof toolNames)[number];
export const metadataError = 'Requested metadata is unavailable.';
const label = z.string().max(256);
const id = z.string().min(1).max(256);
export const listArguments = z.strictObject({ search: z.string().trim().max(100).optional() });
export const measureArguments = z.strictObject({ measureId: id });
const measure = z.strictObject({ id, name: label, table: label });
const column = measure;
const envelope = {
  dataTrust: z.literal('UNTRUSTED_METADATA'),
  model: z.strictObject({ id, name: label }),
  coverage: z.strictObject({
    state: z.enum(['COMPLETE', 'PARTIAL']),
    observedAt: z.iso.datetime({ offset: true }),
    synthetic: z.boolean(),
    hiddenFieldsOmitted: z.literal(true),
  }),
};
const relationship = z.strictObject({
  name: label,
  from: z.strictObject({ table: label, column: label }),
  to: z.strictObject({ table: label, column: label }),
  active: z.boolean(),
});
const report = z.strictObject({
  id,
  name: label,
  coverage: z.enum(['COMPLETE', 'PARTIAL']),
  visuals: z
    .array(
      z.strictObject({
        id,
        name: label,
        type: label,
        page: z.strictObject({ id, name: label }),
        fields: z
          .array(
            z.strictObject({
              id,
              name: label,
              table: label,
              kind: z.enum(['MEASURE', 'DIMENSION']),
              role: label,
            }),
          )
          .max(100),
      }),
    )
    .max(1000),
});
export const responseSchemas = {
  list_measures: z.strictObject({
    ...envelope,
    measures: z.array(measure).max(100),
    truncated: z.boolean(),
  }),
  trace_measure: z.strictObject({
    ...envelope,
    measure,
    upstream: z.strictObject({
      measures: z.array(measure).max(1000),
      columns: z.array(column).max(1000),
    }),
    downstream: z.strictObject({ measures: z.array(measure).max(1000) }),
    relationships: z.array(relationship).max(1000),
  }),
  report_usage: z.strictObject({ ...envelope, measure, reports: z.array(report).max(1000) }),
};

/** Strictly validate arguments before any model access or live request. */
export function validateArguments(tool: string, args: unknown): Record<string, unknown> {
  if (!toolNames.includes(tool as ToolName)) throw new Error(metadataError);
  const parsed = (tool === 'list_measures' ? listArguments : measureArguments).safeParse(args);
  if (!parsed.success) throw new Error(metadataError);
  return parsed.data;
}

/** Read only explicitly allowlisted visible metadata from one already authorized model. */
export function readMetadata(model: ModelLineage, tool: string, args: unknown): unknown {
  const arguments_ = validateArguments(tool, args);
  if (model.stale || !z.iso.datetime({ offset: true }).safeParse(model.observedAt).success)
    throw new Error(metadataError);
  const visibleMeasures = model.measures.filter((m) => !m.hidden);
  const visibleColumns = model.dimensions.filter((d) => !d.hidden);
  const fieldIds = [...visibleMeasures, ...visibleColumns].map((field) => field.id);
  if (new Set(fieldIds).size !== fieldIds.length) throw new Error(metadataError);
  const measureLabel = (m: (typeof visibleMeasures)[number]) => ({
    id: m.id,
    name: m.name,
    table: m.tableName,
  });
  const columnLabel = (d: (typeof visibleColumns)[number]) => ({
    id: d.id,
    name: d.columnName,
    table: d.tableName,
  });
  const common = {
    dataTrust: 'UNTRUSTED_METADATA' as const,
    model: { id: model.modelId, name: model.name },
    coverage: {
      state:
        model.gaps.length || model.reports.some((r) => r.coverage !== 'COMPLETE')
          ? ('PARTIAL' as const)
          : ('COMPLETE' as const),
      observedAt: model.observedAt,
      synthetic: model.synthetic,
      hiddenFieldsOmitted: true as const,
    },
  };
  let output: unknown;
  if (tool === 'list_measures') {
    const search = typeof arguments_.search === 'string' ? arguments_.search.toLowerCase() : '';
    const matches = visibleMeasures.filter((m) => m.name.toLowerCase().includes(search));
    output = {
      ...common,
      measures: matches.slice(0, 100).map(measureLabel),
      truncated: matches.length > 100,
    };
  } else {
    const selected = visibleMeasures.find((m) => m.id === arguments_.measureId);
    if (!selected) throw new Error(metadataError);
    const trace = traceMeasure(model, selected.id);
    if (tool === 'trace_measure') {
      const upstreamMeasures = trace.measures.filter((m) => !m.hidden);
      const columns = trace.dimensions.filter((d) => !d.hidden);
      const tables = new Set(
        [...columns, ...upstreamMeasures, selected].map((field) => field.tableName),
      );
      const hasColumn = (table: string, name: string) =>
        visibleColumns.some((d) => d.tableName === table && d.columnName === name);
      output = {
        ...common,
        measure: measureLabel(selected),
        upstream: {
          measures: upstreamMeasures.map(measureLabel),
          columns: columns.map(columnLabel),
        },
        downstream: {
          measures: visibleMeasures
            .filter((m) => m.id !== selected.id && trace.consumers.has(m.id))
            .map(measureLabel),
        },
        relationships: model.relationships
          .filter(
            (r) =>
              (tables.has(r.fromTable) || tables.has(r.toTable)) &&
              hasColumn(r.fromTable, r.fromColumn) &&
              hasColumn(r.toTable, r.toColumn),
          )
          .map((r) => ({
            name: r.name,
            from: { table: r.fromTable, column: r.fromColumn },
            to: { table: r.toTable, column: r.toColumn },
            active: r.active,
          })),
      };
    } else {
      const visible = new Set(visibleMeasures.map((m) => m.id));
      output = {
        ...common,
        measure: measureLabel(selected),
        reports: model.reports
          .filter((r) => r.coverage === 'COMPLETE' || r.coverage === 'PARTIAL')
          .flatMap((r) => {
            const visuals = r.visuals
              .filter((v) =>
                v.fields.some(
                  (f) =>
                    f.kind === 'MEASURE' &&
                    visible.has(f.fieldId) &&
                    trace.consumers.has(f.fieldId),
                ),
              )
              .map((v) => ({
                id: v.id,
                name: v.name,
                type: v.type,
                page: { id: v.pageId, name: v.pageName },
                fields: v.fields.flatMap((f) => {
                  const match =
                    f.kind === 'MEASURE'
                      ? visibleMeasures.find((m) => m.id === f.fieldId)
                      : visibleColumns.find((d) => d.id === f.fieldId);
                  if (!match) return [];
                  return [
                    {
                      ...('columnName' in match ? columnLabel(match) : measureLabel(match)),
                      kind: f.kind,
                      role: f.role,
                    },
                  ];
                }),
              }));
            return visuals.length
              ? [{ id: r.id, name: r.name, coverage: r.coverage, visuals }]
              : [];
          }),
      };
    }
  }
  const validated = responseSchemas[tool as ToolName].safeParse(output);
  if (!validated.success) throw new Error(metadataError);
  return validated.data;
}
