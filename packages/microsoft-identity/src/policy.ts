import type {
  AuthorizedResourceBinding,
  IdentityClass,
  IdentityPolicy,
  TrustPlane,
} from '@metricgraph/contracts';

export const POWER_BI_AUDIENCE = 'https://analysis.windows.net/powerbi/api';
export const POWER_BI_DELEGATED_SCOPE = `${POWER_BI_AUDIENCE}/.default`;

const timestamp = '2026-08-09T00:00:00.000Z';

export function defaultIdentityPolicies(tenantId: string, agentEnabled = false): IdentityPolicy[] {
  const policy = (
    trustPlane: TrustPlane,
    allowedIdentityClasses: IdentityClass[],
    downstreamAudience: string | null,
    downstreamScopes: string[],
    interactiveUserRequired: boolean,
    rlsPolicy: IdentityPolicy['rlsPolicy'],
    enabled: boolean,
  ): IdentityPolicy => ({
    id: `identity-policy-${tenantId}-${trustPlane.toLowerCase()}`,
    tenantId,
    trustPlane,
    allowedIdentityClasses,
    downstreamAudience,
    downstreamScopes,
    interactiveUserRequired,
    rlsPolicy,
    enabled,
    createdAt: timestamp,
    updatedAt: timestamp,
  });

  return [
    policy(
      'CONTROL_METADATA',
      ['SCANNER_WORKLOAD', 'PRIVILEGED_METADATA'],
      POWER_BI_AUDIENCE,
      [POWER_BI_DELEGATED_SCOPE],
      false,
      'METADATA_ONLY',
      true,
    ),
    policy(
      'SEMANTIC_QUERY',
      ['INTERACTIVE_USER'],
      POWER_BI_AUDIENCE,
      [POWER_BI_DELEGATED_SCOPE],
      true,
      'PRESERVE_USER_CONTEXT',
      true,
    ),
    policy('AGENT_ARTIFACT', ['AI_WORKLOAD'], null, [], false, 'NOT_APPLICABLE', agentEnabled),
    policy(
      'PUBLICATION',
      ['PUBLISHER_WORKLOAD'],
      POWER_BI_AUDIENCE,
      [POWER_BI_DELEGATED_SCOPE],
      false,
      'NOT_APPLICABLE',
      false,
    ),
  ];
}

export class IdentityPolicyViolation extends Error {
  readonly code = 'IDENTITY_POLICY_VIOLATION';
  readonly statusCode = 403;

  constructor(message: string) {
    super(message);
    this.name = 'IdentityPolicyViolation';
  }
}

export function authorizeIdentityClass(
  policies: IdentityPolicy[],
  binding: AuthorizedResourceBinding,
): IdentityPolicy {
  const policy = policies.find(
    (candidate) =>
      candidate.tenantId === binding.tenantId && candidate.trustPlane === binding.trustPlane,
  );
  if (!policy?.enabled) {
    throw new IdentityPolicyViolation(`${binding.trustPlane} is disabled for this tenant.`);
  }
  if (!policy.allowedIdentityClasses.includes(binding.identityClass)) {
    throw new IdentityPolicyViolation(
      `${binding.identityClass} cannot operate in the ${binding.trustPlane} trust plane.`,
    );
  }
  if (policy.interactiveUserRequired && binding.identityClass !== 'INTERACTIVE_USER') {
    throw new IdentityPolicyViolation('This operation requires a delegated interactive user.');
  }
  return structuredClone(policy);
}

export function assertResourceIsAllowed(
  binding: AuthorizedResourceBinding,
  allowedWorkspaceIds: ReadonlySet<string>,
  allowedSemanticModelIds: ReadonlySet<string>,
): void {
  if (!allowedWorkspaceIds.has(binding.workspaceId)) {
    throw new IdentityPolicyViolation('The requested workspace is outside the saved scope.');
  }
  if (binding.semanticModelId !== null && !allowedSemanticModelIds.has(binding.semanticModelId)) {
    throw new IdentityPolicyViolation('The requested semantic model is outside the saved scope.');
  }
}
