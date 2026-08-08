import { vi } from 'vitest';
import { syntheticEstate } from '@metricgraph/test-fixtures';
import { EntraClientCredentialTokenProvider, ManagedIdentityTokenProvider } from './auth.js';
import { DefaultCapabilityRegistry } from './capabilities.js';
import { FabricWorkspaceDirectoryProvider } from './fabric.js';
import { FabricHttpError, MicrosoftApiClient } from './http.js';
import { PbirVisualUsageProvider } from './pbir.js';
import { redactForLog, redactText } from './redaction.js';
import { SyntheticFabricProvider } from './synthetic.js';

function response(body: unknown, init: ResponseInit = {}): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

describe('synthetic Fabric provider', () => {
  it('resolves exact names, ambiguity, duplicates, and missing names', async () => {
    const provider = new SyntheticFabricProvider();
    const resolved = await provider.resolveNames([
      'Corporate Finance',
      'Regional Sales',
      'Missing Workspace',
      'Corporate Finance',
    ]);
    expect(resolved.map(({ status }) => status)).toEqual([
      'MATCHED',
      'AMBIGUOUS',
      'NOT_FOUND',
      'AMBIGUOUS',
    ]);
    expect(resolved[0]?.workspaceId).toBe('6e335e92-a2a2-4b5a-970a-bd6a89fbb765');
    expect(resolved[1]?.candidates).toHaveLength(2);
  });

  it('reports preflight counts and partial visual coverage', async () => {
    const provider = new SyntheticFabricProvider();
    const preflight = await provider.preflight([
      syntheticEstate.workspaces[0]!.workspaceId,
      syntheticEstate.workspaces[1]!.workspaceId,
    ]);
    expect(preflight.counts.workspaces).toBe(2);
    expect(preflight.counts.reports).toBeGreaterThan(preflight.counts.visualUsageReports);
    expect(preflight.capabilities.every(({ state }) => state === 'AVAILABLE')).toBe(true);
  });

  it('models asynchronous scan polling and results', async () => {
    const provider = new SyntheticFabricProvider();
    await expect(
      provider.startScan({
        workspaceIds: [],
        lineage: true,
        datasetSchema: true,
        datasetExpressions: true,
        datasourceDetails: false,
        artifactUsers: false,
      }),
    ).rejects.toThrow('1–100');
    const { scanId } = await provider.startScan({
      workspaceIds: [syntheticEstate.workspaces[0]!.workspaceId],
      lineage: true,
      datasetSchema: true,
      datasetExpressions: true,
      datasourceDetails: false,
      artifactUsers: false,
    });
    expect((await provider.getScanStatus(scanId)).status).toBe('Running');
    await expect(provider.getScanResult(scanId)).rejects.toThrow('not complete');
    expect((await provider.getScanStatus(scanId)).status).toBe('Succeeded');
    expect((await provider.getScanResult(scanId)).workspaces).toHaveLength(1);
    expect((await provider.getScanStatus('missing')).status).toBe('Failed');
  });

  it('returns definitions and explicit encrypted-label gaps', async () => {
    const provider = new SyntheticFabricProvider();
    const completeReport = syntheticEstate.reports.find(
      ({ provenance }) => provenance.coverageState === 'COMPLETE',
    )!;
    const complete = await provider.getReportDefinition(
      completeReport.workspaceId,
      completeReport.id,
    );
    expect(complete.coverage).toBe('COMPLETE');
    expect(complete.parts).not.toHaveLength(0);
    const blocked = syntheticEstate.reports.find(
      ({ provenance }) => provenance.coverageState === 'UNAVAILABLE',
    )!;
    expect(
      (await provider.getReportDefinition(blocked.workspaceId, blocked.id)).limitation,
    ).toContain('Encrypted');
    expect((await provider.getReportDefinition('missing', 'missing')).coverage).toBe('UNAVAILABLE');
    const model = syntheticEstate.semanticModels[0]!;
    expect((await provider.getSemanticModelDefinition(model.workspaceId, model.id)).format).toBe(
      'TMDL',
    );
    expect((await provider.getSemanticModelDefinition('missing', 'missing')).coverage).toBe(
      'UNAVAILABLE',
    );
  });
});

describe('PBIR visual usage parser', () => {
  it('extracts measure bindings and handles unsafe or malformed parts', async () => {
    const parser = new PbirVisualUsageProvider();
    const payload = Buffer.from(
      JSON.stringify({
        projections: [
          {
            role: 'Values',
            Measure: { Expression: { SourceRef: { Entity: 'Finance' } }, Property: 'Net Revenue' },
          },
        ],
      }),
    ).toString('base64');
    const result = await parser.extractVisualUsage({
      format: 'PBIR',
      coverage: 'COMPLETE',
      limitation: null,
      parts: [
        {
          path: 'definition/pages/Summary/visuals/metricgraph/visual.json',
          payload,
          payloadType: 'InlineBase64',
        },
        { path: '../unsafe.json', payload, payloadType: 'InlineBase64' },
        { path: 'definition/broken.json', payload: 'not-base64-json', payloadType: 'InlineBase64' },
      ],
    });
    expect(result.observations[0]).toMatchObject({
      entity: 'Finance',
      measure: 'Net Revenue',
      fieldKind: 'MEASURE',
      pageSourceId: 'Summary',
      visualSourceId: 'metricgraph',
    });
    expect(result.coverage).toBe('PARTIAL');
    expect(result.warnings).toHaveLength(2);
    expect(
      await parser.extractVisualUsage({
        format: null,
        parts: [],
        coverage: 'UNAVAILABLE',
        limitation: 'No permission.',
      }),
    ).toMatchObject({ coverage: 'UNAVAILABLE', warnings: ['No permission.'] });
  });
});

