import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { JWK } from 'jose';
import type * as Jose from 'jose';
import { registerAuthentication } from './auth.js';

const state = vi.hoisted((): { jwk: JWK } => ({ jwk: {} }));
vi.mock('jose', async (original) => {
  const jose = await original<typeof Jose>();
  return { ...jose, createRemoteJWKSet: () => jose.createLocalJWKSet({ keys: [state.jwk] }) };
});
const TENANT = '11111111-1111-4111-8111-111111111111';
const API = '22222222-2222-4222-8222-222222222222';
const STUDIO = '33333333-3333-4333-8333-333333333333';
const USER = '44444444-4444-4444-8444-444444444444';
let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
let app: FastifyInstance | undefined;

beforeAll(async () => {
  const keys = await generateKeyPair('RS256');
  privateKey = keys.privateKey;
  state.jwk = { ...(await exportJWK(keys.publicKey)), kid: 'test-key', alg: 'RS256' };
});
beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('METRICGRAPH_AUTH_MODE', 'entra');
  vi.stubEnv('AZURE_TENANT_ID', TENANT);
  vi.stubEnv('METRICGRAPH_ENTRA_API_CLIENT_ID', API);
  vi.stubEnv('METRICGRAPH_ENTRA_STUDIO_CLIENT_ID', STUDIO);
  vi.stubEnv('METRICGRAPH_DEVICE_LOGIN_ENABLED', 'false');
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
});
async function setup(isDemo = false) {
  app = Fastify();
  await registerAuthentication(app, isDemo);
  app.get('/api/v1/session', (request) => ({ actor: request.actor }));
  app.get('/healthz', () => ({ status: 'ok' }));
  app.post('/api/v1/mcp/read', () => ({ separatelyAuthorized: true }));
  app.get('/api/v1/mcp/read', () => ({ secret: 'guarded' }));
  app.post('/api/v1/mcp/read/other', () => ({ secret: 'guarded' }));
  app.get('/documentation-secret', () => ({ secret: 'guarded' }));
  await app.ready();
  return app;
}
async function token(patch: Record<string, unknown> = {}) {
  return new SignJWT({
    tid: TENANT,
    oid: USER,
    sub: 'subject',
    name: 'Test User',
    ver: '2.0',
    iss: `https://login.microsoftonline.com/${TENANT}/v2.0`,
    aud: API,
    scp: 'access_as_user',
    exp: Math.floor(Date.now() / 1000) + 600,
    roles: ['Viewer', 'Administrator', 'Unknown'],
    ...patch,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .sign(privateKey);
}

test('enterprise options are public while session requires a bearer token', async () => {
  const api = await setup();
  expect((await api.inject('/api/v1/auth/options')).json()).toEqual({
    mode: 'entra',
    tenantId: TENANT,
    clientId: STUDIO,
    scope: `api://${API}/access_as_user`,
    deviceLogin: false,
  });
  expect((await api.inject('/api/v1/session')).statusCode).toBe(401);
  const response = await api.inject({
    url: '/api/v1/session',
    headers: { authorization: `Bearer ${await token()}` },
  });
  expect(response.statusCode).toBe(200);
  expect(response.json().actor).toMatchObject({
    id: USER,
    tenantId: TENANT,
    mode: 'entra',
    subjectType: 'USER',
    roles: ['Viewer', 'Administrator'],
  });
  expect(response.json().actor.accessExpiresAt).toBeGreaterThan(Date.now());
  expect(response.body).not.toContain('Bearer');
});

test.each([
  ['wrong tenant', { tid: STUDIO }],
  ['wrong issuer', { iss: `https://login.microsoftonline.com/${STUDIO}/v2.0` }],
  ['wrong audience', { aud: STUDIO }],
  ['missing oid', { oid: undefined }],
  ['invalid oid', { oid: 'user' }],
  ['ID token', { scp: undefined, nonce: 'id-token-nonce' }],
  ['app-only token', { scp: undefined, idtyp: 'app', roles: ['Administrator'] }],
  ['app identity with scope', { idtyp: 'app' }],
  ['wrong scope', { scp: 'user.read access_as_user_extra' }],
  ['missing expiry', { exp: undefined }],
  ['expired', { exp: 1 }],
  ['unsupported version', { ver: '1.0' }],
])('rejects %s with a generic authentication response', async (_name, claims) => {
  const api = await setup();
  const response = await api.inject({
    url: '/api/v1/session',
    headers: {
      authorization: `Bearer ${await token(claims)}`,
      'x-metricgraph-role': 'Administrator',
    },
  });
  expect(response.statusCode).toBe(401);
  expect(response.json()).toEqual({ error: 'UNAUTHENTICATED', message: 'Authentication failed.' });
});

test('rejects a changed signature through JOSE', async () => {
  const api = await setup();
  const signed = await token();
  const pieces = signed.split('.');
  pieces[2] = (pieces[2]!.startsWith('A') ? 'B' : 'A') + pieces[2]!.slice(1);
  expect(
    (
      await api.inject({
        url: '/api/v1/session',
        headers: { authorization: `Bearer ${pieces.join('.')}` },
      })
    ).statusCode,
  ).toBe(401);
});

test('public exceptions are tied to the exact route and method', async () => {
  const api = await setup();
  expect((await api.inject('/healthz')).statusCode).toBe(200);
  expect((await api.inject({ method: 'POST', url: '/api/v1/mcp/read' })).statusCode).toBe(200);
  expect((await api.inject('/api/v1/mcp/read')).statusCode).toBe(401);
  expect((await api.inject({ method: 'POST', url: '/api/v1/mcp/read/other' })).statusCode).toBe(
    401,
  );
  expect((await api.inject('/documentation-secret')).statusCode).toBe(401);
});

test('development and inline demo options hide every live identity', async () => {
  vi.stubEnv('METRICGRAPH_AUTH_MODE', 'development');
  const api = await setup();
  expect((await api.inject('/api/v1/auth/options')).json()).toEqual({
    mode: 'development',
    tenantId: null,
    clientId: null,
    scope: null,
    deviceLogin: false,
  });
  expect((await api.inject('/api/v1/session')).json().actor.mode).toBe('development');
  await api.close();
  vi.stubEnv('METRICGRAPH_AUTH_MODE', 'entra');
  const demo = await setup(true);
  expect((await demo.inject('/api/v1/auth/options')).json()).toEqual({
    mode: 'entra',
    tenantId: null,
    clientId: null,
    scope: null,
    deviceLogin: false,
  });
});

test('production rejects development authentication', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('METRICGRAPH_AUTH_MODE', 'development');
  app = Fastify();
  await expect(registerAuthentication(app)).rejects.toThrow('cannot run in production');
});

test('missing Entra configuration fails closed', async () => {
  vi.stubEnv('AZURE_TENANT_ID', 'common');
  const api = await setup();
  expect(
    (
      await api.inject({
        url: '/api/v1/session',
        headers: { authorization: `Bearer ${await token()}` },
      })
    ).statusCode,
  ).toBe(401);
});
