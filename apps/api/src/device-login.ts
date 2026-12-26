import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AuthenticationResult, DeviceCodeRequest } from '@azure/msal-node';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

export interface DeviceConfiguration {
  tenantId: string;
  clientId: string;
  scope: string;
  origin: string;
  secure: boolean;
}
interface DeviceClient {
  acquireTokenByDeviceCode(request: DeviceCodeRequest): Promise<AuthenticationResult | null>;
}
interface Dependencies {
  verifyAccessToken: (token: string) => Promise<unknown>;
  clientFactory?: (configuration: DeviceConfiguration) => Promise<DeviceClient>;
  now?: () => number;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE = /^[A-Za-z0-9_-]{43}$/;
const COOKIE = 'metricgraph_device_browser';
const COOKIE_PATH = '/api/v1/auth/device';
const MAX_DURATION = 10 * 60_000;
const MAX_START_WAIT = 15_000;
const MAX_FLOWS = 128;
const MAX_BROWSER_FLOWS = 2;

export function deviceConfiguration(input: {
  mode: 'development' | 'entra';
  isDemo: boolean;
  tenantId: string | null;
  scope: string | null;
}): DeviceConfiguration | null {
  const clientId = process.env.METRICGRAPH_ENTRA_DEVICE_CLIENT_ID;
  const origin = process.env.METRICGRAPH_STUDIO_ORIGIN;
  if (
    input.mode !== 'entra' ||
    input.isDemo ||
    process.env.METRICGRAPH_DEVICE_LOGIN_ENABLED !== 'true' ||
    !input.tenantId ||
    !input.scope ||
    !clientId ||
    !UUID.test(clientId) ||
    !origin
  )
    return null;
  try {
    const url = new URL(origin);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
    )
      return null;
    return {
      tenantId: input.tenantId,
      scope: input.scope,
      clientId,
      origin,
      secure: url.protocol === 'https:',
    };
  } catch {
    return null;
  }
}

async function createClient(configuration: DeviceConfiguration): Promise<DeviceClient> {
  const { PublicClientApplication } = await import('@azure/msal-node');
  return new PublicClientApplication({
    auth: {
      clientId: configuration.clientId,
      authority: `https://login.microsoftonline.com/${configuration.tenantId}`,
      knownAuthorities: ['login.microsoftonline.com'],
    },
    system: { loggerOptions: { piiLoggingEnabled: false, loggerCallback: () => undefined } },
  });
}
const digest = (value: string) => createHash('sha256').update(value).digest();

interface Flow {
  browser: Buffer;
  deadline: number;
  nextPoll: number;
  interval: number;
  request: DeviceCodeRequest;
  status: 'pending' | 'complete' | 'failed';
  token?: string;
  tokenExpiresAt?: string;
}

function body(request: FastifyRequest, withHandle: boolean): string | null {
  const value = request.body;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const fields = Object.keys(value);
  if (!withHandle) return fields.length === 0 ? '' : null;
  if (fields.length !== 1 || fields[0] !== 'handle') return null;
  const handle = (value as Record<string, unknown>).handle;
  return typeof handle === 'string' && HANDLE.test(handle) ? handle : null;
}
function browserCookie(request: FastifyRequest): string | null {
  const raw = request.headers.cookie;
  if (!raw || raw.length > 4096) return null;
  const values = raw
    .split(';')
    .map((v) => v.trim())
    .filter((v) => v.startsWith(COOKIE + '='));
  if (values.length !== 1) return null;
  const value = values[0]!.slice(COOKIE.length + 1);
  return HANDLE.test(value) ? value : null;
}
function failure(reply: FastifyReply, status = 400) {
  return reply.code(status).send({
    error: 'DEVICE_LOGIN_UNAVAILABLE',
    message: 'Device sign-in could not be completed. Please start again.',
  });
}