describe('authentication, HTTP retries, pagination, capabilities, and redaction', () => {
  it('caches Entra client-credential tokens without logging secrets', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response({ access_token: 'secret-token', expires_in: 3600 }));
    const provider = new EntraClientCredentialTokenProvider(
      'tenant',
      'client',
      'secret',
      fetchMock,
    );
    expect(await provider.getToken('scope/.default')).toBe('secret-token');
    expect(await provider.getToken('scope/.default')).toBe('secret-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(() => new EntraClientCredentialTokenProvider('', '', '')).toThrow('required');
  });

  it('supports managed identity and rejects malformed token responses', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response({ access_token: 'managed' }));
    const provider = new ManagedIdentityTokenProvider(fetchMock);
    expect(await provider.getToken('https://api.fabric.microsoft.com/.default')).toBe('managed');
    const bad = new ManagedIdentityTokenProvider(
      vi.fn<typeof fetch>().mockResolvedValue(response({})),
    );
    await expect(bad.getToken('scope')).rejects.toThrow('did not include');
  });

  it('supports the legacy App Service managed-identity endpoint contract', async () => {
    vi.stubEnv('IDENTITY_ENDPOINT', '');
    vi.stubEnv('IDENTITY_HEADER', '');
    vi.stubEnv('MSI_ENDPOINT', 'http://127.0.0.1/managed-identity');
    vi.stubEnv('MSI_SECRET', 'local-secret');
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response({ access_token: 'managed' }));
    const provider = new ManagedIdentityTokenProvider(fetchMock);
    await provider.getToken('https://api.fabric.microsoft.com/.default');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('api-version=2017-09-01'),
      expect.objectContaining({ headers: { secret: 'local-secret' } }),
    );
    vi.unstubAllEnvs();
  });

  it('retries throttling and throws safe HTTP errors', async () => {
    const tokenProvider = { getToken: vi.fn().mockResolvedValue('token') };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        response({ error: 'throttled' }, { status: 429, headers: { 'retry-after': '0' } }),
      )
      .mockResolvedValueOnce(response({ value: 42 }));
    const client = new MicrosoftApiClient(tokenProvider, 'scope', fetchMock, 2);
    expect(await client.requestJson<{ value: number }>('https://example.test')).toEqual({
      value: 42,
    });
    const forbiddenClient = new MicrosoftApiClient(
      tokenProvider,
      'scope',
      vi.fn<typeof fetch>().mockResolvedValue(response({}, { status: 403 })),
      1,
    );
    await expect(forbiddenClient.requestJson('https://example.test')).rejects.toBeInstanceOf(
      FabricHttpError,
    );
  });

  it('follows workspace pagination and exact-name resolution', async () => {
    const tokenProvider = { getToken: vi.fn().mockResolvedValue('token') };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        response({
          value: [{ id: '1', displayName: 'One', type: 'Workspace' }],
          continuationUri: 'https://api.fabric.microsoft.com/page2',
        }),
      )
      .mockResolvedValueOnce(
        response({ value: [{ id: '2', displayName: 'Two', type: 'Workspace' }] }),
      );
    const directory = new FabricWorkspaceDirectoryProvider(
      new MicrosoftApiClient(tokenProvider, 'scope', fetchMock),
      [],
    );
    expect(await directory.listWorkspaces()).toHaveLength(2);
  });

  it('preflights selected stable IDs without reintroducing name ambiguity', async () => {
    const tokenProvider = { getToken: vi.fn().mockResolvedValue('token') };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/v1/workspaces')) {
        return response({
          value: [
            { id: '1', displayName: 'Regional Sales', type: 'Workspace' },
            { id: '2', displayName: 'Regional Sales', type: 'Workspace' },
          ],
        });
      }
      if (url.endsWith('/semanticModels')) return response({ value: [{ id: 'model-1' }] });
      if (url.endsWith('/reports')) return response({ value: [{ id: 'report-1' }] });
      return response({}, { status: 404 });
    });
    const directory = new FabricWorkspaceDirectoryProvider(
      new MicrosoftApiClient(tokenProvider, 'scope', fetchMock),
      [],
    );
    const preflight = await directory.preflight(['2', 'missing']);
    expect(preflight.workspaces).toMatchObject([
      { workspaceId: '2', status: 'MATCHED' },
      { workspaceId: null, status: 'NOT_FOUND' },
    ]);
    expect(preflight.counts).toMatchObject({ workspaces: 1, semanticModels: 1, reports: 1 });
  });

  it('keeps trust capabilities separate and redacts sensitive values', () => {
    const registry = new DefaultCapabilityRegistry({
      providerMode: 'fabric',
      adminScanner: true,
      reportDefinitions: false,
      semanticDefinitions: false,
    });
    expect(registry.isAvailable('BROAD_METADATA_SCAN')).toBe(true);
    expect(registry.get('REPORT_VISUAL_BINDINGS')?.state).toBe('ADDITIONAL_PERMISSION_REQUIRED');
    expect(registry.get('missing')).toBeNull();
    expect(redactText('Authorization: Bearer abc.def.ghi client_secret=hello')).not.toContain(
      'abc.def',
    );
    expect(redactForLog({ password: 'secret', nested: { accessToken: 'token' } })).toEqual({
      password: '[REDACTED]',
      nested: { accessToken: '[REDACTED]' },
    });
  });
});
