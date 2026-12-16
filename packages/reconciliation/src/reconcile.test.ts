import type { DependencyObservation, ObservedMeasure } from '@metricgraph/contracts';
import { observedMeasures, syntheticProvenance } from '@metricgraph/test-fixtures';
import {
  isTrivialExpression,
  normalizeFormula,
  normalizeName,
  reconcileMeasures,
  structuralFingerprint,
} from './reconcile.js';

const measure = (id: string, name: string, expression: string): ObservedMeasure => ({
  id,
  name,
  expression,
  normalizedExpression: expression,
  expressionHash: expression,
  semanticModelId: 'model',
  sourceId: id,
  tableName: 'Table',
  description: null,
  formatString: null,
  displayFolder: null,
  hidden: false,
  provenance: syntheticProvenance(id),
  createdAt: '2026-08-04T00:00:00.000Z',
  updatedAt: '2026-08-04T00:00:00.000Z',
});

describe('reconciliation', () => {
  it('identifies trivial placeholder expressions', () => {
    expect(isTrivialExpression('0')).toBe(true);
    expect(isTrivialExpression(' ( 1 + 2 ) / 3 ')).toBe(true);
    expect(isTrivialExpression('BLANK()')).toBe(true);
    expect(isTrivialExpression('"Coming soon"')).toBe(true);
    expect(isTrivialExpression('SUM(Sales[Amount])')).toBe(false);
  });

  it('does not create pairwise duplicate cases for placeholders', () => {
    expect(
      reconcileMeasures([
        measure('placeholder-a', 'Placeholder A', '0'),
        measure('placeholder-b', 'Placeholder B', '0'),
        measure('placeholder-c', 'Placeholder C', 'BLANK()'),
      ]),
    ).toEqual([]);
  });

  it('represents a large duplicate cluster without quadratic pair expansion', () => {
    const duplicates = Array.from({ length: 1_000 }, (_, index) =>
      measure(`duplicate-${index}`, `Metric ${index}`, 'SUM(Fact[Amount])'),
    );
    expect(reconcileMeasures(duplicates)).toHaveLength(999);
  });

  it('normalizes names and formulas', () => {
    expect(normalizeName(' Net-Revenue YTD % ')).toBe('net revenue');
    expect(normalizeFormula('SUM ( Finance[Amount] ) -- comment')).toBe('SUM([AMOUNT])');
  });

  it('fingerprints BOM and multiline DAX without treating comment markers in strings as comments', () => {
    const expression = "\ufeffCALCULATE ( SUM ( 'Finance Facts'[Amount] ), /* filter */\n";
    const withString = `${expression} [Label] = "https://example.test/--not-a-comment" )`;
    expect(structuralFingerprint(withString)).toBe(
      'CALCULATE(SUM([AMOUNT]),[LABEL]="https://example.test/--not-a-comment")',
    );
    expect(structuralFingerprint('"first line\nsecond ""quoted"" line"')).toBe(
      '"first line\nsecond ""quoted"" line"',
    );
  });

  it('does not turn projection-only scaffold names into a global candidate cluster', () => {
    const scaffolds = Array.from({ length: 100 }, (_, index) =>
      measure(`scaffold-${index}`, index % 2 ? 'YTD' : 'Variance', `SUM(Fact[Value${index}])`),
    );
    expect(reconcileMeasures(scaffolds)).toEqual([]);
  });

  it('detects exact, normalized, and conflicting pairs', () => {
    const cases = reconcileMeasures([
      measure('a', 'Revenue', 'SUM(Fact[Amount])'),
      measure('b', 'Sales', 'SUM(Fact[Amount])'),
      measure('c', 'Income', ' SUM ( Other[Amount] ) '),
      measure('d', 'Revenue', 'SUM(Fact[NetAmount])'),
    ]);
    expect(cases.map(({ type }) => type)).toEqual(
      expect.arrayContaining([
        'EXACT_FORMULA_DUPLICATE',
        'NORMALIZED_FORMULA_DIFFERENT_NAME',
        'SAME_NAME_DIFFERENT_FORMULA',
      ]),
    );
  });

  it('prioritizes cross-model conflicts over conflicts contained within one model', () => {
    const withinLeft = measure('within-left', 'Revenue', 'SUM(Fact[Gross])');
    const withinRight = measure('within-right', 'Revenue', 'SUM(Fact[Net])');
    const crossLeft = measure('cross-left', 'Margin', 'SUM(Fact[Gross])');
    const crossRight = {
      ...measure('cross-right', 'Margin', 'SUM(Fact[Net])'),
      semanticModelId: 'other-model',
    };
    const cases = reconcileMeasures([withinLeft, withinRight, crossLeft, crossRight]);
    const within = cases.find(
      ({ leftMeasureId, rightMeasureId, type }) =>
        leftMeasureId === withinLeft.id &&
        rightMeasureId === withinRight.id &&
        type === 'SAME_NAME_DIFFERENT_FORMULA',
    );
    const cross = cases.find(
      ({ leftMeasureId, rightMeasureId, type }) =>
        leftMeasureId === crossLeft.id &&
        rightMeasureId === crossRight.id &&
        type === 'SAME_NAME_DIFFERENT_FORMULA',
    );
    expect(cross?.score).toBe(0.98);
    expect(within?.score).toBe(0.9);
    expect(cross?.reasons.join(' ')).toContain('crosses a semantic-model boundary');
  });

  it('detects projections in the fixture estate', () => {
    const selected = observedMeasures.filter(({ name }) =>
      ['Net Revenue', 'Net Revenue YTD'].includes(name),
    );
    const cases = reconcileMeasures(selected);
    expect(cases[0]?.type).toBe('POTENTIAL_PROJECTION');
  });

  it('detects likely helper dependencies', () => {
    const left = measure('component', 'Gross', 'SUM(Fact[Gross])');
    const right = measure('result', 'Margin', '[Gross] - [Cost]');
    const dependency: DependencyObservation = {
      id: 'dependency',
      sourceMeasureId: right.id,
      targetType: 'MEASURE',
      targetId: left.id,
      relationship: 'DEPENDS_ON',
      provenance: syntheticProvenance('dependency'),
      createdAt: left.createdAt,
      updatedAt: left.updatedAt,
    };
    expect(reconcileMeasures([left, right], [dependency])[0]?.type).toBe('LIKELY_HELPER_COMPONENT');
  });
});
