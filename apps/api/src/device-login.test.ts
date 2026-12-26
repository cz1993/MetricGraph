import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import type { AuthenticationResult, DeviceCodeRequest } from '@azure/msal-node';
import { deviceConfiguration, registerDeviceLogin } from './device-login.js';
import type { DeviceConfiguration } from './device-login.js';

const TENANT = '11111111-1111-4111-8111-111111111111';
const CLIENT = '22222222-2222-4222-8222-222222222222';
const SCOPE = `api://${CLIENT}/access_as_user`;
const ORIGIN = 'http://localhost:4311';
const CONFIGURATION: DeviceConfiguration = {
  tenantId: TENANT,
  clientId: CLIENT,
  scope: SCOPE,
  origin: ORIGIN,
  secure: false,
};
const CODE = {
  userCode: 'ABCD-EFGH',
  deviceCode: 'private-device-code',
  verificationUri: 'https://microsoft.com/devicelogin',
  expiresIn: 600,
  interval: 5,
  message: 'Private provider message',
};
let app: FastifyInstance | undefined;
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function result(patch: Partial<AuthenticationResult> = {}): AuthenticationResult {
  return {
    authority: `https://login.microsoftonline.com/${TENANT}`,
    uniqueId: 'user',
    tenantId: TENANT,
    scopes: [SCOPE],
    account: null,
    idToken: 'private-id-token',
    idTokenClaims: {},
    accessToken: 'api-access-token',
    fromCache: false,
    expiresOn: new Date(Date.now() + 3600_000),
    tokenType: 'Bearer',
    correlationId: 'correlation',
    ...patch,
  };
}
async function setup(
  options: {
    configuration?: DeviceConfiguration | null;
    code?: typeof CODE | null;
    verify?: () => Promise<void>;
    factoryFailure?: boolean;
  } = {},
) {
  let clock = Date.now();
  const requests: DeviceCodeRequest[] = [];
  const resolvers: Array<{
    resolve(value: AuthenticationResult | null): void;
    reject(error: Error): void;
  }> = [];
  const verify = vi.fn(options.verify ?? (async () => undefined));
  const factory = vi.fn(async () => {
    if (options.factoryFailure) throw new Error('PRIVATE TENANT ERROR with secret');
    return {
      acquireTokenByDeviceCode: (request: DeviceCodeRequest) => {
        requests.push(request);
        if (options.code !== null) request.deviceCodeCallback(options.code ?? CODE);
        return new Promise<AuthenticationResult | null>((resolve, reject) =>
          resolvers.push({ resolve, reject }),
        );
      },
    };
  });
  app = Fastify({ trustProxy: true });
  registerDeviceLogin(
    app,
    'configuration' in options ? (options.configuration ?? null) : CONFIGURATION,
    { verifyAccessToken: verify, clientFactory: factory, now: () => clock },
  );
  await app.ready();
  const api = app;
  const post = (
    path: string,
    payload: unknown,
    cookie?: string,
    headers: Record<string, string> = {},
  ) =>
    api.inject({
      method: 'POST',
      url: '/api/v1/auth/device/' + path,
      payload: JSON.stringify(payload),
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
    });
  return {
    api,
    requests,
    resolvers,
    verify,
    factory,
    post,
    advance: (milliseconds: number) => {
      clock += milliseconds;
    },
  };
}
function cookie(response: { headers: { 'set-cookie'?: string | string[] | undefined } }): string {
  const value = response.headers['set-cookie'];
  return (Array.isArray(value) ? value[0]! : value!).split(';')[0]!;
}

