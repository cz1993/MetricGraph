import {
  mcpArgumentSchemas,
  mcpGovernanceSchema,
  mcpResponseSchemas,
  mcpToolNames,
  type KpiRegistry,
  type McpGovernanceEvidence,
  type ModelLineage,
} from '@metricgraph/contracts';
import { traceMeasure } from '@metricgraph/graph';
import { z } from 'zod';

export const toolNames = mcpToolNames;
export type ToolName = (typeof toolNames)[number];
export const metadataError = 'Requested metric evidence is unavailable.';
export type GovernanceRegistry = Pick<
  KpiRegistry,
  'contractVersions' | 'implementationBindings' | 'bindingReviews'
> &
  Partial<Pick<KpiRegistry, 'variants' | 'projections'>>;
export type EvidenceContext = {
  comparison?: ModelLineage;
  baseline?: ModelLineage;
  governance?: McpGovernanceEvidence;
};
export function validateArguments(tool: string, args: unknown): Record<string, unknown> {
  if (!toolNames.includes(tool as ToolName)) throw new Error(metadataError);
  const parsed = mcpArgumentSchemas[tool as ToolName].safeParse(args);
  if (!parsed.success) throw new Error(metadataError);
  return parsed.data;
}
function verifyModel(model: ModelLineage) {
  if (
    model.stale ||
    !model.checksum ||
    !z.iso.datetime({ offset: true }).safeParse(model.observedAt).success
  )
    throw new Error(metadataError);
  const ids = [...model.measures, ...model.dimensions].map((f) => f.id);
  if (new Set(ids).size !== ids.length) throw new Error(metadataError);
}
const measureLabel = (m: ModelLineage['measures'][number]) => ({
  id: m.id,
  name: m.name,
  table: m.tableName,
});
const columnLabel = (d: ModelLineage['dimensions'][number]) => ({
  id: d.id,
  name: d.columnName,
  table: d.tableName,
});
const modelLabel = (m: ModelLineage) => ({ id: m.modelId, name: m.name });
const coverage = (model: ModelLineage) => ({
  state:
    model.gaps.length || model.reports.some((r) => r.coverage !== 'COMPLETE')
      ? ('PARTIAL' as const)
      : ('COMPLETE' as const),
  observedAt: model.observedAt,
  synthetic: model.synthetic,
  hiddenFieldsOmitted: true as const,
});
const graphPath = (model: ModelLineage, measureId: string) =>
  '/graph?' +
  new URLSearchParams({
    lens: 'LINEAGE',
    scopeId: model.scopeId,
    modelId: model.modelId,
    ...(measureId ? { measureId } : {}),
  }).toString();
function envelope(model: ModelLineage, measureId: string) {
  const observed = coverage(model);
  return {
    dataTrust: 'UNTRUSTED_METADATA' as const,
    model: modelLabel(model),
    coverage: observed,
    evidence: {
      status: observed.state === 'COMPLETE' ? ('OBSERVED' as const) : ('PARTIAL' as const),
      snapshotId: model.checksum,
      graphPath: graphPath(model, measureId),
      limitations:
        observed.state === 'COMPLETE'
          ? []
          : ['Coverage is partial. Missing paths cannot establish absence.'],
    },
  };
}
const selectedMeasure = (model: ModelLineage, id: unknown) => {
  const measure = model.measures.find((m) => m.id === id && !m.hidden);
  if (!measure) throw new Error(metadataError);
  return measure;
};
const unique = (values: string[]) => [...new Set(values)];
type Measure = ModelLineage['measures'][number];
type Trace = ReturnType<typeof traceMeasure>;

