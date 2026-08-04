import type { KPIContractVersion, KPIVariant } from '@metricgraph/contracts';

export class GovernanceConflictError extends Error {
  constructor(
    message: string,
    public readonly conflictingIds: string[],
  ) {
    super(message);
    this.name = 'GovernanceConflictError';
  }
}

export function containsDate(
  range: { validFrom: string; validTo: string | null },
  date: string,
): boolean {
  return range.validFrom <= date && (range.validTo === null || date <= range.validTo);
}

export function rangesOverlap(
  left: { validFrom: string; validTo: string | null },
  right: { validFrom: string; validTo: string | null },
): boolean {
  const leftEnd = left.validTo ?? '9999-12-31';
  const rightEnd = right.validTo ?? '9999-12-31';
  return left.validFrom <= rightEnd && right.validFrom <= leftEnd;
}

export function assertNoBaseVersionOverlap(versions: KPIContractVersion[]): void {
  const sorted = versions.toSorted((a, b) => a.validFrom.localeCompare(b.validFrom));
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    if (previous && current && rangesOverlap(previous, current)) {
      throw new GovernanceConflictError('KPI contract versions overlap in valid time.', [
        previous.id,
        current.id,
      ]);
    }
  }
}

function predicateValueMatches(expected: string | string[], actual: string | undefined): boolean {
  if (actual === undefined) return false;
  return Array.isArray(expected) ? expected.includes(actual) : expected === actual;
}

export function matchesScope(
  predicate: Record<string, string | string[]>,
  context: Record<string, string>,
): boolean {
  return Object.entries(predicate).every(([key, expected]) =>
    predicateValueMatches(expected, context[key]),
  );
}

export interface TemporalResolution {
  contract: KPIContractVersion;
  variant: KPIVariant | null;
  explanation: string[];
}

export function resolveKpiForContext(input: {
  versions: KPIContractVersion[];
  variants: KPIVariant[];
  date: string;
  context: Record<string, string>;
}): TemporalResolution {
  const activeContracts = input.versions.filter(
    (version) => version.lifecycle === 'APPROVED' && containsDate(version, input.date),
  );
  if (activeContracts.length !== 1) {
    throw new GovernanceConflictError(
      activeContracts.length === 0
        ? 'No approved KPI contract is valid for the requested date.'
        : 'Multiple approved KPI contracts are valid for the requested date.',
      activeContracts.map(({ id }) => id),
    );
  }

  const matchingVariants = input.variants.filter(
    (variant) =>
      variant.lifecycle === 'APPROVED' &&
      containsDate(variant, input.date) &&
      matchesScope(variant.scopePredicate, input.context),
  );
  const highestPrecedence = matchingVariants.reduce(
    (highest, variant) => Math.max(highest, variant.precedence),
    Number.NEGATIVE_INFINITY,
  );
  const winners = matchingVariants.filter(({ precedence }) => precedence === highestPrecedence);
  if (winners.length > 1) {
    throw new GovernanceConflictError(
      'Equal-precedence governed variants overlap for the requested context.',
      winners.map(({ id }) => id),
    );
  }

  const contract = activeContracts[0];
  if (!contract) throw new Error('Unreachable contract resolution state.');
  const variant = winners[0] ?? null;
  return {
    contract,
    variant,
    explanation: [
      `Contract ${contract.version} is valid on ${input.date}.`,
      variant
        ? `${variant.name} matches the requested context at precedence ${variant.precedence}.`
        : 'No governed variant matches; the base contract applies.',
    ],
  };
}