test('device configuration requires explicit enterprise opt-in and a safe fixed origin', () => {
  vi.stubEnv('METRICGRAPH_DEVICE_LOGIN_ENABLED', 'true');
  vi.stubEnv('METRICGRAPH_ENTRA_DEVICE_CLIENT_ID', CLIENT);
  vi.stubEnv('METRICGRAPH_STUDIO_ORIGIN', ORIGIN);
  const input = { mode: 'entra' as const, isDemo: false, tenantId: TENANT, scope: SCOPE };
  expect(deviceConfiguration(input)).toEqual(CONFIGURATION);
  expect(deviceConfiguration({ ...input, mode: 'development' })).toBeNull();
  expect(deviceConfiguration({ ...input, isDemo: true })).toBeNull();
  expect(deviceConfiguration({ ...input, tenantId: null })).toBeNull();
  vi.stubEnv('METRICGRAPH_DEVICE_LOGIN_ENABLED', 'false');
  expect(deviceConfiguration(input)).toBeNull();
  vi.stubEnv('METRICGRAPH_DEVICE_LOGIN_ENABLED', 'true');
  for (const origin of [
    'http://example.com',
    'http://localhost.attacker.test',
    'https://trusted.test/path',
    'https://user:password@trusted.test',
    'invalid',
  ]) {
    vi.stubEnv('METRICGRAPH_STUDIO_ORIGIN', origin);
    expect(deviceConfiguration(input)).toBeNull();
  }
  vi.stubEnv('METRICGRAPH_STUDIO_ORIGIN', 'https://studio.example.com');
  expect(deviceConfiguration(input)?.secure).toBe(true);
});

test('pending flow returns one validated API token to its initiating browser and cannot replay', async () => {
  const h = await setup();
  const start = await h.post('start', {});
  expect(start.statusCode).toBe(200);
  const details = start.json<{
    handle: string;
    userCode: string;
    verificationUri: string;
    expiresAt: string;
    intervalSeconds: number;
  }>();
  expect(details).toEqual({
    handle: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    userCode: CODE.userCode,
    verificationUri: CODE.verificationUri,
    expiresAt: expect.any(String),
    intervalSeconds: 5,
  });
  expect(start.headers['cache-control']).toBe('no-store');
  expect(start.headers['set-cookie']).toContain(
    'HttpOnly; SameSite=Strict; Path=/api/v1/auth/device',
  );
  expect(start.body).not.toMatch(/private-device-code|Private provider message|api-access-token/);
  const binding = cookie(start);
  expect((await h.post('poll', { handle: details.handle }, binding)).json()).toEqual({
    status: 'pending',
  });
  expect((await h.post('poll', { handle: details.handle }, binding)).statusCode).toBe(429);
  h.resolvers[0]!.resolve(result());
  await tick();
  h.advance(5000);
  const complete = await h.post('poll', { handle: details.handle }, binding);
  expect(complete.json()).toEqual({
    status: 'complete',
    accessToken: 'api-access-token',
    expiresAt: expect.any(String),
  });
  expect(h.verify).toHaveBeenCalledExactlyOnceWith('api-access-token');
  expect(h.requests[0]!.scopes).toEqual([SCOPE]);
  expect(h.requests[0]!.cancel).toBe(true);
  expect((await h.post('poll', { handle: details.handle }, binding)).statusCode).toBe(400);
});

test('origin and browser binding protect polls and cancellation', async () => {
  const h = await setup();
  const start = await h.post('start', {});
  const details = { handle: start.json<{ handle: string }>().handle };
  const binding = cookie(start);
  expect((await h.post('poll', details)).statusCode).toBe(400);
  expect(
    (await h.post('poll', details, 'metricgraph_device_browser=' + 'A'.repeat(43))).statusCode,
  ).toBe(400);
  expect(
    (await h.post('cancel', details, binding, { origin: 'http://attacker.example' })).statusCode,
  ).toBe(403);
  expect((await h.post('poll', details, binding, { origin: '' })).statusCode).toBe(403);
  expect((await h.post('cancel', details, binding)).json()).toEqual({ success: true });
  expect(h.requests[0]!.cancel).toBe(true);
  h.resolvers[0]!.resolve(result());
  await tick();
  expect((await h.post('poll', details, binding)).statusCode).toBe(400);
});

test.each([
  ['wrong tenant', { tenantId: CLIENT }],
  ['wrong scope', { scopes: ['User.Read'] }],
  ['missing expiry', { expiresOn: null }],
  ['expired access token', { expiresOn: new Date(1) }],
  ['oversized token', { accessToken: 'x'.repeat(32769) }],
])('rejects %s without returning token material', async (_name, patch) => {
  const h = await setup();
  const start = await h.post('start', {});
  h.resolvers[0]!.resolve(result(patch));
  await tick();
  const poll = await h.post('poll', { handle: start.json().handle }, cookie(start));
  expect(poll.statusCode).toBe(400);
  expect(poll.body).not.toContain('api-access-token');
  expect(h.verify).not.toHaveBeenCalled();
});

