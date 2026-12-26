import Fastify, { type FastifyInstance } from 'fastify';
import { demoLineage } from '@metricgraph/test-fixtures';
import type { ModelLineage } from '@metricgraph/contracts';
import type { Actor } from './auth.js';
import type { PostgresRuntimeRepository } from './runtime-repository.js';
import { registerMcp } from './mcp.js';

const base = '/api/v1/connections/mcp';
const target = { scopeId: 'scope-enterprise-demo', modelId: 'wwi-finance' };
const https = { 'x-forwarded-proto': 'https' };
const list = { tool: 'mg_resolve_metric', arguments: { search: 'Net Revenue' } };
let actor: Actor;
let app: FastifyInstance;
let snapshot: ModelLineage;
const lineage = vi.fn<(...args: unknown[]) => Promise<ModelLineage | null>>();

const previousLineage = vi.fn<(...args: unknown[]) => Promise<ModelLineage | null>>();
function setup(demo = false) {
  const app = Fastify({ trustProxy: true });
  app.decorateRequest('actor');
  app.addHook('onRequest', async (request) => {
    request.actor = actor;
  });
  registerMcp(app, {
    workflowMode: demo ? 'inline-demo' : 'worker',
    runtime: demo ? null : ({ lineage, previousLineage } as unknown as PostgresRuntimeRepository),
  });
  return app;
}
beforeEach(() => {
  vi.stubEnv('METRICGRAPH_MCP_ENABLED', 'true');
  actor = {
    id: 'alice',
    tenantId: 'tenant',
    name: 'Test User',
    mode: 'entra',
    subjectType: 'USER',
    roles: ['Administrator'],
    accessExpiresAt: Date.now() + 3600_000,
  };
  snapshot = {
    ...demoLineage('wwi-finance')!,
    synthetic: false,
    observedAt: '2026-02-11T12:10:58.234+00:00',
  };
  lineage.mockReset().mockResolvedValue(snapshot);
  previousLineage.mockReset().mockResolvedValue(null);
  app = setup();
});
afterEach(async () => {
  await app.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const post = (
  path: string,
  payload: Record<string, unknown>,
  headers: Record<string, string> = https,
) => app.inject({ method: 'POST', url: base + path, payload, headers });
const status = () => app.inject({ url: base, headers: https });
const revoke = (id: string) =>
  app.inject({ method: 'DELETE', url: base + '/grants/' + id, headers: https });
const read = (secret: string, payload: Record<string, unknown> = list, tls = true) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/mcp/read',
    payload,
    headers: { ...(tls ? https : {}), 'x-metricgraph-mcp-grant': secret },
  });