// Match model-local references by qualified field, never by an ID from the other
// snapshot. The signatures are private and must not enter the tool response.
function definition(root: Measure, trace: Trace) {
  const measures = [root, ...trace.measures];
  if (
    trace.cycle ||
    measures.some((m) => m.hidden || m.unresolved || !m.expression.trim()) ||
    trace.dimensions.some((d) => d.hidden)
  )
    return null;
  const keys = new Map<string, string>();
  for (const m of trace.measures) keys.set(m.id, JSON.stringify(['measure', m.tableName, m.name]));
  for (const d of trace.dimensions)
    keys.set(d.id, JSON.stringify(['column', d.tableName, d.columnName, d.dataType]));
  if (
    new Set(keys.values()).size !== keys.size ||
    measures.some((m) => m.dependencies.some((id) => !keys.has(id)))
  )
    return null;
  const signature = (m: Measure) =>
    JSON.stringify([
      m.expression,
      m.dependencies.map((id) => keys.get(id)).sort(),
      m.tableDependencies.toSorted(),
    ]);
  return {
    root: signature(root),
    inputs: new Map(
      trace.measures.map((m) => [keys.get(m.id)!, { name: m.name, signature: signature(m) }]),
    ),
  };
}
function compareDefinitions(primary: Measure, trace: Trace, peer: Measure, peerTrace: Trace) {
  const left = definition(primary, trace);
  const right = definition(peer, peerTrace);
  if (!left || !right) return { match: 'UNRESOLVED' as const, changedInputs: [] };
  const changedInputs: string[] = [];
  let identical = left.root === right.root && left.inputs.size === right.inputs.size;
  for (const [key, input] of left.inputs) {
    const other = right.inputs.get(key);
    if (!other || other.signature !== input.signature) {
      identical = false;
      if (other) changedInputs.push(input.name);
    }
  }
  return {
    match: identical ? ('IDENTICAL' as const) : ('DIFFERENT' as const),
    changedInputs: unique(changedInputs),
  };
}

// Registry evidence is derived by the API after scope authorization. No model
// annotation, endorsement, matching name or browser draft can establish approval.
export function governanceEvidence(
  model: ModelLineage,
  measureId: string,
  registry: GovernanceRegistry,
  metadataChecksum?: string,
): McpGovernanceEvidence {
  verifyModel(model);
  const measure = selectedMeasure(model, measureId);
  const bindings = registry.implementationBindings.filter((b) => b.measureId === measureId);
  const contracts = registry.contractVersions.filter((c) =>
    bindings.some((b) => b.contractVersionId === c.id),
  );
  const reviews = registry.bindingReviews.filter((r) => {
    const binding = bindings.find((b) => b.id === r.bindingId);
    const contract = contracts.find((c) => c.id === r.contractVersionId);
    const variant = registry.variants?.find((v) => v.id === r.variantId);
    const projection = registry.projections?.find((p) => p.id === r.projectionId);
    const day = model.observedAt.slice(0, 10);
    return (
      binding &&
      contract &&
      r.semanticModelId === model.modelId &&
      r.measureId === measureId &&
      !!metadataChecksum &&
      r.sourceChecksum === metadataChecksum &&
      r.sourceId === model.sourceId &&
      r.expressionHash === measure.expressionHash &&
      r.contractVersionId === binding.contractVersionId &&
      r.variantId === binding.variantId &&
      r.projectionId === binding.projectionId &&
      (!r.variantId ||
        (variant &&
          variant.kpiConceptId === contract.kpiConceptId &&
          ['APPROVED', 'ACTIVE'].includes(variant.lifecycle) &&
          !variant.systemTo &&
          variant.validFrom <= day &&
          (!variant.validTo || variant.validTo > day) &&
          Date.parse(variant.updatedAt) <= Date.parse(r.decidedAt))) &&
      (!r.projectionId ||
        (projection &&
          projection.kpiConceptId === contract.kpiConceptId &&
          Date.parse(projection.updatedAt) <= Date.parse(r.decidedAt))) &&
      r.conformance === binding.conformance &&
      ['EXACT', 'EQUIVALENT'].includes(binding.conformance) &&
      binding.validationState === 'PASSED' &&
      r.grain === contract.grain &&
      r.timeBasis === contract.timeBasis &&
      r.unit === contract.unit &&
      r.format === contract.format &&
      measure.formatString === contract.format &&
      Date.parse(r.decidedAt) >=
        Math.max(Date.parse(binding.updatedAt), Date.parse(contract.updatedAt)) &&
      r.validFrom <= model.observedAt.slice(0, 10) &&
      (!r.validTo || r.validTo > model.observedAt.slice(0, 10))
    );
  });
  const approved =
    coverage(model).state === 'COMPLETE' &&
    !measure.unresolved &&
    bindings.length === 1 &&
    contracts.length === 1 &&
    reviews.length === 1 &&
    ['APPROVED', 'ACTIVE'].includes(contracts[0]!.lifecycle) &&
    contracts[0]!.immutable &&
    contracts[0]!.systemTo === null &&
    contracts[0]!.validFrom <= model.observedAt.slice(0, 10) &&
    (!contracts[0]!.validTo || contracts[0]!.validTo > model.observedAt.slice(0, 10));
  const status = approved
    ? 'APPROVED'
    : contracts.some((c) => c.lifecycle === 'IN_REVIEW')
      ? 'IN_REVIEW'
      : contracts.some((c) => c.lifecycle === 'DRAFT')
        ? 'DRAFT'
        : 'UNKNOWN';
  return mcpGovernanceSchema.parse({
    measureId,
    observedAt: model.observedAt,
    status,
    contractIds: contracts.map((c) => c.id),
    bindingIds: bindings.map((b) => b.id),
    approvalIds: approved ? reviews.map((r) => r.decisionId) : [],
    validation: bindings.some((b) => b.validationState === 'FAILED')
      ? 'FAILED'
      : bindings.length > 0 && bindings.every((b) => b.validationState === 'PASSED')
        ? 'PASSED'
        : 'UNKNOWN',
  });
}

