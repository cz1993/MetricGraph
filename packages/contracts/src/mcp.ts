import { z } from 'zod';

// Closed, shared contracts keep the evidence bridge distinct from Microsoft data
// query and model authoring tools. All returned labels remain untrusted input.
const label = z.string().max(256);
const id = z.string().min(1).max(256);
const measure = z.strictObject({ id, name: label, table: label });
const column = measure;
const coverage = z.strictObject({
  state: z.enum(['COMPLETE', 'PARTIAL']),
  observedAt: z.iso.datetime({ offset: true }),
  synthetic: z.boolean(),
  hiddenFieldsOmitted: z.literal(true),
});
const modelLabel = z.strictObject({ id, name: label });
const graphPath = z
  .string()
  .max(4096)
  .regex(/^\/graph\?/);
const evidence = z.strictObject({
  status: z.enum(['OBSERVED', 'PARTIAL', 'UNAVAILABLE']),
  snapshotId: id,
  graphPath,
  limitations: z.array(label).max(20),
});
const envelope = {
  dataTrust: z.literal('UNTRUSTED_METADATA'),
  model: modelLabel,
  coverage,
  evidence,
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
        direct: z.boolean(),
        via: z.array(measure).max(1000),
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
const comparison = {
  ...envelope,
  measure,
  peer: z.strictObject({ model: modelLabel, measure, coverage, evidence }),
  definitionMatch: z.enum(['IDENTICAL', 'DIFFERENT', 'UNRESOLVED']),
  sharedInputs: z.array(label).max(1000),
  changedInputs: z.array(label).max(1000),
  primaryOnlyInputs: z.array(label).max(1000),
  comparisonOnlyInputs: z.array(label).max(1000),
  primaryColumns: z.array(column).max(1000),
  comparisonColumns: z.array(column).max(1000),
  numericalVariance: z.literal('NOT_EVALUATED'),
};

export const mcpToolNames = [
  'mg_resolve_metric',
  'mg_compare_definitions',
  'mg_explain_variance',
  'mg_trace_business_lineage',
  'mg_assess_change_impact',
  'mg_detect_definition_drift',
  'mg_get_governance_evidence',
  'mg_get_evidence_graph',
] as const;
export type McpTool = (typeof mcpToolNames)[number];
export const mcpRequiresPair = (tool: McpTool) =>
  tool === 'mg_compare_definitions' || tool === 'mg_explain_variance';
export const mcpToolInfo: Record<McpTool, { title: string; description: string }> = {
  mg_resolve_metric: {
    title: 'Resolve a business metric',
    description:
      'Find visible implementations matching a metric name in the reviewed snapshot. Set target to comparison only when a second model was explicitly granted. Returns candidate IDs and ambiguity without assigning business approval.',
  },
  mg_compare_definitions: {
    title: 'Compare metric definitions',
    description:
      'Compare two explicitly reviewed implementations using the root expression and reachable input definitions. No DAX expressions or values are returned.',
  },
  mg_explain_variance: {
    title: 'Explain a metric discrepancy',
    description:
      'Explain observed definition and dependency differences between reviewed implementations. This tool never calculates amounts. Reconcile totals separately using authorized Microsoft queries.',
  },
  mg_trace_business_lineage: {
    title: 'Trace business lineage',
    description:
      'Trace a metric through visible input fields and related measures. Source labels remain redacted, and a book of record requires separate steward evidence.',
  },
  mg_assess_change_impact: {
    title: 'Assess change impact',
    description:
      'Find observed report pages, visuals and dependent measures that use a selected implementation. Includes direct and indirect bindings and coverage limits. Does not execute a change.',
  },
  mg_detect_definition_drift: {
    title: 'Check definition drift',
    description:
      'Compare a metric and its reachable inputs with an authorized historical snapshot of the same implementation. Reports when a baseline is unavailable.',
  },
  mg_get_governance_evidence: {
    title: 'Review governance evidence',
    description:
      'Read actual authorized contract, binding, approval and validation references for a metric. Missing governance evidence returns unknown status.',
  },
  mg_get_evidence_graph: {
    title: 'Open an evidence graph',
    description:
      'Return bounded visible measure and visual nodes, evidence edges and a scoped Graph Explorer path from the reviewed snapshot.',
  },
};
export const mcpArgumentSchemas = {
  mg_resolve_metric: z.strictObject({
    search: z.string().trim().min(1).max(100),
    target: z.enum(['primary', 'comparison']).optional(),
  }),
  mg_compare_definitions: z.strictObject({ measureId: id, comparisonMeasureId: id }),
  mg_explain_variance: z.strictObject({ measureId: id, comparisonMeasureId: id }),
  mg_trace_business_lineage: z.strictObject({ measureId: id }),
  mg_assess_change_impact: z.strictObject({ measureId: id }),
  mg_detect_definition_drift: z.strictObject({ measureId: id }),
  mg_get_governance_evidence: z.strictObject({ measureId: id }),
  mg_get_evidence_graph: z.strictObject({ measureId: id }),
};
export const mcpGovernanceSchema = z.strictObject({
  measureId: id,
  observedAt: z.iso.datetime({ offset: true }),
  status: z.enum(['APPROVED', 'IN_REVIEW', 'DRAFT', 'REJECTED', 'UNKNOWN']),
  contractIds: z.array(id).max(100),
  bindingIds: z.array(id).max(100),
  approvalIds: z.array(id).max(100),
  validation: z.enum(['PASSED', 'FAILED', 'UNKNOWN']),
});
export type McpGovernanceEvidence = z.infer<typeof mcpGovernanceSchema>;
export const mcpResponseSchemas = {
  mg_resolve_metric: z.strictObject({
    ...envelope,
    measures: z.array(measure).max(100),
    truncated: z.boolean(),
    resolution: z.enum(['NO_MATCH', 'CANDIDATE', 'AMBIGUOUS']),
    approval: z.literal('NOT_ESTABLISHED'),
  }),
  mg_compare_definitions: z.strictObject(comparison),
  mg_explain_variance: z.strictObject({
    ...comparison,
    explanation: z.enum([
      'DEFINITION_DIFFERENCE',
      'NO_DEFINITION_DIFFERENCE',
      'INSUFFICIENT_EVIDENCE',
    ]),
  }),
  mg_trace_business_lineage: z.strictObject({
    ...envelope,
    measure,
    upstream: z.strictObject({
      measures: z.array(measure).max(1000),
      columns: z.array(column).max(1000),
    }),
    downstream: z.strictObject({ measures: z.array(measure).max(1000) }),
    relationships: z.array(relationship).max(1000),
    sources: z.strictObject({
      observedCount: z.number().int().nonnegative(),
      steps: z
        .array(
          z.strictObject({
            ref: id,
            kind: z.enum([
              'Source',
              'Dataflow',
              'Datamart',
              'Upstream model',
              'Transformation',
              'Warehouse table',
            ]),
            upstream: z.array(id).max(120),
            feedsTables: z.array(label).max(1000),
          }),
        )
        .max(120),
      truncated: z.boolean(),
      labels: z.literal('REDACTED'),
      bookOfRecord: z.literal('UNASSIGNED'),
    }),
  }),
  mg_assess_change_impact: z.strictObject({
    ...envelope,
    measure,
    reports: z.array(report).max(1000),
    dependents: z.array(measure).max(1000),
    change: z.literal('NOT_EXECUTED'),
  }),
  mg_detect_definition_drift: z.strictObject({
    ...envelope,
    measure,
    status: z.enum(['BASELINE_REQUIRED', 'CHANGED', 'UNCHANGED', 'UNRESOLVED']),
    baseline: z
      .strictObject({ snapshotId: id, observedAt: z.iso.datetime({ offset: true }) })
      .nullable(),
    addedInputs: z.array(label).max(1000),
    removedInputs: z.array(label).max(1000),
    changedInputs: z.array(label).max(1000),
  }),
  mg_get_governance_evidence: z.strictObject({
    ...envelope,
    measure,
    governance: mcpGovernanceSchema,
  }),
  mg_get_evidence_graph: z.strictObject({
    ...envelope,
    measure,
    nodes: z
      .array(z.strictObject({ id, kind: z.enum(['MEASURE', 'VISUAL']), name: label }))
      .max(120),
    edges: z
      .array(z.strictObject({ from: id, to: id, kind: z.enum(['DEPENDS_ON', 'USED_BY']) }))
      .max(480),
    truncated: z.boolean(),
  }),
};
