import type {
  DependencyObservation,
  ObservedMeasure,
  ReconciliationCase,
  ReconciliationType,
} from '@metricgraph/contracts';

export function normalizeName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\b(mtd|qtd|ytd|py|prior year|rolling|variance|var|percent|pct)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Produces a deterministic, syntax-level DAX fingerprint.
 *
 * This scanner deliberately stops short of claiming semantic equivalence. It removes comments and
 * insignificant whitespace, normalizes identifier casing and table qualifiers, and preserves string
 * literals byte-for-byte. An AST-backed implementation can replace it without changing callers.
 */
export function structuralFingerprint(expression: string): string {
  const strings: string[] = [];
  let code = '';
  let index = expression.charCodeAt(0) === 0xfeff ? 1 : 0;

  while (index < expression.length) {
    const character = expression[index];
    const next = expression[index + 1];
    if (character === '"') {
      const start = index;
      index += 1;
      while (index < expression.length) {
        if (expression[index] !== '"') {
          index += 1;
          continue;
        }
        if (expression[index + 1] === '"') {
          index += 2;
          continue;
        }
        index += 1;
        break;
      }
      const placeholder = `\u00a7${strings.length}\u00a7`;
      strings.push(expression.slice(start, index));
      code += placeholder;
      continue;
    }
    if (character === '-' && next === '-') {
      index += 2;
      while (index < expression.length && !['\n', '\r'].includes(expression[index]!)) index += 1;
      continue;
    }
    if (character === '/' && next === '*') {
      index += 2;
      while (index < expression.length) {
        if (expression[index] === '*' && expression[index + 1] === '/') {
          index += 2;
          break;
        }
        index += 1;
      }
      continue;
    }
    code += character;
    index += 1;
  }

  const normalized = code
    .replace(/\s+/g, '')
    .replace(/(?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_]*)\[([^\]]+)\]/g, '[$1]')
    .toUpperCase();
  return normalized.replace(
    /\u00a7(\d+)\u00a7/g,
    (_, stringIndex: string) => strings[Number(stringIndex)] ?? '',
  );
}

export function normalizeFormula(expression: string): string {
  return structuralFingerprint(expression);
}

export function isTrivialExpression(expression: string): boolean {
  const normalized = normalizeFormula(expression);
  if (!normalized) return true;
  if (/^(?:BLANK\(\)|TRUE\(\)|FALSE\(\)|NULL)$/i.test(normalized)) return true;
  if (/^"(?:[^"\\]|\\.)*"$/.test(expression.trim())) return true;
  return /^[\d.+\-*/%(),\s]+$/.test(expression) && /\d/.test(expression);
}

function tokenSet(value: string): Set<string> {
  return new Set(value.toLowerCase().match(/[a-z0-9]+/g) ?? []);
}

function jaccard(left: Set<string>, right: Set<string>): number {
  const intersection = [...left].filter((item) => right.has(item)).length;
  const union = new Set([...left, ...right]).size;
  return union === 0 ? 1 : intersection / union;
}

function levenshteinSimilarity(left: string, right: string): number {
  if (left === right) return 1;
  if (left.length === 0 || right.length === 0) return 0;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution =
        previous[rightIndex - 1]! + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1);
      current[rightIndex] = Math.min(
        current[rightIndex - 1]! + 1,
        previous[rightIndex]! + 1,
        substitution,
      );
    }
    previous = current;
  }
  return 1 - previous[right.length]! / Math.max(left.length, right.length);
}

function dependencyTargets(measureId: string, dependencies: DependencyObservation[]): Set<string> {
  return new Set(
    dependencies
      .filter(({ sourceMeasureId }) => sourceMeasureId === measureId)
      .map(({ targetId }) => targetId),
  );
}

function candidatePairs(
  measures: ObservedMeasure[],
  dependencies: DependencyObservation[],
): Array<[number, number]> {
  const groups = new Map<string, number[]>();
  const add = (key: string, index: number) => {
    const values = groups.get(key) ?? [];
    values.push(index);
    groups.set(key, values);
  };
  measures.forEach((measure, index) => {
    if (isTrivialExpression(measure.expression)) return;
    const formula = structuralFingerprint(measure.expression);
    const name = normalizeName(measure.name);
    // These are intentionally two independent inverted indexes. A formula match finds aliases;
    // a name match finds conflicts. Empty scaffold names must never become a global candidate bucket.
    if (formula) add(`formula:${formula}`, index);
    if (name) add(`name:${name}`, index);
    const firstNameToken = name.split(' ')[0];
    if (firstNameToken && firstNameToken.length >= 4) add(`name-prefix:${firstNameToken}`, index);
  });

  const pairKeys = new Set<string>();
  // A representative-to-member star preserves cluster membership without emitting n² pairs for
  // common formulas/names. Review UX groups these pairs by triage type.
  groups.forEach((indexes) => {
    const unique = [...new Set(indexes)].toSorted((left, right) => left - right);
    const representative = unique[0];
    if (representative === undefined) return;
    unique.slice(1).forEach((index) => pairKeys.add(`${representative}:${index}`));
  });

  const indexesById = new Map(measures.map(({ id }, index) => [id, index]));
  dependencies.forEach(({ sourceMeasureId, targetId }) => {
    const left = indexesById.get(sourceMeasureId);
    const right = indexesById.get(targetId);
    if (left === undefined || right === undefined || left === right) return;
    pairKeys.add(left < right ? `${left}:${right}` : `${right}:${left}`);
  });
  return [...pairKeys]
    .map((key) => key.split(':').map(Number) as [number, number])
    .toSorted(([leftA, rightA], [leftB, rightB]) => leftA - leftB || rightA - rightB);
}

