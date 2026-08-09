import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { FastifyInstance, FastifyRequest } from 'fastify';

export type ApplicationRole =
  'Viewer' | 'Steward' | 'BusinessOwner' | 'TechnicalReviewer' | 'Approver' | 'Administrator';

export interface Actor {
  id: string;
  name: string;
  roles: ApplicationRole[];
  mode: 'development' | 'entra';
  tenantId: string;
  subjectType: 'USER';
}

declare module 'fastify' {
  interface FastifyRequest {
    actor: Actor;
  }
}

const allDevelopmentRoles: ApplicationRole[] = [
  'Viewer',
  'Steward',
  'BusinessOwner',
  'TechnicalReviewer',
  'Approver',
  'Administrator',
];

function developmentActor(request: FastifyRequest): Actor {
  const requestedRole = request.headers['x-metricgraph-role'];
  const roles =
    typeof requestedRole === 'string' &&
    allDevelopmentRoles.includes(requestedRole as ApplicationRole)
      ? [requestedRole as ApplicationRole]
      : allDevelopmentRoles;
  return {
    id: 'development-user',
    name: 'MetricGraph Local Administrator',
    roles,
    mode: 'development',
    tenantId: 'synthetic-tenant',
    subjectType: 'USER',
  };
}

async function entraActor(request: FastifyRequest): Promise<Actor> {
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith('Bearer ')) throw new Error('A bearer token is required.');
  const tenantId = process.env.AZURE_TENANT_ID;
  const clientId = process.env.METRICGRAPH_ENTRA_API_CLIENT_ID ?? process.env.AZURE_CLIENT_ID;
  if (!tenantId || !clientId) throw new Error('Entra authentication is not configured.');
  const jwks = createRemoteJWKSet(
    new URL(
      `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/discovery/v2.0/keys`,
    ),
  );
  const result = await jwtVerify(authorization.slice('Bearer '.length), jwks, {
    issuer: `https://login.microsoftonline.com/${tenantId}/v2.0`,
    audience: clientId,
  });
  const subject = result.payload.oid ?? result.payload.sub;
  if (typeof subject !== 'string') throw new Error('Token is missing a stable subject identifier.');
  if (result.payload.tid !== tenantId)
    throw new Error('Token tenant does not match configuration.');
  const rawRoles = Array.isArray(result.payload.roles) ? result.payload.roles : [];
  const roles = rawRoles.filter(
    (role): role is ApplicationRole =>
      typeof role === 'string' && allDevelopmentRoles.includes(role as ApplicationRole),
  );
  return {
    id: subject,
    name: typeof result.payload.name === 'string' ? result.payload.name : 'Microsoft Entra user',
    roles,
    mode: 'entra',
    tenantId,
    subjectType: 'USER',
  };
}

export async function registerAuthentication(app: FastifyInstance): Promise<void> {
  app.decorateRequest('actor');
  app.addHook('onRequest', async (request, reply) => {
    if (request.url === '/healthz' || request.url.startsWith('/documentation')) return;
    try {
      request.actor =
        (process.env.METRICGRAPH_AUTH_MODE ?? 'development') === 'development'
          ? developmentActor(request)
          : await entraActor(request);
    } catch {
      await reply.code(401).send({ error: 'UNAUTHENTICATED', message: 'Authentication failed.' });
    }
  });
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