export function previewArguments(
  model: ModelLineage,
  tool: ToolName,
  measureId: string,
  comparison?: ModelLineage,
): Record<string, unknown> {
  const measure = selectedMeasure(model, measureId);
  if (tool === 'mg_resolve_metric') return { search: measure.name };
  if (tool === 'mg_compare_definitions' || tool === 'mg_explain_variance') {
    const peer = comparison?.measures.find((m) => !m.hidden && m.name === measure.name);
    return { measureId, comparisonMeasureId: peer?.id ?? measureId };
  }
  return { measureId };
}

/** Read an allowlisted projection of explicitly authorized current snapshots. */
export function readMetadata(
  model: ModelLineage,
  tool: string,
  args: unknown,
  context: EvidenceContext = {},
): unknown {
  const input = validateArguments(tool, args);
  verifyModel(model);
  const visible = model.measures.filter((m) => !m.hidden);
  let output: unknown;
  if (tool === 'mg_resolve_metric') {
    const target = input.target === 'comparison' ? context.comparison : model;
    if (
      !target ||
      target.scopeId !== model.scopeId ||
      (input.target === 'comparison' && target.modelId === model.modelId)
    )
      throw new Error(metadataError);
    verifyModel(target);
    const found = target.measures
      .filter((m) => !m.hidden)
      .filter((m) => m.name.toLowerCase().includes(String(input.search).toLowerCase()));
    output = {
      ...envelope(target, found.length === 1 ? found[0]!.id : ''),
      measures: found.slice(0, 100).map(measureLabel),
      truncated: found.length > 100,
      resolution: found.length > 1 ? 'AMBIGUOUS' : found.length ? 'CANDIDATE' : 'NO_MATCH',
      approval: 'NOT_ESTABLISHED',
    };
  } else {
    const selected = selectedMeasure(model, input.measureId);
    const common = envelope(model, selected.id);
    const trace = traceMeasure(model, selected.id);
    const upstream = trace.measures.filter((m) => !m.hidden);
    const downstream = visible.filter((m) => m.id !== selected.id && trace.consumers.has(m.id));
    const columns = trace.dimensions.filter((d) => !d.hidden);
    if (selected.unresolved || trace.cycle) {
      common.evidence.status = 'PARTIAL';
      common.coverage.state = 'PARTIAL';
      common.evidence.limitations.push('Unresolved or cyclic dependencies limit the evidence.');
    }
    if (tool === 'mg_trace_business_lineage') {
      const tables = new Set([...upstream, selected, ...columns].map((f) => f.tableName));
      // Aliases exist only inside this response. Never expose asset identifiers,
      // which can contain host, warehouse, tenant or connector details.
      const assets = model.assets.filter((a) => trace.sources.has(a.id));
      const bounded = assets.slice(0, 120);
      const refs = new Map(bounded.map((a, i) => [a.id, 'step-' + (i + 1)]));
      const steps = bounded.map((a) => ({
        ref: refs.get(a.id)!,
        kind: a.kind,
        upstream: [...new Set(a.upstream.flatMap((id) => (refs.has(id) ? [refs.get(id)!] : [])))],
        feedsTables: model.tables
          .filter(
            (t) => tables.has(t.name) && trace.tables.has(t.name) && t.sourceIds.includes(a.id),
          )
          .map((t) => t.name),
      }));
      if (steps.length < trace.sources.size) {
        common.evidence.status = 'PARTIAL';
        common.coverage.state = 'PARTIAL';
        common.evidence.limitations.push(
          'Some source steps are unavailable or outside the response limit.',
        );
      }
      const has = (table: string, column: string) =>
        model.dimensions.some((d) => !d.hidden && d.tableName === table && d.columnName === column);
      output = {
        ...common,
        measure: measureLabel(selected),
        upstream: { measures: upstream.map(measureLabel), columns: columns.map(columnLabel) },
        downstream: { measures: downstream.map(measureLabel) },
        relationships: model.relationships
          .filter(
            (r) =>
              (tables.has(r.fromTable) || tables.has(r.toTable)) &&
              has(r.fromTable, r.fromColumn) &&
              has(r.toTable, r.toColumn),
          )
          .map((r) => ({
            name: r.name,
            from: { table: r.fromTable, column: r.fromColumn },
            to: { table: r.toTable, column: r.toColumn },
            active: r.active,
          })),
        sources: {
          observedCount: assets.length,
          steps,
          truncated: assets.length > steps.length,
          labels: 'REDACTED',
          bookOfRecord: 'UNASSIGNED',
        },
      };
    } else if (tool === 'mg_assess_change_impact') {
      const reports = model.reports
        .filter((r) => r.coverage === 'COMPLETE' || r.coverage === 'PARTIAL')
        .flatMap((r) => {
          const visuals = r.visuals.flatMap((v) => {
            const fields = v.fields.flatMap((f) => {
              const field =
                f.kind === 'MEASURE'
                  ? visible.find((m) => m.id === f.fieldId)
                  : model.dimensions.find((d) => !d.hidden && d.id === f.fieldId);
              return field
                ? [
                    {
                      ...('columnName' in field ? columnLabel(field) : measureLabel(field)),
                      kind: f.kind,
                      role: f.role,
                    },
                  ]
                : [];
            });
            const used = fields.filter((f) => f.kind === 'MEASURE' && trace.consumers.has(f.id));
            if (!used.length) return [];
            return [
              {
                id: v.id,
                name: v.name,
                type: v.type,
                page: { id: v.pageId, name: v.pageName },
                fields,
                direct: used.some((f) => f.id === selected.id),
                via: downstream.filter((m) => used.some((f) => f.id === m.id)).map(measureLabel),
              },
            ];
          });
          return visuals.length ? [{ id: r.id, name: r.name, coverage: r.coverage, visuals }] : [];
        });
      output = {
        ...common,
        measure: measureLabel(selected),
        reports,
        dependents: downstream.map(measureLabel),
        change: 'NOT_EXECUTED',
      };
    } else if (tool === 'mg_compare_definitions' || tool === 'mg_explain_variance') {
      const peer = context.comparison;
      if (!peer) throw new Error(metadataError);
      verifyModel(peer);
      if (peer.scopeId !== model.scopeId || peer.modelId === model.modelId)
        throw new Error(metadataError);
      const peerMeasure = selectedMeasure(peer, input.comparisonMeasureId);
      const peerTrace = traceMeasure(peer, peerMeasure.id);
      const left = unique(upstream.map((m) => m.name));
      const right = unique(peerTrace.measures.filter((m) => !m.hidden).map((m) => m.name));
      const { match, changedInputs } = compareDefinitions(selected, trace, peerMeasure, peerTrace);
      const unresolved = match === 'UNRESOLVED';
      if (coverage(peer).state === 'PARTIAL' || unresolved) {
        common.coverage.state = 'PARTIAL';
        common.evidence.status = 'PARTIAL';
        common.evidence.limitations.push('The comparison includes incomplete dependency evidence.');
      }
      common.evidence.limitations.push(
        'Dependency names alone do not establish numerical equivalence. Query results were not evaluated.',
      );
      output = {
        ...common,
        measure: measureLabel(selected),
        peer: {
          evidence: envelope(peer, peerMeasure.id).evidence,
          model: modelLabel(peer),
          measure: measureLabel(peerMeasure),
          coverage: coverage(peer),
        },
        definitionMatch: match,
        changedInputs,
        sharedInputs: left.filter((n) => right.includes(n)),
        primaryOnlyInputs: left.filter((n) => !right.includes(n)),
        comparisonOnlyInputs: right.filter((n) => !left.includes(n)),
        primaryColumns: columns.map(columnLabel),
        comparisonColumns: peerTrace.dimensions.filter((d) => !d.hidden).map(columnLabel),
        numericalVariance: 'NOT_EVALUATED',
        ...(tool === 'mg_explain_variance'
          ? {
              explanation: unresolved
                ? 'INSUFFICIENT_EVIDENCE'
                : match === 'DIFFERENT'
                  ? 'DEFINITION_DIFFERENCE'
                  : 'NO_DEFINITION_DIFFERENCE',
            }
          : {}),
      };
    } else if (tool === 'mg_detect_definition_drift') {
      const baseline = context.baseline;
      if (baseline) {
        verifyModel(baseline);
        if (
          baseline.modelId !== model.modelId ||
          baseline.scopeId !== model.scopeId ||
          baseline.workspaceId !== model.workspaceId ||
          baseline.sourceId !== model.sourceId ||
          baseline.synthetic !== model.synthetic ||
          Date.parse(baseline.observedAt) >= Date.parse(model.observedAt)
        )
          throw new Error(metadataError);
      }
      const before = baseline?.measures.find((m) => m.id === selected.id && !m.hidden);
      if (!baseline || !before)
        output = {
          ...common,
          evidence: {
            ...common.evidence,
            status: 'UNAVAILABLE',
            limitations: [
              ...common.evidence.limitations,
              'An authorized earlier snapshot of this implementation is required.',
            ],
          },
          measure: measureLabel(selected),
          status: 'BASELINE_REQUIRED',
          baseline: null,
          addedInputs: [],
          removedInputs: [],
          changedInputs: [],
        };
      else {
        const earlier = traceMeasure(baseline, before.id);
        const old = unique(
          earlier.measures
            .filter((m) => !m.hidden)
            .filter((m) => visible.some((now) => now.id === m.id && now.name === m.name))
            .map((m) => m.name),
        );
        const now = unique(upstream.map((m) => m.name));
        const { match, changedInputs } = compareDefinitions(selected, trace, before, earlier);
        const unresolved = match === 'UNRESOLVED';
        if (unresolved || coverage(baseline).state === 'PARTIAL') {
          common.evidence.status = 'PARTIAL';
          common.coverage.state = 'PARTIAL';
          common.evidence.limitations.push(
            'Drift evidence includes incomplete dependency coverage.',
          );
        }
        output = {
          ...common,
          measure: measureLabel(selected),
          status: unresolved ? 'UNRESOLVED' : match === 'IDENTICAL' ? 'UNCHANGED' : 'CHANGED',
          changedInputs,
          baseline: { snapshotId: baseline.checksum, observedAt: baseline.observedAt },
          addedInputs: now.filter((n) => !old.includes(n)),
          removedInputs: old.filter((n) => !now.includes(n)),
        };
      }
    } else if (tool === 'mg_get_governance_evidence') {
      const governance = context.governance ?? {
        measureId: selected.id,
        observedAt: model.observedAt,
        status: 'UNKNOWN',
        contractIds: [],
        bindingIds: [],
        approvalIds: [],
        validation: 'UNKNOWN',
      };
      const parsed = mcpGovernanceSchema.parse(governance);
      if (parsed.measureId !== selected.id || parsed.observedAt !== model.observedAt)
        throw new Error(metadataError);
      if (
        parsed.status === 'APPROVED' &&
        (!parsed.approvalIds.length ||
          !parsed.contractIds.length ||
          !parsed.bindingIds.length ||
          parsed.validation !== 'PASSED')
      )
        throw new Error(metadataError);
      output = {
        ...common,
        ...(parsed.status === 'UNKNOWN'
          ? {
              evidence: {
                ...common.evidence,
                status: 'UNAVAILABLE',
                limitations: [
                  ...common.evidence.limitations,
                  'No current approved governance evidence was supplied.',
                ],
              },
            }
          : {}),
        measure: measureLabel(selected),
        governance: parsed,
      };
    } else {
      const impact = readMetadata(
        model,
        'mg_assess_change_impact',
        { measureId: selected.id },
        context,
      ) as z.infer<typeof mcpResponseSchemas.mg_assess_change_impact>;
      const nodes: { id: string; kind: 'MEASURE' | 'VISUAL'; name: string }[] = [
        selected,
        ...upstream,
        ...downstream,
      ]
        .filter((m, i, all) => all.findIndex((n) => n.id === m.id) === i)
        .map((m) => ({ id: 'measure:' + m.id, kind: 'MEASURE' as const, name: m.name }));
      const edges: { from: string; to: string; kind: 'DEPENDS_ON' | 'USED_BY' }[] = [];
      for (const m of [selected, ...upstream, ...downstream])
        for (const dependency of m.dependencies) {
          if (nodes.some((n) => n.id === 'measure:' + dependency))
            edges.push({
              from: 'measure:' + m.id,
              to: 'measure:' + dependency,
              kind: 'DEPENDS_ON',
            });
        }
      for (const report of impact.reports)
        for (const visual of report.visuals) {
          const id = 'visual:' + report.id + ':' + visual.page.id + ':' + visual.id;
          nodes.push({ id, kind: 'VISUAL', name: visual.name });
          for (const field of visual.fields.filter(
            (f) => f.kind === 'MEASURE' && trace.consumers.has(f.id),
          ))
            edges.push({ from: 'measure:' + field.id, to: id, kind: 'USED_BY' });
        }
      const bounded = nodes.slice(0, 120),
        ids = new Set(bounded.map((n) => n.id));
      const boundedEdges = edges.filter((e) => ids.has(e.from) && ids.has(e.to)).slice(0, 480);
      const truncated = bounded.length < nodes.length || boundedEdges.length < edges.length;
      if (truncated) {
        common.evidence.status = 'PARTIAL';
        common.evidence.limitations.push(
          'The evidence graph was truncated to its node or edge limit.',
        );
      }
      output = {
        ...common,
        measure: measureLabel(selected),
        nodes: bounded,
        edges: boundedEdges,
        truncated,
      };
    }
  }
  const result = mcpResponseSchemas[tool as ToolName].safeParse(output);
  if (!result.success) throw new Error(metadataError);
  return result.data;
}