export function registerDeviceLogin(
  app: FastifyInstance,
  configuration: DeviceConfiguration | null,
  dependencies: Dependencies,
): void {
  const now = dependencies.now ?? Date.now;
  const flows = new Map<string, Flow>();
  const rates = new Map<string, { count: number; reset: number }>();
  const clientFactory = dependencies.clientFactory ?? createClient;
  const erase = (handle: string) => {
    const flow = flows.get(handle);
    if (flow) {
      flow.request.cancel = true;
      delete flow.token;
      flows.delete(handle);
    }
  };
  const prune = () => {
    for (const [handle, flow] of flows) if (flow.deadline <= now()) erase(handle);
    for (const [ip, rate] of rates) if (rate.reset <= now()) rates.delete(ip);
  };
  const timer = setInterval(prune, 10_000);
  timer.unref();
  app.addHook('onClose', async () => {
    clearInterval(timer);
    for (const handle of flows.keys()) erase(handle);
    rates.clear();
  });
  function allowed(request: FastifyRequest, reply: FastifyReply): boolean {
    reply.header('Cache-Control', 'no-store');
    reply.header('Pragma', 'no-cache');
    if (!configuration) {
      void failure(reply, 404);
      return false;
    }
    if (
      request.headers.origin !== configuration.origin ||
      (configuration.secure && request.protocol !== 'https') ||
      (!configuration.secure && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.ip))
    ) {
      void failure(reply, 403);
      return false;
    }
    prune();
    return true;
  }
  function current(request: FastifyRequest): { handle: string; flow: Flow } | null {
    const handle = body(request, true);
    const cookie = browserCookie(request);
    const flow = handle ? flows.get(handle) : undefined;
    if (!handle || !cookie || !flow || !timingSafeEqual(flow.browser, digest(cookie))) return null;
    return { handle, flow };
  }
  app.post('/api/v1/auth/device/start', { bodyLimit: 1024 }, async (request, reply) => {
    if (!allowed(request, reply)) return;
    if (body(request, false) === null || !configuration) return failure(reply);
    const rateKey = digest(request.ip).toString('hex');
    let rate = rates.get(rateKey);
    if (!rate) {
      if (rates.size >= 256) return failure(reply, 429);
      rate = { count: 0, reset: now() + 60_000 };
      rates.set(rateKey, rate);
    }
    if (++rate.count > 3 || flows.size >= MAX_FLOWS) return failure(reply, 429);
    const cookie = browserCookie(request) ?? randomBytes(32).toString('base64url');
    const browser = digest(cookie);
    if (
      [...flows.values()].filter((flow) => timingSafeEqual(flow.browser, browser)).length >=
      MAX_BROWSER_FLOWS
    )
      return failure(reply, 429);
    const handle = randomBytes(32).toString('base64url');
    const flow: Flow = {
      browser,
      deadline: now() + MAX_START_WAIT,
      nextPoll: 0,
      interval: 5,
      request: {
        scopes: [configuration.scope],
        timeout: MAX_DURATION / 1000,
        deviceCodeCallback: () => undefined,
      },
      status: 'pending',
    };
    flows.set(handle, flow);
    let waitTimer: ReturnType<typeof setTimeout> | undefined;
    const code = new Promise<{
      userCode: string;
      verificationUri: string;
      expiresAt: string;
      intervalSeconds: number;
    }>((resolve, reject) => {
      waitTimer = setTimeout(
        () => reject(new Error('Device sign-in unavailable.')),
        MAX_START_WAIT,
      );
      waitTimer.unref();
      flow.request.deviceCodeCallback = (response) => {
        try {
          const uri = new URL(response.verificationUri);
          if (
            uri.protocol !== 'https:' ||
            uri.origin !== 'https://microsoft.com' ||
            uri.pathname !== '/devicelogin' ||
            uri.search ||
            uri.hash ||
            uri.username ||
            uri.password ||
            !/^[A-Z0-9-]{4,32}$/.test(response.userCode) ||
            !Number.isFinite(response.expiresIn) ||
            response.expiresIn <= 0 ||
            !Number.isFinite(response.interval) ||
            response.interval < 1 ||
            response.interval > 60 ||
            flows.get(handle) !== flow
          )
            throw new Error('Invalid device response.');
          flow.interval = Math.max(5, response.interval);
          flow.deadline = now() + Math.min(MAX_DURATION, response.expiresIn * 1000);
          resolve({
            userCode: response.userCode,
            verificationUri: uri.href,
            expiresAt: new Date(flow.deadline).toISOString(),
            intervalSeconds: flow.interval,
          });
        } catch {
          reject(new Error('Device sign-in unavailable.'));
        }
      };
      void (async () => {
        try {
          const client = await clientFactory(configuration);
          if (flows.get(handle) !== flow) return;
          const result = await client.acquireTokenByDeviceCode(flow.request);
          if (
            !result ||
            !result.accessToken ||
            !result.expiresOn ||
            result.accessToken.length > 32_768 ||
            result.tenantId !== configuration.tenantId ||
            !result.scopes.includes(configuration.scope) ||
            result.expiresOn.getTime() <= now()
          ) {
            throw new Error('Device sign-in unavailable.');
          }
          await dependencies.verifyAccessToken(result.accessToken);
          if (flows.get(handle) === flow && flow.deadline > now()) {
            flow.status = 'complete';
            flow.token = result.accessToken;
            flow.tokenExpiresAt = result.expiresOn.toISOString();
          }
        } catch {
          flow.status = 'failed';
          delete flow.token;
          reject(new Error('Device sign-in unavailable.'));
        }
      })();
    });
    try {
      const details = await code;
      reply.header(
        'Set-Cookie',
        `${COOKIE}=${cookie}; HttpOnly; SameSite=Strict; Path=${COOKIE_PATH}; Max-Age=600${configuration.secure ? '; Secure' : ''}`,
      );
      return { handle, ...details };
    } catch {
      erase(handle);
      return failure(reply);
    } finally {
      if (waitTimer) clearTimeout(waitTimer);
    }
  });
  app.post('/api/v1/auth/device/poll', { bodyLimit: 1024 }, async (request, reply) => {
    if (!allowed(request, reply)) return;
    const item = current(request);
    if (!item) return failure(reply);
    const { flow, handle } = item;
    if (flow.status === 'failed') {
      erase(handle);
      return failure(reply);
    }
    if (flow.nextPoll > now()) return failure(reply, 429);
    flow.nextPoll = now() + flow.interval * 1000;
    if (flow.status === 'complete' && flow.token && flow.tokenExpiresAt) {
      const response = {
        status: 'complete' as const,
        accessToken: flow.token,
        expiresAt: flow.tokenExpiresAt,
      };
      erase(handle);
      if (Date.parse(response.expiresAt) <= now()) return failure(reply);
      return response;
    }
    return { status: 'pending' };
  });
  app.post('/api/v1/auth/device/cancel', { bodyLimit: 1024 }, async (request, reply) => {
    if (!allowed(request, reply)) return;
    const item = current(request);
    if (!item) return failure(reply);
    erase(item.handle);
    return { success: true };
  });
}
