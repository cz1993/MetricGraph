import { observedMeasures, usageObservations } from '@metricgraph/test-fixtures';
import { classifyMeasure, type ClassificationInput } from './classifier.js';

function input(name: string, overrides: Partial<ClassificationInput> = {}): ClassificationInput {
  const measure = observedMeasures.find((candidate) => candidate.name === name);
  if (!measure) throw new Error(`Fixture measure ${name} missing.`);
  return {
    measure,
    usage: usageObservations.filter(({ measureId }) => measureId === measure.id),
    inboundDependencyCount: 0,
    outboundDependencyCount: 0,
    dependencyDepth: 1,
    containingModelEndorsement: 'Certified',
    reportDefinitionCoverage: 1,
    targetRelationships: 0,
    ...overrides,
  };
}

describe('deterministic classifier', () => {
  it('finds presented canonical candidates without approving them', () => {
    const result = classifyMeasure(input('Net Revenue'));
    expect(result.classification).toBe('CANONICAL_KPI_CANDIDATE');
    expect(result.requiresHumanReview).toBe(true);
    expect(result.evidence.map(({ code }) => code)).toEqual(
      expect.arrayContaining(['PRIMARY_VISUAL_USAGE', 'BUSINESS_DESCRIPTION']),
    );
  });

  it('classifies time intelligence as a projection even when presented', () => {
    const result = classifyMeasure(input('Net Revenue YTD'));
    expect(result.classification).toBe('KPI_PROJECTION');
    expect(result.secondaryTags).toContain('PRESENTED_METRIC_CANDIDATE');
  });

  it('classifies color and title calculations as helpers', () => {
    expect(classifyMeasure(input('Revenue Status Color')).classification).toBe(
      'FORMAT_OR_TEXT_HELPER',
    );
    expect(classifyMeasure(input('Revenue Dynamic Title')).classification).toBe(
      'FORMAT_OR_TEXT_HELPER',
    );
  });

  it('classifies plans as comparative or target measures', () => {
    expect(classifyMeasure(input('Revenue Plan')).classification).toBe(
      'COMPARATIVE_OR_TARGET_MEASURE',
    );
  });

  it('keeps nonvisual measures unresolved under incomplete coverage', () => {
    const result = classifyMeasure(
      input('_Last Refresh Age', {
        usage: [],
        reportDefinitionCoverage: 0.5,
        containingModelEndorsement: null,
      }),
    );
    expect(result.classification).toBe('UNRESOLVED_MEASURE');
    expect(result.explanation).toContain('human review');
    expect(result.confidence).toBeGreaterThanOrEqual(0.35);
  });

  it('uses dependency and hidden-state evidence for components', () => {
    const result = classifyMeasure(
      input('Returns', { usage: [], inboundDependencyCount: 4, reportDefinitionCoverage: 1 }),
    );
    expect(result.classification).toBe('HELPER_OR_COMPONENT_MEASURE');
  });
});