async function preview() {
  const response = await post('/preview', target);
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toContain('no-store');
  expect(response.payload).toContain('Net Revenue');
  expect(response.payload).not.toContain('expression');
  return response.json<{ reviewId: string }>().reviewId;
}
async function issue() {
  const response = await post('/grants', { ...target, reviewId: await preview(), confirmed: true });
  expect(response.statusCode).toBe(201);
  expect(response.headers['cache-control']).toContain('no-store');
  return response.json<{ grant: { id: string; expiresAt: number }; secret: string }>();
}
it('allows just the local WWI example without issuing credentials in demo', async () => {
  await app.close();
  app = setup(true);
  actor = { ...actor, mode: 'development', tenantId: 'synthetic-tenant' };
  expect((await status()).json().mode).toBe('demo');
  expect(await preview()).toBeNull();
  const sales = await post('/preview', { ...target, modelId: 'wwi-sales' });
  expect(sales.json()).toMatchObject({
    reviewId: null,
    result: { measure: { id: 'wwi-sales-net-revenue' }, coverage: { synthetic: true } },
  });
  expect(sales.payload).not.toContain('expression');
  expect((await post('/preview', { scopeId: 'other', modelId: 'wwi-sales' })).statusCode).toBe(403);
  expect((await post('/preview', { ...target, modelId: 'wwi-operations' })).statusCode).toBe(403);
  expect((await post('/preview', { ...target, modelId: 'other' })).statusCode).toBe(403);
  expect(
    (await post('/grants', { ...target, reviewId: 'forged', confirmed: true })).statusCode,
  ).toBe(403);
  expect(lineage).not.toHaveBeenCalled();
});
it('requires explicit enablement, HTTPS, Entra administrator, current review and consent', async () => {
  vi.stubEnv('METRICGRAPH_MCP_ENABLED', 'false');
  expect((await status()).json().mode).toBe('disabled');
  expect((await post('/preview', target)).statusCode).toBe(403);
  vi.stubEnv('METRICGRAPH_MCP_ENABLED', 'true');
  expect((await post('/preview', target, {})).statusCode).toBe(403);
  actor.mode = 'development';
  expect((await post('/preview', target)).statusCode).toBe(403);
  actor.mode = 'entra';
  actor.roles = ['Viewer'];
  expect((await post('/preview', target)).statusCode).toBe(403);
  expect(lineage).not.toHaveBeenCalled();
  actor.roles = ['Administrator'];
  const reviewId = await preview();
  expect((await post('/grants', { ...target, reviewId, confirmed: false })).statusCode).toBe(403);
  expect((await post('/grants', { ...target, reviewId, confirmed: true }, {})).statusCode).toBe(
    403,
  );
  actor.id = 'another';
  expect((await post('/grants', { ...target, reviewId, confirmed: true })).statusCode).toBe(409);
  actor.id = 'alice';
  snapshot.checksum = 'updated';
  expect((await post('/grants', { ...target, reviewId, confirmed: true })).statusCode).toBe(409);
});
it('exposes the secret once, rechecks the grant owner, counts reads and enforces owner-only revocation', async () => {
  const { grant, secret } = await issue();
  expect(secret).toHaveLength(43);
  expect(grant.expiresAt).toBeLessThanOrEqual(Date.now() + 900_000);
  expect((await read(secret, list, false)).statusCode).toBe(403);
  expect((await read('x'.repeat(43))).statusCode).toBe(403);
  expect((await read(secret, { ...list, arguments: { modelId: 'other' } })).statusCode).toBe(400);
  expect((await read(secret, { ...list, tool: 'execute_query' })).statusCode).toBe(400);
  actor = { ...actor, tenantId: 'other' };
  expect((await revoke(grant.id)).statusCode).toBe(404);
  expect((await status()).json().grants).toEqual([]);
  const result = await read(secret);
  expect(result.statusCode).toBe(200);
  expect(result.payload).toContain('Net Revenue');
  expect(result.payload).not.toContain(secret);
  expect(lineage).toHaveBeenLastCalledWith(
    { id: 'alice', tenantId: 'tenant' },
    target.scopeId,
    target.modelId,
  );
  actor.tenantId = 'tenant';
  const summary = await status();
  expect(summary.payload).not.toContain(secret);
  expect(summary.json().grants).toMatchObject([
    { id: grant.id, reads: 1, lastTool: 'mg_resolve_metric' },
  ]);
  expect((await revoke(grant.id)).statusCode).toBe(204);
  expect((await read(secret)).statusCode).toBe(403);
});
it.each([
  null,
  { synthetic: true },
  { stale: true },
  { workspaceId: 'another' },
  { modelId: 'another' },
  { scopeId: 'another' },
  { checksum: 'changed' },
  { observedAt: '2026-02-11T12:11:00Z' },
])('invalidates a grant on lost access or a revised snapshot %j', async (change) => {
  const { secret } = await issue();
  lineage.mockResolvedValueOnce(change ? { ...snapshot, ...change } : null);
  expect((await read(secret)).statusCode).toBe(403);
  expect((await read(secret)).statusCode).toBe(403);
  expect((await status()).json().grants).toEqual([]);
});
it('cancels a read revoked during the authorization query', async () => {
  const { grant, secret } = await issue();
  let finish!: (model: ModelLineage) => void;
  lineage.mockImplementationOnce(
    () =>
      new Promise<ModelLineage>((resolve) => {
        finish = resolve;
      }),
  );
  const pending = read(secret).then((res) => res.statusCode);
  await vi.waitFor(() => expect(finish).toBeDefined());
  expect((await revoke(grant.id)).statusCode).toBe(204);
  finish(snapshot);
  expect(await pending).toBe(403);
});
it('expires no later than the Entra session and rejects a fifth grant', async () => {
  const deadline = Date.now() + 60_000;
  actor.accessExpiresAt = deadline;
  const { grant, secret } = await issue();
  expect(grant.expiresAt).toBe(deadline);
  for (let i = 1; i < 4; i++) await issue();
  expect(
    (await post('/grants', { ...target, reviewId: await preview(), confirmed: true })).statusCode,
  ).toBe(429);
  vi.spyOn(Date, 'now').mockReturnValue(deadline);
  expect((await read(secret)).statusCode).toBe(403);
  expect((await status()).json().grants).toEqual([]);
});