test('cryptographic validation failure and provider denial remain generic', async () => {
  const h = await setup({
    verify: async () => {
      throw new Error('PRIVATE JWT ERROR');
    },
  });
  const first = await h.post('start', {});
  h.resolvers[0]!.resolve(result());
  await tick();
  const response = await h.post('poll', { handle: first.json().handle }, cookie(first));
  expect(response.statusCode).toBe(400);
  expect(response.body).not.toMatch(/PRIVATE|api-access-token|private-id-token/);
  const second = await h.post('start', {}, cookie(first));
  h.resolvers[1]!.reject(new Error('PRIVATE DENIAL ERROR'));
  await tick();
  expect((await h.post('poll', { handle: second.json().handle }, cookie(second))).body).toBe(
    response.body,
  );
});

test('expired flows cancel MSAL and reject late results', async () => {
  const h = await setup({ code: { ...CODE, expiresIn: 1 } });
  const start = await h.post('start', {});
  h.advance(1001);
  expect((await h.post('poll', { handle: start.json().handle }, cookie(start))).statusCode).toBe(
    400,
  );
  expect(h.requests[0]!.cancel).toBe(true);
  h.resolvers[0]!.resolve(result());
  await tick();
  expect((await h.post('poll', { handle: start.json().handle }, cookie(start))).statusCode).toBe(
    400,
  );
});

test('disabled flow, excessive starts and extra request fields are rejected', async () => {
  let h = await setup({ configuration: null });
  expect((await h.post('start', {})).statusCode).toBe(404);
  expect(h.factory).not.toHaveBeenCalled();
  await h.api.close();
  h = await setup();
  expect((await h.post('start', { scopes: ['User.Read'] })).statusCode).toBe(400);
  const first = await h.post('start', {});
  const binding = cookie(first);
  expect((await h.post('start', {}, binding)).statusCode).toBe(200);
  expect((await h.post('start', {}, binding)).statusCode).toBe(429);
  expect((await h.post('start', {})).statusCode).toBe(429);
  expect(
    (await h.post('poll', { handle: first.json().handle, scope: SCOPE }, binding)).statusCode,
  ).toBe(400);
  expect((await h.post('start', { oversized: 'x'.repeat(2000) })).statusCode).toBe(413);
});

test('provider error before code issuance never leaks the provider message', async () => {
  const h = await setup({ factoryFailure: true });
  const response = await h.post('start', {});
  expect(response.statusCode).toBe(400);
  expect(response.body).not.toMatch(/PRIVATE|secret|TENANT/);
});

test('verification URL is fixed to Microsoft device login', async () => {
  const h = await setup({
    code: { ...CODE, verificationUri: 'https://attacker.example/devicelogin' },
  });
  const response = await h.post('start', {});
  expect(response.statusCode).toBe(400);
  expect(h.requests[0]!.cancel).toBe(true);
  expect(response.body).not.toContain('attacker.example');
});

test('HTTPS deployment requires HTTPS and marks its cookie Secure', async () => {
  const origin = 'https://studio.example.com';
  const h = await setup({ configuration: { ...CONFIGURATION, origin, secure: true } });
  expect((await h.post('start', {}, undefined, { origin })).statusCode).toBe(403);
  const response = await h.post('start', {}, undefined, { origin, 'x-forwarded-proto': 'https' });
  expect(response.statusCode).toBe(200);
  expect(response.headers['set-cookie']).toContain('; Secure');
});

test('issuance timeout cancels polling and cannot expose a late result', async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  const h = await setup({ code: null });
  const pending = h.post('start', {});
  await tick();
  await vi.advanceTimersByTimeAsync(15001);
  const response = await pending;
  expect(response.statusCode).toBe(400);
  expect(h.requests[0]!.cancel).toBe(true);
  h.resolvers[0]!.resolve(result());
  await tick();
  expect(response.body).not.toMatch(/api-access-token|private-device-code/);
});
