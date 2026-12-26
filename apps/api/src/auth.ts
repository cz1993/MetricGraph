import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { deviceConfiguration, registerDeviceLogin } from './device-login.js';

export type ApplicationRole =
  'Viewer' | 'Steward' | 'BusinessOwner' | 'TechnicalReviewer' | 'Approver' | 'Administrator';

export interface Actor {
  id: string;
  name: string;
  roles: ApplicationRole[];
  mode: 'development' | 'entra';
  tenantId: string;
  subjectType: 'USER';
  accessExpiresAt?: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    actor: Actor;
  }
}

const applicationRoles: ApplicationRole[] = [
  'Viewer',
  'Steward',
  'BusinessOwner',
  'TechnicalReviewer',
  'Approver',
  'Administrator',
];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const configuredId = (value: string | undefined) =>
  value && uuid.test(value) ? value.toLowerCase() : null;

function developmentActor(request: FastifyRequest): Actor {
  const requestedRole = request.headers['x-metricgraph-role'];
  const roles =
    typeof requestedRole === 'string' && applicationRoles.includes(requestedRole as ApplicationRole)
      ? [requestedRole as ApplicationRole]
      : applicationRoles;
  return {
    id: 'development-user',
    name: 'MetricGraph Local Administrator',
    roles,
    mode: 'development',
    tenantId: 'synthetic-tenant',
    subjectType: 'USER',
  };
}

export async function registerAuthentication(app: FastifyInstance, isDemo = false): Promise<void> {
  const configuredMode =
    process.env.METRICGRAPH_AUTH_MODE ??
    (process.env.NODE_ENV === 'production' ? 'entra' : 'development');
  if (!['development', 'entra'].includes(configuredMode)) {
    throw new Error('Unsupported MetricGraph authentication mode.');
  }
  if (configuredMode === 'development' && process.env.NODE_ENV === 'production') {
    throw new Error('Development authentication cannot run in production.');
  }
  const mode = configuredMode as 'development' | 'entra';
  const tenantId = configuredId(process.env.AZURE_TENANT_ID);
  const apiClientId = configuredId(
    process.env.METRICGRAPH_ENTRA_API_CLIENT_ID ?? process.env.AZURE_CLIENT_ID,
  );
  const clientId = configuredId(process.env.METRICGRAPH_ENTRA_STUDIO_CLIENT_ID);
  const scope = apiClientId ? `api://${apiClientId}/access_as_user` : null;
  const issuer = tenantId ? `https://login.microsoftonline.com/${tenantId}/v2.0` : null;
  const jwks = tenantId
    ? createRemoteJWKSet(
        new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`),
      )
    : null;

  async function verifyAccessToken(token: string): Promise<Actor> {
    if (!issuer || !apiClientId || !tenantId || !jwks || token.length > 32_768) {
      throw new Error('Authentication failed.');
    }
    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      audience: apiClientId,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'oid', 'tid', 'scp'],
    });
    if (
      payload.tid !== tenantId ||
      typeof payload.oid !== 'string' ||
      !uuid.test(payload.oid) ||
      payload.ver !== '2.0' ||
      payload.idtyp === 'app' ||
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp) ||
      payload.exp * 1000 <= Date.now() ||
      typeof payload.scp !== 'string' ||
      !payload.scp.split(/\s+/).includes('access_as_user')
    ) {
      throw new Error('Authentication failed.');
    }
    const rawRoles = Array.isArray(payload.roles) ? payload.roles : [];
    return {
      id: payload.oid,
      name: typeof payload.name === 'string' ? payload.name : 'Microsoft Entra user',
      roles: rawRoles.filter(
        (role): role is ApplicationRole =>
          typeof role === 'string' && applicationRoles.includes(role as ApplicationRole),
      ),
      mode: 'entra',
      tenantId,
      subjectType: 'USER',
      accessExpiresAt: payload.exp * 1000,
    };
  }

  const device = deviceConfiguration({ mode, isDemo, tenantId, scope });
  app.decorateRequest('actor');
  app.addHook('onRequest', async (request, reply) => {
    const route = request.routeOptions.url;
    if (route?.startsWith('/api/v1/')) reply.header('Cache-Control', 'private, no-store');
    const publicGet =
      request.method === 'GET' &&
      (route === '/healthz' ||
        route === '/api/v1/auth/options' ||
        route === '/documentation' ||
        route?.startsWith('/documentation/'));
    const publicPost =
      request.method === 'POST' &&
      (route === '/api/v1/mcp/read' ||
        route === '/api/v1/auth/device/start' ||
        route === '/api/v1/auth/device/poll' ||
        route === '/api/v1/auth/device/cancel');
    if (publicGet || publicPost) return;
    try {
      if (mode === 'development') {
        request.actor = developmentActor(request);
      } else {
        const authorization = request.headers.authorization;
        if (!authorization?.startsWith('Bearer ')) throw new Error('Authentication failed.');
        request.actor = await verifyAccessToken(authorization.slice(7));
      }
    } catch {
      await reply.code(401).send({ error: 'UNAUTHENTICATED', message: 'Authentication failed.' });
    }
  });
  app.get('/api/v1/auth/options', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const interactive = mode === 'entra' && !isDemo;
    return {
      mode,
      tenantId: interactive ? tenantId : null,
      clientId: interactive ? clientId : null,
      scope: interactive ? scope : null,
      deviceLogin: device !== null,
    };
  });
  registerDeviceLogin(app, device, { verifyAccessToken });
}

export function requireRole(...permitted: ApplicationRole[]) {
  return async (request: FastifyRequest): Promise<void> => {
    if (!request.actor.roles.some((role) => permitted.includes(role))) {
      const error = new Error('The current user does not have the required MetricGraph role.');
      Object.assign(error, { statusCode: 403, code: 'FORBIDDEN' });
      throw error;
    }
  };
}
