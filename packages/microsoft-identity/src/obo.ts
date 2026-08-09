import { createHash } from 'node:crypto';
import type {
  AuthenticationResult,
  ConfidentialClientApplication,
  OnBehalfOfRequest,
} from '@azure/msal-node';
import { POWER_BI_DELEGATED_SCOPE } from './policy.js';

export interface DelegatedUserAssertion {
  tenantId: string;
  userObjectId: string;
  subjectType: 'USER';
  accessToken: string;
}

export interface DelegatedTokenRequest {
  assertion: DelegatedUserAssertion;
  scopes?: string[];
  claimsChallenge?: string;
}

export interface DelegatedAccessToken {
  accessToken: string;
  expiresAt: string;
  tenantId: string;
  userObjectId: string;
  scopes: string[];
}

export interface OboClient {
  acquireTokenOnBehalfOf(request: OnBehalfOfRequest): Promise<AuthenticationResult | null>;
}

export type OboClientFactory = (
  tenantId: string,
  partitionKey: string,
) => Promise<OboClient> | OboClient;

export class DelegatedTokenError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly claimsChallenge: string | null;

  constructor(
    code: string,
    message: string,
    statusCode: number,
    claimsChallenge: string | null = null,
  ) {
    super(message);
    this.name = 'DelegatedTokenError';
    this.code = code;
    this.statusCode = statusCode;
    this.claimsChallenge = claimsChallenge;
  }
}

export function oboCachePartitionKey(input: {
  tenantId: string;
  userObjectId: string;
  scopes: string[];
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        tenantId: input.tenantId,
        userObjectId: input.userObjectId,
        scopes: input.scopes.toSorted(),
      }),
    )
    .digest('hex');
}

function interactionClaims(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const candidate = error as { claims?: unknown };
  return typeof candidate.claims === 'string' && candidate.claims.length <= 16_384
    ? candidate.claims
    : null;
}

export class EntraOboTokenBroker {
  constructor(private readonly clientFactory: OboClientFactory) {}

  async acquirePowerBiToken(
    request: DelegatedTokenRequest,
    signal?: AbortSignal,
  ): Promise<DelegatedAccessToken> {
    if (signal?.aborted) throw signal.reason;
    const { assertion } = request;
    if (
      assertion.subjectType !== 'USER' ||
      !assertion.tenantId ||
      !assertion.userObjectId ||
      !assertion.accessToken
    ) {
      throw new DelegatedTokenError(
        'INVALID_USER_ASSERTION',
        'A tenant-bound interactive-user assertion is required.',
        401,
      );
    }
    const scopes = request.scopes ?? [POWER_BI_DELEGATED_SCOPE];
    if (scopes.length !== 1 || scopes[0] !== POWER_BI_DELEGATED_SCOPE) {
      throw new DelegatedTokenError(
        'DOWNSTREAM_SCOPE_NOT_ALLOWED',
        'The requested downstream scope is not allowlisted.',
        403,
      );
    }
    const partitionKey = oboCachePartitionKey({
      tenantId: assertion.tenantId,
      userObjectId: assertion.userObjectId,
      scopes,
    });
    const client = await this.clientFactory(assertion.tenantId, partitionKey);
    try {
      const result = await client.acquireTokenOnBehalfOf({
        oboAssertion: assertion.accessToken,
        scopes,
        skipCache: false,
        ...(request.claimsChallenge ? { claims: request.claimsChallenge } : {}),
      });
      if (!result?.accessToken) {
        throw new DelegatedTokenError(
          'DOWNSTREAM_TOKEN_UNAVAILABLE',
          'Microsoft Entra did not return a downstream access token.',
          502,
        );
      }
      return {
        accessToken: result.accessToken,
        expiresAt: (result.expiresOn ?? new Date(Date.now() + 5 * 60_000)).toISOString(),
        tenantId: assertion.tenantId,
        userObjectId: assertion.userObjectId,
        scopes,
      };
    } catch (error) {
      if (error instanceof DelegatedTokenError) throw error;
      const claims = interactionClaims(error);
      if (claims) {
        throw new DelegatedTokenError(
          'INTERACTION_REQUIRED',
          'Additional Microsoft Entra user interaction is required.',
          401,
          claims,
        );
      }
      throw new DelegatedTokenError(
        'DOWNSTREAM_TOKEN_ACQUISITION_FAILED',
        'Microsoft Entra could not acquire a downstream token.',
        502,
      );
    }
  }
}

export function createMsalOboClientFactory(input: {
  clientId: string;
  clientSecret: string;
  maxCachePartitions?: number;
}): OboClientFactory {
  const clients = new Map<string, ConfidentialClientApplication>();
  const maxCachePartitions = Math.max(1, Math.min(input.maxCachePartitions ?? 500, 5_000));
  return async (tenantId, partitionKey) => {
    const cacheKey = `${tenantId}:${partitionKey}`;
    let client = clients.get(cacheKey);
    if (!client) {
      if (clients.size >= maxCachePartitions) {
        const oldestKey = clients.keys().next().value;
        if (typeof oldestKey === 'string') clients.delete(oldestKey);
      }
      const { ConfidentialClientApplication: MsalConfidentialClientApplication } =
        await import('@azure/msal-node');
      client = new MsalConfidentialClientApplication({
        auth: {
          clientId: input.clientId,
          clientSecret: input.clientSecret,
          authority: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}`,
        },
        system: {
          loggerOptions: {
            piiLoggingEnabled: false,
            loggerCallback: () => undefined,
          },
        },
      });
      clients.set(cacheKey, client);
    }
    return client;
  };
}

export function createConfiguredOboBroker(
  environment: NodeJS.ProcessEnv = process.env,
): EntraOboTokenBroker {
  const clientId = environment.METRICGRAPH_QUERY_OBO_CLIENT_ID;
  const clientSecret = environment.METRICGRAPH_QUERY_OBO_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new DelegatedTokenError(
      'OBO_NOT_CONFIGURED',
      'The delegated-query token broker is not configured.',
      503,
    );
  }
  const configuredPartitions = Number(environment.METRICGRAPH_QUERY_TOKEN_CACHE_PARTITIONS ?? 500);
  return new EntraOboTokenBroker(
    createMsalOboClientFactory({
      clientId,
      clientSecret,
      maxCachePartitions: Number.isFinite(configuredPartitions) ? configuredPartitions : 500,
    }),
  );
}
