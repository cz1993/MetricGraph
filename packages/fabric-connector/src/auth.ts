interface CachedToken {
  accessToken: string;
  expiresAt: number;
}

export interface AccessTokenProvider {
  getToken(scope: string, signal?: AbortSignal): Promise<string>;
}

export class EntraClientCredentialTokenProvider implements AccessTokenProvider {
  private readonly cache = new Map<string, CachedToken>();

  constructor(
    private readonly tenantId: string,
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly fetchImplementation: typeof fetch = fetch,
  ) {
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error('AZURE_TENANT_ID, AZURE_CLIENT_ID, and AZURE_CLIENT_SECRET are required.');
    }
  }

  async getToken(scope: string, signal?: AbortSignal): Promise<string> {
    const cached = this.cache.get(scope);
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.accessToken;
    const response = await this.fetchImplementation(
      `https://login.microsoftonline.com/${encodeURIComponent(this.tenantId)}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: this.clientId,
          client_secret: this.clientSecret,
          grant_type: 'client_credentials',
          scope,
        }),
        signal: signal ?? null,
      },
    );
    if (!response.ok) {
      throw new Error(`Microsoft Entra token request failed with HTTP ${response.status}.`);
    }
    const payload = (await response.json()) as {
      access_token?: unknown;
      expires_in?: unknown;
    };
    if (typeof payload.access_token !== 'string' || typeof payload.expires_in !== 'number') {
      throw new Error('Microsoft Entra token response did not include a valid access token.');
    }
    this.cache.set(scope, {
      accessToken: payload.access_token,
      expiresAt: Date.now() + payload.expires_in * 1000,
    });
    return payload.access_token;
  }
}

export class ManagedIdentityTokenProvider implements AccessTokenProvider {
  constructor(private readonly fetchImplementation: typeof fetch = fetch) {}

  async getToken(scope: string, signal?: AbortSignal): Promise<string> {
    const resource = scope.replace(/\/.default$/, '');
    const identityEndpoint = process.env.IDENTITY_ENDPOINT;
    const legacyMsiEndpoint = process.env.MSI_ENDPOINT;
    const endpoint = identityEndpoint || legacyMsiEndpoint;
    const identityHeader = process.env.IDENTITY_HEADER;
    const legacyMsiSecret = process.env.MSI_SECRET;
    const url = endpoint
      ? `${endpoint}?api-version=${identityEndpoint ? '2019-08-01' : '2017-09-01'}&resource=${encodeURIComponent(resource)}`
      : `http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=${encodeURIComponent(resource)}`;
    const response = await this.fetchImplementation(url, {
      headers: identityEndpoint
        ? { 'X-IDENTITY-HEADER': identityHeader ?? '' }
        : legacyMsiEndpoint
          ? { secret: legacyMsiSecret ?? '' }
          : { Metadata: 'true' },
      signal: signal ?? null,
    });
    if (!response.ok)
      throw new Error(`Managed identity token request failed with HTTP ${response.status}.`);
    const payload = (await response.json()) as { access_token?: unknown };
    if (typeof payload.access_token !== 'string') {
      throw new Error('Managed identity token response did not include an access token.');
    }
    return payload.access_token;
  }
}

export function createConfiguredTokenProvider(): AccessTokenProvider {
  const { AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET } = process.env;
  if (AZURE_TENANT_ID && AZURE_CLIENT_ID && AZURE_CLIENT_SECRET) {
    return new EntraClientCredentialTokenProvider(
      AZURE_TENANT_ID,
      AZURE_CLIENT_ID,
      AZURE_CLIENT_SECRET,
    );
  }
  if (process.env.IDENTITY_ENDPOINT || process.env.MSI_ENDPOINT) {
    return new ManagedIdentityTokenProvider();
  }
  throw new Error(
    'No Fabric authentication is configured. Use client credentials or managed identity; synthetic mode needs neither.',
  );
}
