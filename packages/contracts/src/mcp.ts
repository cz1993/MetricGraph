import { z } from 'zod';

// Shared by the stdio connector and the browser walkthrough. Keep every shape
// closed so unreviewed metadata cannot pass through to a client.
const label = z.string().max(256);
const id = z.string().min(1).max(256);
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
export const mcpResponseSchemas = {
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

export type McpTool = keyof typeof mcpResponseSchemas;
