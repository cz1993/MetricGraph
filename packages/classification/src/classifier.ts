import type {
  ClassificationClass,
  ClassificationEvidence,
  ClassificationResult,
  ObservedMeasure,
  UsageObservation,
} from '@metricgraph/contracts';

export interface ClassificationInput {
  measure: ObservedMeasure;
  usage: UsageObservation[];
  inboundDependencyCount: number;
  outboundDependencyCount: number;
  dependencyDepth: number;
  containingModelEndorsement: string | null;
  reportDefinitionCoverage: number;
  targetRelationships: number;
}

interface Candidate {
  classification: ClassificationClass;
  score: number;
  evidence: ClassificationEvidence[];
}

const projectionPattern =
  /\b(DATESYTD|DATESMTD|DATESQTD|SAMEPERIODLASTYEAR|DATEADD|PARALLELPERIOD)\b/i;
const projectionNamePattern = /\b(MTD|QTD|YTD|PY|PRIOR\s*YEAR|ROLLING|VARIANCE|VAR|YOY)\b/i;
const textHelperPattern = /\b(COLOR|TITLE|SUBTITLE|LABEL|ICON|FORMAT|URL|TOOLTIP)\b/i;
const textExpressionPattern = /#[0-9A-F]{6}|FORMAT\s*\(|SELECTEDVALUE\s*\(|"[^"\n]+"\s*&/i;
const targetPattern = /\b(TARGET|PLAN|BUDGET|BENCHMARK|THRESHOLD|GOAL)\b/i;

function evidence(
  code: string,
  label: string,
  detail: string,
  weight: number,
  sourceLinks: string[] = [],
): ClassificationEvidence {
  return { code, label, detail, weight, sourceLinks };
}

function candidate(classification: ClassificationClass): Candidate {
  return { classification, score: 0, evidence: [] };
}

function add(target: Candidate, item: ClassificationEvidence): void {
  target.score += item.weight;
  target.evidence.push(item);
}