export function reconcileMeasures(
  measures: ObservedMeasure[],
  dependencies: DependencyObservation[] = [],
): ReconciliationCase[] {
  const cases: ReconciliationCase[] = [];
  for (const [leftIndex, rightIndex] of candidatePairs(measures, dependencies)) {
    const left = measures[leftIndex];
    const right = measures[rightIndex];
    if (!left || !right) continue;
    // Scaffold constants and blanks belong in placeholder triage. Pairwise comparison would
    // produce a quadratic duplicate bucket without useful metric-identity evidence.
    if (isTrivialExpression(left.expression) || isTrivialExpression(right.expression)) continue;
    const exactFormula = left.expression.trim() === right.expression.trim();
    const normalizedFormula =
      normalizeFormula(left.expression) === normalizeFormula(right.expression);
    const exactName = left.name.trim().toLowerCase() === right.name.trim().toLowerCase();
    const normalizedNameLeft = normalizeName(left.name);
    const normalizedNameRight = normalizeName(right.name);
    const nameScore = levenshteinSimilarity(normalizedNameLeft, normalizedNameRight);
    const formulaTokenScore = jaccard(tokenSet(left.expression), tokenSet(right.expression));
    const dependencyScore = jaccard(
      dependencyTargets(left.id, dependencies),
      dependencyTargets(right.id, dependencies),
    );

    let type: ReconciliationType | null = null;
    let score = 0;
    const reasons: string[] = [];
    if (exactFormula && !exactName) {
      type = 'EXACT_FORMULA_DUPLICATE';
      score = 1;
      reasons.push('Expressions match exactly while names differ.');
    } else if (normalizedFormula && !exactName) {
      type = 'NORMALIZED_FORMULA_DIFFERENT_NAME';
      score = 0.96;
      reasons.push('Normalized expressions match while names differ.');
    } else if (exactName && !normalizedFormula) {
      type = 'SAME_NAME_DIFFERENT_FORMULA';
      const crossesModelBoundary = left.semanticModelId !== right.semanticModelId;
      score = crossesModelBoundary ? 0.98 : 0.9;
      reasons.push('Names match but normalized expressions differ.');
      reasons.push(
        crossesModelBoundary
          ? 'The conflict crosses a semantic-model boundary and receives higher stewardship priority.'
          : 'The conflict is contained within one semantic model.',
      );
    } else if (
      normalizeName(left.name) === normalizeName(right.name) &&
      /\b(MTD|QTD|YTD|PY|YOY|VARIANCE|ROLLING)\b/i.test(`${left.name} ${right.name}`)
    ) {
      type = 'POTENTIAL_PROJECTION';
      score = Math.max(0.78, nameScore);
      reasons.push('Names share a base metric after removing projection terms.');
    } else {
      const combined = nameScore * 0.45 + formulaTokenScore * 0.4 + dependencyScore * 0.15;
      if (combined >= 0.68) {
        type = 'NEAR_DUPLICATE';
        score = combined;
        reasons.push(
          `Name similarity ${nameScore.toFixed(2)}, expression similarity ${formulaTokenScore.toFixed(2)}, dependency similarity ${dependencyScore.toFixed(2)}.`,
        );
      } else if (dependencyTargets(right.id, dependencies).has(left.id)) {
        type = 'LIKELY_HELPER_COMPONENT';
        score = 0.88;
        reasons.push(`${right.name} directly depends on ${left.name}.`);
      } else if (dependencyTargets(left.id, dependencies).has(right.id)) {
        type = 'LIKELY_HELPER_COMPONENT';
        score = 0.88;
        reasons.push(`${left.name} directly depends on ${right.name}.`);
      }
    }

    if (type) {
      cases.push({
        id: `reconciliation-${left.id}-${right.id}`,
        type,
        leftMeasureId: left.id,
        rightMeasureId: right.id,
        score: Number(score.toFixed(2)),
        reasons,
        decision: 'PENDING',
        decidedBy: null,
        decidedAt: null,
        createdAt: left.updatedAt,
        updatedAt: left.updatedAt,
      });
    }
  }
  return cases.toSorted((left, right) => right.score - left.score);
}
