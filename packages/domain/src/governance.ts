import type {
  ApprovalDecision,
  KPIContractVersion,
  KPIVariant,
  SandboxMetric,
} from '@metricgraph/contracts';
import { rangesOverlap } from './temporal.js';

export function approveContract(
  contract: KPIContractVersion,
  approval: ApprovalDecision,
): KPIContractVersion {
  if (contract.immutable) throw new Error('Approved KPI contract versions are immutable.');
  if (approval.subjectType !== 'KPI_CONTRACT_VERSION' || approval.subjectId !== contract.id) {
    throw new Error('Approval decision does not reference the contract version.');
  }
  if (approval.decision !== 'APPROVED')
    throw new Error('Only an approval can activate a contract.');
  return {
    ...contract,
    approverId: approval.actorId,
    lifecycle: 'APPROVED',
    immutable: true,
    updatedAt: approval.decidedAt,
  };
}

export function validateVariant(candidate: KPIVariant, existing: KPIVariant[]): void {
  if (candidate.changedClauses.length === 0) {
    throw new Error('A governed variant must identify at least one materially changed clause.');
  }
  if (candidate.type === 'EXCEPTION' && candidate.validTo === null) {
    throw new Error('Exception variants require an expiry date.');
  }
  const collisions = existing.filter(
    (variant) =>
      variant.id !== candidate.id &&
      variant.kpiConceptId === candidate.kpiConceptId &&
      variant.precedence === candidate.precedence &&
      variant.lifecycle === 'APPROVED' &&
      candidate.lifecycle === 'APPROVED' &&
      rangesOverlap(variant, candidate) &&
      scopePredicatesCanOverlap(variant.scopePredicate, candidate.scopePredicate),
  );
  if (collisions.length > 0) {
    throw new Error(
      `Governance conflict: equal-precedence variants overlap (${collisions.map(({ id }) => id).join(', ')}).`,
    );
  }
}

function scopePredicatesCanOverlap(
  left: Record<string, string | string[]>,
  right: Record<string, string | string[]>,
): boolean {
  const sharedKeys = Object.keys(left).filter((key) => key in right);
  return sharedKeys.every((key) => {
    const leftValues = Array.isArray(left[key]) ? left[key] : [left[key]];
    const rightValues = Array.isArray(right[key]) ? right[key] : [right[key]];
    return leftValues.some((value) => value !== undefined && rightValues.includes(value));
  });
}

export function sandboxState(
  metric: SandboxMetric,
  now: string,
): 'SCHEDULED' | 'ACTIVE' | 'EXPIRING' | 'EXPIRED' | 'CLOSED' {
  if (metric.lifecycle === 'ARCHIVED' || metric.lifecycle === 'DISPOSED') return 'CLOSED';
  if (now < metric.startsAt) return 'SCHEDULED';
  if (now >= metric.expiresAt) return 'EXPIRED';
  const remaining = Date.parse(metric.expiresAt) - Date.parse(now);
  return remaining <= 14 * 24 * 60 * 60 * 1000 ? 'EXPIRING' : 'ACTIVE';
}

export function promoteSandboxToDraft(metric: SandboxMetric): {
  name: string;
  lifecycle: 'DRAFT';
  sourceSandboxMetricId: string;
  inheritedEndorsement: false;
} {
  if (metric.lifecycle !== 'ACTIVE' && metric.lifecycle !== 'IN_REVIEW') {
    throw new Error('Only an active or reviewed sandbox metric can be proposed for promotion.');
  }
  return {
    name: metric.name,
    lifecycle: 'DRAFT',
    sourceSandboxMetricId: metric.id,
    inheritedEndorsement: false,
  };
}
