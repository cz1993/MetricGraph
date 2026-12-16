import type { AuthenticationResult } from '@azure/msal-node';
import type { AuthorizedResourceBinding } from '@metricgraph/contracts';
import type { DelegatedTokenError } from './obo.js';
import { createMsalOboClientFactory, EntraOboTokenBroker, oboCachePartitionKey } from './obo.js';
import {
  assertResourceIsAllowed,
  authorizeIdentityClass,
  defaultIdentityPolicies,
  IdentityPolicyViolation,
  POWER_BI_DELEGATED_SCOPE,
} from './policy.js';

const binding: AuthorizedResourceBinding = {
  tenantId: 'tenant-a',
  workspaceId: 'workspace-a',
  semanticModelId: 'model-a',
  trustPlane: 'SEMANTIC_QUERY',
  identityClass: 'INTERACTIVE_USER',
};

describe('Microsoft identity policy', () => {
  it('keeps scanner, interactive query, AI, and publisher identities separated', () => {
    const policies = defaultIdentityPolicies('tenant-a');
    expect(authorizeIdentityClass(policies, binding)).toEqual(
      expect.objectContaining({
        trustPlane: 'SEMANTIC_QUERY',
        allowedIdentityClasses: ['INTERACTIVE_USER'],
        interactiveUserRequired: true,
      }),
    );
    expect(() =>
      authorizeIdentityClass(policies, { ...binding, identityClass: 'SCANNER_WORKLOAD' }),
    ).toThrow(IdentityPolicyViolation);
    expect(() =>
      authorizeIdentityClass(policies, {
        ...binding,
        trustPlane: 'PUBLICATION',
        identityClass: 'INTERACTIVE_USER',
      }),
    ).toThrow(IdentityPolicyViolation);
  });

  it('binds downstream operations to the saved workspace and model scope', () => {
    expect(() =>
      assertResourceIsAllowed(binding, new Set(['workspace-a']), new Set(['model-a'])),
    ).not.toThrow();
    expect(() =>
      assertResourceIsAllowed(binding, new Set(['workspace-b']), new Set(['model-a'])),
    ).toThrow('outside the saved scope');
    expect(() =>
      assertResourceIsAllowed(binding, new Set(['workspace-a']), new Set(['model-b'])),
    ).toThrow('outside the saved scope');
  });
});

describe('Entra OBO token broker', () => {
  it('constructs an MSAL client offline and reuses it only within a tenant and partition', async () => {
    const factory = createMsalOboClientFactory({
      clientId: 'test-client',
      clientSecret: 'test-only',
    });
    const client = await factory('tenant-a', 'partition-a');
    expect(client).toHaveProperty('acquireTokenOnBehalfOf', expect.any(Function));
    expect(await factory('tenant-a', 'partition-a')).toBe(client);
    expect(await factory('tenant-b', 'partition-a')).not.toBe(client);
    expect(await factory('tenant-a', 'partition-b')).not.toBe(client);
  });

  it('partitions token caches by tenant, user, and scope without including the assertion', () => {
    const first = oboCachePartitionKey({
      tenantId: 'tenant-a',
      userObjectId: 'user-a',
      scopes: [POWER_BI_DELEGATED_SCOPE],
    });
    const second = oboCachePartitionKey({
      tenantId: 'tenant-a',
      userObjectId: 'user-b',
      scopes: [POWER_BI_DELEGATED_SCOPE],
    });
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain('user-a');
  });

  it('acquires only the fixed delegated Power BI scope and never returns it through an API shape', async () => {
    const acquire = vi.fn(
      async () =>
        ({
          accessToken: 'downstream-token',
          expiresOn: new Date('2026-08-09T01:00:00.000Z'),
        }) as AuthenticationResult,
    );
    const broker = new EntraOboTokenBroker(async () => ({ acquireTokenOnBehalfOf: acquire }));
    const result = await broker.acquirePowerBiToken({
      assertion: {
        tenantId: 'tenant-a',
        userObjectId: 'user-a',
        subjectType: 'USER',
        accessToken: 'incoming-api-token',
      },
    });
    expect(result).toEqual(
      expect.objectContaining({
        accessToken: 'downstream-token',
        tenantId: 'tenant-a',
        userObjectId: 'user-a',
        scopes: [POWER_BI_DELEGATED_SCOPE],
      }),
    );
    expect(acquire).toHaveBeenCalledWith(
      expect.objectContaining({
        oboAssertion: 'incoming-api-token',
        scopes: [POWER_BI_DELEGATED_SCOPE],
      }),
    );
    await expect(
      broker.acquirePowerBiToken({
        assertion: {
          tenantId: 'tenant-a',
          userObjectId: 'user-a',
          subjectType: 'USER',
          accessToken: 'incoming-api-token',
        },
        scopes: ['https://graph.microsoft.com/.default'],
      }),
    ).rejects.toMatchObject({ code: 'DOWNSTREAM_SCOPE_NOT_ALLOWED', statusCode: 403 });
    await expect(
      broker.acquirePowerBiToken({
        assertion: {
          tenantId: 'tenant-a',
          userObjectId: 'workload-a',
          subjectType: 'WORKLOAD' as 'USER',
          accessToken: 'app-only-token',
        },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_USER_ASSERTION', statusCode: 401 });
  });

  it('normalizes claims challenges without exposing provider error details', async () => {
    const broker = new EntraOboTokenBroker(async () => ({
      acquireTokenOnBehalfOf: async () => {
        const error = new Error('secret detail');
        Object.assign(error, { claims: '{"access_token":{"polids":{"essential":true}}}' });
        throw error;
      },
    }));
    await expect(
      broker.acquirePowerBiToken({
        assertion: {
          tenantId: 'tenant-a',
          userObjectId: 'user-a',
          subjectType: 'USER',
          accessToken: 'incoming-api-token',
        },
      }),
    ).rejects.toEqual(
      expect.objectContaining<Partial<DelegatedTokenError>>({
        code: 'INTERACTION_REQUIRED',
        statusCode: 401,
        message: 'Additional Microsoft Entra user interaction is required.',
      }),
    );
  });
});
