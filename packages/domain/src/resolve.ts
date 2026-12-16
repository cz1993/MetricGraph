import type {
  KpiContextInput,
  KpiDecision,
  KpiRegistry,
  ObservedDimension,
  ObservedMeasure,
  SemanticModel,
  UsageObservation,
  Report,
  RegionPath,
} from '@metricgraph/contracts';
import { containsDate, GovernanceConflictError, resolveKpiForContext } from './temporal.js';

export interface ModelEvidence {
  model: SemanticModel;
  measures: ObservedMeasure[];
  dimensions: ObservedDimension[];
  reports: Report[];
  usage: UsageObservation[];
  registry: KpiRegistry;

  usageGaps?: string[];
}
export interface KpiQuestion extends KpiContextInput {
  description: string;
  semanticModelId: string;
  conceptId?: string;
  sourceMeasureId?: string;
  driftedIds?: string[];
}
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
export function unavailableDecision(
  reason = 'NO_ACCESS',
  message = 'No authorized evidence is available.',
): KpiDecision {
  return {
    state: 'WITHHOLD',
    reason,
    message,
    sourceRefs: [],
    gaps: [message],
    coverage: 'UNAVAILABLE',
    usage: [],
  };
}

export function resolveGovernedKpi(q: KpiQuestion, data: ModelEvidence): KpiDecision {
  const { model, registry: r } = data;
  if (model.id !== q.semanticModelId) return unavailableDecision();
  const text = ' ' + normalize(q.description) + ' ';
  const matches = r.kpiConcepts.filter(
    (c) =>
      c.lifecycle === 'APPROVED' &&
      (q.conceptId
        ? c.id === q.conceptId
        : [c.name, ...c.aliases].some(
            (alias) => normalize(alias) && text.includes(' ' + normalize(alias) + ' '),
          )),
  );
  const facts: Partial<KpiDecision> = {
    modelId: model.id,
    coverage: model.provenance.coverageState,
    observedAt: model.provenance.lastObservedAt,
    sourceRefs: [],
    usage: [],
  };
  const gaps = new Set(data.usageGaps);
  if (gaps.size && facts.coverage === 'COMPLETE') facts.coverage = 'PARTIAL';
  const stop = (reason: string, message: string, clarify = false): KpiDecision => ({
    ...unavailableDecision(reason, message),
    ...facts,
    gaps: [message, ...gaps],
    state: clarify ? 'CLARIFY' : 'WITHHOLD',
  });
  if (!matches.length) return stop('UNKNOWN_TERM', 'No approved KPI term matches this model.');
  if (matches.length !== 1) return stop('AMBIGUOUS_TERM', 'Which single KPI do you mean?', true);
  const concept = matches[0]!;
  facts.conceptId = concept.id;
  facts.sourceRefs = [concept.id];
  const versions = r.contractVersions.filter(
    (v) => v.kpiConceptId === concept.id && v.systemTo === null,
  );
  const variants = r.variants.filter((v) => v.kpiConceptId === concept.id && v.systemTo === null);
  const bindings = r.implementationBindings.filter((b) =>
    versions.some((v) => v.id === b.contractVersionId),
  );
  const visible = new Set(
    data.measures.filter((m) => m.semanticModelId === model.id).map((m) => m.id),
  );
  const observed = new Set(
    bindings.filter((b) => visible.has(b.measureId)).map((b) => b.measureId),
  );
  function observations(ids: Set<string>) {
    const permitted = new Set(
      data.reports.filter((rep) => rep.semanticModelId === model.id).map((rep) => rep.id),
    );
    const direct = data.usage.filter(
      (u) =>
        ids.has(u.measureId) &&
        u.direct &&
        permitted.has(u.reportId) &&
        u.provenance.evidenceState !== 'INFERRED',
    );
    const distinct = [...new Map(direct.map((u) => [u.reportId, u])).values()];
    if (distinct.length > 10) gaps.add('Usage is limited to ten distinct reports.');
    if (
      direct.some((u) => u.provenance.coverageState !== 'COMPLETE') ||
      data.reports.some((r) => r.provenance.coverageState !== 'COMPLETE')
    )
      gaps.add('Report observations are incomplete.');
    if (gaps.size) facts.coverage = 'PARTIAL';
    return distinct
      .slice(0, 10)
      .map((u) => ({ kind: 'DIRECT' as const, reportId: u.reportId, edgeIds: [u.id] }));
  }
  if (observed.size === 1) facts.usage = observations(observed);
  const date = q.effectiveDate;
  if (!date) return stop('DATE_REQUIRED', 'Which business effective date applies?', true);
  facts.effectiveDate = date;
  // Canonicalize with the registry vocabulary before testing predicates. Unknown
  // values cannot be used to evade an exception by silently selecting the base.
  const vocabulary = new Map<string, Set<string>>();
  const addValues = (record: Record<string, string | string[]>) => {
    for (const [key, values] of Object.entries(record)) {
      const allowed = vocabulary.get(key) ?? new Set<string>();
      for (const value of [values].flat()) allowed.add(value);
      vocabulary.set(key, allowed);
    }
  };
  for (const variant of variants)
    if (variant.lifecycle === 'APPROVED') addValues(variant.scopePredicate);
  for (const slice of r.contextSlices)
    if (slice.kpiConceptId === concept.id) addValues(slice.dimensions);
  const context: Record<string, string> = {};
  for (const [key, value] of Object.entries(q.businessContext ?? {})) {
    const values = [...(vocabulary.get(key) ?? [])].filter(
      (v) => v.trim().toLowerCase() === value.trim().toLowerCase(),
    );
    if (values.length !== 1)
      return stop('UNKNOWN_CONTEXT', 'Choose a recognized business context for this KPI.', true);
    context[key] = values[0]!;
  }
  const active = variants.filter((v) => v.lifecycle === 'APPROVED' && containsDate(v, date));
  for (const v of active) {
    const entries = Object.entries(v.scopePredicate);
    const possible = entries.every(
      ([key, value]) => context[key] === undefined || [value].flat().includes(context[key]),
    );
    const missing = entries.find(([key]) => !context[key]);
    if (possible && missing)
      return stop('CONTEXT_REQUIRED', 'Which ' + missing[0] + ' applies?', true);
  }
  const regions = [...(vocabulary.get('region') ?? [])]
    .map(normalize)
    .filter((region) => text.includes(' ' + region + ' '));
  if (regions.some((region) => region !== normalize(context.region ?? '')))
    return stop('CONTEXT_REQUIRED', 'Confirm the business region for this request.', true);
  let resolved;
  try {
    resolved = resolveKpiForContext({ versions, variants, date, context });
  } catch (error) {
    if (!(error instanceof GovernanceConflictError)) throw error;
    return stop('TEMPORAL_CONFLICT', error.message);
  }
  const { contract, variant } = resolved;
  if (!contract.approverId || !contract.immutable || (variant && !variant.approverId))
    return stop('UNREVIEWED', 'This definition requires approval.');
  facts.contractVersionId = contract.id;
  facts.variantId = variant?.id ?? null;
  facts.sourceRefs.push(contract.id, ...(variant ? [variant.id] : []));
  const mentioned = (
    ['YTD', 'QTD', 'MTD', 'PRIOR_YEAR', 'ROLLING_PERIOD', 'TARGET', 'VARIANCE'] as const
  ).filter((p) => text.includes(' ' + normalize(p) + ' '));
  if (mentioned.length > 1 || (q.period && mentioned[0] && q.period !== mentioned[0]))
    return stop('PERIOD_REQUIRED', 'Which period applies?', true);
  const period = q.period ?? mentioned[0] ?? 'CURRENT_PERIOD';
  const projections =
    period === 'CURRENT_PERIOD' && !q.period
      ? []
      : r.projections.filter((p) => p.kpiConceptId === concept.id && p.type === period);
  if (projections.length > 1) return stop('PERIOD_REQUIRED', 'Which projection applies?', true);
  if (period !== 'CURRENT_PERIOD' && !projections.length)
    return stop('UNSUPPORTED_PERIOD', 'No approved period mapping is available.');
  facts.projectionId = projections[0]?.id ?? null;
  if (facts.projectionId) facts.sourceRefs.push(facts.projectionId);
  const eligible = bindings.filter(
    (b) =>
      b.contractVersionId === contract.id &&
      b.variantId === facts.variantId &&
      b.projectionId === facts.projectionId &&
      visible.has(b.measureId) &&
      (!q.sourceMeasureId || b.measureId === q.sourceMeasureId),
  );
  if (!eligible.length)
    return stop('NO_BINDING', 'No implementation matches this definition, variant and period.');
  if (eligible.length > 1)
    return stop('MULTIPLE_BINDINGS', 'Which implementation should be reviewed?', true);
  const binding = eligible[0]!;
  facts.bindingId = binding.id;
  facts.sourceRefs.push(binding.id);
  const measure = data.measures.find((m) => m.id === binding.measureId)!;
  facts.usage = observations(new Set([measure.id]));
  if (
    binding.validationState !== 'PASSED' ||
    !['EXACT', 'EQUIVALENT'].includes(binding.conformance)
  )
    return stop('UNVALIDATED', 'Review the implementation conformance and validation before use.');
  if (measure.hidden || q.driftedIds?.includes(measure.id))
    return stop('DRIFT', 'The measure is hidden or has critical schema drift.');
  if (
    [model, measure].some(
      (m) =>
        m.provenance.coverageState !== 'COMPLETE' || m.provenance.coverageLimitations.length > 0,
    )
  ) {
    facts.coverage = 'PARTIAL';
    return stop('COVERAGE', 'Source coverage is incomplete.');
  }
  const reviews = r.bindingReviews.filter(
    (e) => e.bindingId === binding.id && containsDate(e, date),
  );
  const review = reviews[0];
  if (
    reviews.length !== 1 ||
    !review ||
    !model.metadataChecksum ||
    review.sourceChecksum !== model.metadataChecksum ||
    review.semanticModelId !== model.id ||
    review.sourceId !== model.sourceId ||
    review.expressionHash !== measure.expressionHash ||
    review.measureId !== measure.id ||
    review.contractVersionId !== contract.id ||
    review.variantId !== binding.variantId ||
    review.projectionId !== binding.projectionId ||
    review.conformance !== binding.conformance ||
    [binding, contract, ...(variant ? [variant] : []), ...projections].some(
      (record) => Date.parse(review.decidedAt) < Date.parse(record.updatedAt),
    )
  )
    return stop('STALE_REVIEW', 'Current source evidence needs a matching implementation review.');
  if (
    review.grain !== contract.grain ||
    review.timeBasis !== contract.timeBasis ||
    review.unit !== contract.unit ||
    review.format !== contract.format ||
    measure.formatString !== contract.format
  )
    return stop('SEMANTICS', 'Review the unit, display format, grain and date basis.');
  facts.sourceRefs.push(review.decisionId, review.sourceId, review.sourceChecksum);
  const customer = /\bcustomer(?: s)? region\b/.test(text);
  const shipment = /\b(shipment|shipping|delivery|ship to) (destination|region)\b/.test(text);
  const role: RegionPath['role'] | undefined =
    q.regionRole ?? (customer ? 'CUSTOMER_REGION' : shipment ? 'SHIPMENT_DESTINATION' : undefined);
  if (
    (customer && role !== 'CUSTOMER_REGION') ||
    (shipment && role !== 'SHIPMENT_DESTINATION') ||
    (!role && /\b(regions?|regional|destination)\b/.test(text))
  )
    return stop('ROLE_REQUIRED', 'Do you mean customer region or shipment destination?', true);
  if (
    /\bby (?!customer region\b|shipment destination\b|shipment region\b|region\b)/.test(text) ||
    /\b(monthly|trend|weekly|daily|campaign|annual|quarterly|breakdown|last year|prior month|year to date)\b/.test(
      text,
    )
  )
    return stop('UNSUPPORTED_BREAKDOWN', 'No reviewed path supports this breakdown or time axis.');
  if (!q.conceptId) {
    const terms = [
      concept.name,
      ...concept.aliases,
      model.name,
      concept.domain,
      ...Object.values(context),
    ]
      .map(normalize)
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
    let rest = text;
    for (const term of terms) rest = rest.replaceAll(' ' + term + ' ', ' ');
    const year = date.slice(0, 4);
    const day = new Date(date + 'T00:00:00Z')
      .toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' })
      .toLowerCase();
    rest = rest.replaceAll(' ' + day + ' ', ' ').replaceAll(' ' + year + ' ', ' ');
    const allowed = new Set(
      'a an and as build by comprehensive create dashboard detail detailed diagnostic executive for in model of on please report reviewed equivalent show the using with customer region regions regional shipment shipping destination delivery ship to mtd qtd ytd prior year rolling period target variance'.split(
        ' ',
      ),
    );
    if (
      rest
        .trim()
        .split(/ +/)
        .some((token) => token && !allowed.has(token))
    )
      return stop('UNSUPPORTED_REQUEST', 'Request one approved KPI and a supported breakdown.');
  }
  if (role) {
    const paths = r.regionPaths.filter(
      (p) => p.role === role && p.bindingId === binding.id && containsDate(p, date),
    );
    const path = paths[0];
    const dimension = data.dimensions.find(
      (d) => d.id === path?.dimensionId && d.semanticModelId === model.id,
    );
    if (
      paths.length !== 1 ||
      !path ||
      !dimension ||
      dimension.hidden ||
      dimension.provenance.coverageState !== 'COMPLETE' ||
      path.dimensionSourceId !== dimension.sourceId ||
      path.sourceId !== model.sourceId ||
      path.measureId !== measure.id ||
      path.semanticModelId !== model.id ||
      path.sourceChecksum !== model.metadataChecksum ||
      Date.parse(path.decidedAt) < Date.parse(binding.updatedAt) ||
      !path.active ||
      path.direction !== 'DIMENSION_TO_FACT' ||
      path.cardinality !== 'ONE_TO_MANY' ||
      q.driftedIds?.includes(dimension.id)
    )
      return stop(
        'UNSUPPORTED_PATH',
        'A current, active, one-to-many regional filter path needs review.',
      );
    facts.dimensionId = dimension.id;
    facts.sourceRefs.push(path.id, path.decisionId, dimension.id);
  }
  return {
    ...unavailableDecision(),
    ...facts,
    measureId: measure.id,
    state: 'RECOMMEND',
    reason: 'VALIDATED',
    message:
      measure.name +
      ' in ' +
      model.name +
      ' matches approved version ' +
      contract.version +
      (variant ? ' and ' + variant.name : '') +
      '.',
    gaps: [...gaps],
  };
}