const pair = { ...target, comparisonModelId: 'wwi-sales' };
const compare = {
  tool: 'mg_compare_definitions',
  arguments: { measureId: 'wwi-finance-net-revenue', comparisonMeasureId: 'wwi-sales-net-revenue' },
};
it('requires a second reviewed snapshot in the same scope and revokes both on change', async () => {
  const sales = { ...demoLineage('wwi-sales')!, synthetic: false };
  lineage.mockImplementation(async (_actor, _scope, id) =>
    id === sales.modelId ? sales : snapshot,
  );
  const single = await issue();
  expect((await read(single.secret, compare)).statusCode).toBe(400);
  expect((await read(single.secret, { tool: 'list_measures', arguments: {} })).statusCode).toBe(
    400,
  );
  expect(
    (await post('/grants', { ...pair, reviewId: await preview(), confirmed: true })).statusCode,
  ).toBe(409);
  expect(
    (await post('/preview', { ...target, comparisonModelId: target.modelId })).statusCode,
  ).toBe(403);
  const reviewed = await post('/preview', { ...pair, tool: compare.tool });
  expect(reviewed.json().result).toMatchObject({
    definitionMatch: 'DIFFERENT',
    primaryOnlyInputs: ['Rebates'],
    numericalVariance: 'NOT_EVALUATED',
  });
  const payload = { ...pair, reviewId: reviewed.json().reviewId, confirmed: true };
  const { grant, secret } = (await post('/grants', payload)).json<{
    grant: typeof pair;
    secret: string;
  }>();
  expect(grant).toMatchObject(pair);
  expect((await read(secret, compare)).json().result).toMatchObject({
    peer: { model: { id: 'wwi-sales' } },
  });
  sales.checksum = 'new';
  expect((await read(secret)).statusCode).toBe(403);
  expect((await post('/grants', payload)).statusCode).toBe(409);
  sales.scopeId = 'elsewhere';
  expect((await post('/preview', pair)).statusCode).toBe(403);
});
it('keeps demo grants separate from real access, returns governance uncertainty and rejects foreign pairs', async () => {
  await app.close();
  app = setup(true);
  actor = { ...actor, mode: 'development', tenantId: 'synthetic-tenant' };
  expect((await post('/preview', { ...target, tool: compare.tool })).statusCode).toBe(403);
  expect(
    (await post('/preview', { ...pair, comparisonModelId: 'outside', tool: compare.tool }))
      .statusCode,
  ).toBe(403);
  expect((await post('/preview', { ...pair, tool: compare.tool })).json().result).toMatchObject({
    definitionMatch: 'DIFFERENT',
  });
  const governance = await post('/preview', { ...target, tool: 'mg_get_governance_evidence' });
  expect(governance.json().result.governance).toMatchObject({
    approvalIds: [],
    validation: 'UNKNOWN',
  });
  expect(
    (await post('/preview', { ...target, tool: 'mg_detect_definition_drift' })).json().result
      .status,
  ).toBe('BASELINE_REQUIRED');
  expect(lineage).not.toHaveBeenCalled();
});

it('rechecks the reviewed grant after loading historical evidence', async () => {
  const { grant, secret } = await issue();
  const drift = {
    tool: 'mg_detect_definition_drift',
    arguments: { measureId: compare.arguments.measureId },
  };
  const previous = { ...snapshot, observedAt: '2026-01-04T00:00:00Z', checksum: 'old' };
  previousLineage.mockResolvedValueOnce(previous);
  expect((await read(secret, drift)).json().result).toMatchObject({
    status: 'UNCHANGED',
    baseline: { snapshotId: 'old' },
  });
  let finish!: (model: ModelLineage) => void;
  previousLineage.mockImplementationOnce(
    () =>
      new Promise<ModelLineage>((resolve) => {
        finish = resolve;
      }),
  );
  const pending = read(secret, drift).then((res) => res.statusCode);
  await vi.waitFor(() => expect(finish).toBeDefined());
  expect((await revoke(grant.id)).statusCode).toBe(204);
  finish(previous);
  expect(await pending).toBe(403);
});