export function classifyMeasure(input: ClassificationInput): ClassificationResult {
  const options = new Map<ClassificationClass, Candidate>([
    ['CANONICAL_KPI_CANDIDATE', candidate('CANONICAL_KPI_CANDIDATE')],
    ['PRESENTED_METRIC_CANDIDATE', candidate('PRESENTED_METRIC_CANDIDATE')],
    ['KPI_PROJECTION', candidate('KPI_PROJECTION')],
    ['COMPARATIVE_OR_TARGET_MEASURE', candidate('COMPARATIVE_OR_TARGET_MEASURE')],
    ['HELPER_OR_COMPONENT_MEASURE', candidate('HELPER_OR_COMPONENT_MEASURE')],
    ['FORMAT_OR_TEXT_HELPER', candidate('FORMAT_OR_TEXT_HELPER')],
    ['UNRESOLVED_MEASURE', candidate('UNRESOLVED_MEASURE')],
  ]);
  const get = (classification: ClassificationClass): Candidate => {
    const value = options.get(classification);
    if (!value) throw new Error(`Unknown classification ${classification}.`);
    return value;
  };

  const primaryUsage = input.usage.filter(
    ({ usageClass, direct }) => usageClass === 'PRIMARY_QUANTITATIVE' && direct,
  );
  const secondaryUsage = input.usage.filter(({ usageClass }) =>
    ['SECONDARY_QUANTITATIVE', 'COMPARATIVE'].includes(usageClass),
  );
  const supportUsage = input.usage.filter(({ usageClass }) =>
    [
      'TOOLTIP',
      'CONDITIONAL_PRESENTATION',
      'TEXT_NAVIGATION',
      'FILTER_SELECTION',
      'HIDDEN_SUPPORT',
    ].includes(usageClass),
  );

  if (primaryUsage.length > 0) {
    const item = evidence(
      'PRIMARY_VISUAL_USAGE',
      'Direct quantitative presentation',
      `Observed in ${primaryUsage.length} primary quantitative visual role${primaryUsage.length === 1 ? '' : 's'}.`,
      Math.min(30, 18 + primaryUsage.length * 3),
      primaryUsage.map(
        ({ reportId, visualId }) => `report:${reportId}/visual:${visualId ?? 'unknown'}`,
      ),
    );
    add(get('PRESENTED_METRIC_CANDIDATE'), item);
    add(get('CANONICAL_KPI_CANDIDATE'), { ...item, weight: item.weight * 0.72 });
  }

  if (secondaryUsage.length > 0) {
    const presentedEvidence = evidence(
      'DIRECT_SECONDARY_VISUAL_USAGE',
      'Direct supporting presentation',
      `Observed directly in ${secondaryUsage.length} secondary or comparative visual role${secondaryUsage.length === 1 ? '' : 's'}.`,
      28,
    );
    add(get('PRESENTED_METRIC_CANDIDATE'), presentedEvidence);
    add(
      get('COMPARATIVE_OR_TARGET_MEASURE'),
      evidence(
        'SECONDARY_VISUAL_USAGE',
        'Comparative or supporting presentation',
        `Observed in ${secondaryUsage.length} secondary or comparative role${secondaryUsage.length === 1 ? '' : 's'}.`,
        18,
      ),
    );
  }

  if (supportUsage.length > 0) {
    add(
      get('FORMAT_OR_TEXT_HELPER'),
      evidence(
        'SUPPORT_ONLY_USAGE',
        'Presentation support role',
        'Observed only as tooltip, formatting, navigation, filter, or hidden support.',
        35,
      ),
    );
  }

  const combinedName = `${input.measure.name} ${input.measure.displayFolder ?? ''}`;
  if (
    projectionPattern.test(input.measure.expression) ||
    projectionNamePattern.test(combinedName)
  ) {
    add(
      get('KPI_PROJECTION'),
      evidence(
        'TIME_PROJECTION_PATTERN',
        'Time/comparison projection pattern',
        'The name or expression contains a governed time-intelligence or comparison pattern.',
        46,
      ),
    );
  }

  if (targetPattern.test(combinedName)) {
    add(
      get('COMPARATIVE_OR_TARGET_MEASURE'),
      evidence(
        'TARGET_PATTERN',
        'Target or benchmark pattern',
        'The measure name indicates a target, plan, budget, benchmark, threshold, or goal.',
        42,
      ),
    );
  }

  if (
    textHelperPattern.test(combinedName) ||
    textExpressionPattern.test(input.measure.expression)
  ) {
    add(
      get('FORMAT_OR_TEXT_HELPER'),
      evidence(
        'PRESENTATION_PATTERN',
        'Formatting or text helper pattern',
        'The name or expression produces presentation metadata rather than a business result.',
        48,
      ),
    );
  }

  if (input.measure.hidden || input.inboundDependencyCount > 1) {
    add(
      get('HELPER_OR_COMPONENT_MEASURE'),
      evidence(
        'DEPENDENCY_COMPONENT',
        'Dependency component evidence',
        `The measure is ${input.measure.hidden ? 'hidden' : 'visible'} and supports ${input.inboundDependencyCount} downstream measure${input.inboundDependencyCount === 1 ? '' : 's'}.`,
        input.measure.hidden ? 26 : 18,
      ),
    );
  }

  if (input.measure.description?.trim()) {
    add(
      get('CANONICAL_KPI_CANDIDATE'),
      evidence(
        'BUSINESS_DESCRIPTION',
        'Business description present',
        'The semantic model includes a non-empty business description.',
        14,
      ),
    );
  }

  if (input.containingModelEndorsement === 'Certified') {
    add(
      get('CANONICAL_KPI_CANDIDATE'),
      evidence(
        'MODEL_ENDORSEMENT',
        'Certified model signal',
        'The containing semantic model is certified; this is technical trust, not KPI approval.',
        8,
      ),
    );
  }

  if (input.targetRelationships > 0) {
    add(
      get('CANONICAL_KPI_CANDIDATE'),
      evidence(
        'DECISION_RELATIONSHIP',
        'Target or threshold relationship',
        'The measure participates in a target or threshold relationship.',
        16,
      ),
    );
  }

  if (input.usage.length === 0) {
    add(
      get('UNRESOLVED_MEASURE'),
      evidence(
        'NO_OBSERVED_USAGE',
        'No presentation observed in available coverage',
        'No usage was observed within the reports MetricGraph could inspect; this is not evidence that the measure is not a KPI.',
        22,
      ),
    );
  }

  if (input.reportDefinitionCoverage < 0.9) {
    add(
      get('UNRESOLVED_MEASURE'),
      evidence(
        'INCOMPLETE_COVERAGE',
        'Incomplete report-definition coverage',
        `Visual-usage coverage is ${Math.round(input.reportDefinitionCoverage * 100)}%; classification confidence is reduced.`,
        20,
      ),
    );
  }

  const ranked = [...options.values()].toSorted((left, right) => right.score - left.score);
  const winner = ranked[0];
  if (!winner) throw new Error('Classifier produced no candidates.');
  const maxScore = Math.max(1, winner.score);
  const runnerUp = ranked[1]?.score ?? 0;
  const coveragePenalty = Math.max(0, 1 - input.reportDefinitionCoverage) * 0.25;
  const confidence = Math.max(
    0.35,
    Math.min(0.99, 0.55 + (maxScore - runnerUp) / 100 - coveragePenalty),
  );
  const secondaryTags = ranked
    .filter(({ score }, index) => index > 0 && score >= maxScore * 0.55)
    .map(({ classification }) => classification);
  const leadingEvidence = winner.evidence
    .toSorted((left, right) => right.weight - left.weight)
    .slice(0, 3)
    .map(({ label }) => label.toLowerCase());
  const explanation = `${input.measure.name} is classified as ${winner.classification.replaceAll('_', ' ').toLowerCase()} because of ${leadingEvidence.join(', ') || 'limited and contradictory evidence'}; human review is required.`;

  return {
    id: `classification-${input.measure.id}`,
    measureId: input.measure.id,
    classification: winner.classification,
    secondaryTags,
    confidence: Number(confidence.toFixed(2)),
    explanation,
    evidence: winner.evidence,
    engineVersion: 'deterministic-1.0.0',
    requiresHumanReview: true,
    createdAt: input.measure.updatedAt,
    updatedAt: input.measure.updatedAt,
  };
}
