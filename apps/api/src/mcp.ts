import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { demoLineage } from '@metricgraph/test-fixtures';
import type { ModelLineage } from '@metricgraph/contracts';
import { demoAccess } from './kpi-evidence.js';
import type { Actor } from './auth.js';
import type { ApplicationState } from './state.js';
import { readMetadata, toolNames } from '../../../tools/mcp/read.js';

const id = z.string().min(1).max(256);
const target = z.strictObject({ scopeId: id, modelId: id });
const issue = target.extend({ reviewId: id, confirmed: z.literal(true) });
const preview = target.extend({ tool: z.enum(toolNames).default('trace_measure') });
const read = z.strictObject({
  tool: z.enum(toolNames),
  arguments: z.record(z.string(), z.unknown()),
});
const ttl = 15 * 60_000;
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
type Grant = {
  id: string;
  scopeId: string;
  modelId: string;
  reviewId: string;
  actor: { id: string; tenantId: string };
  expiresAt: number;
  reads: number;
  lastReadAt: number | null;
  lastTool: string | null;
};
function owner(g: Grant, actor: Actor) {
  return g.actor.id === actor.id && g.actor.tenantId === actor.tenantId;
}
const publicGrant = ({ id, scopeId, modelId, expiresAt, reads, lastReadAt, lastTool }: Grant) => ({
  id,
  scopeId,
  modelId,
  expiresAt,
  reads,
  lastReadAt,
  lastTool,
});

export function registerMcp(
  app: FastifyInstance,
  state: Pick<ApplicationState, 'workflowMode' | 'runtime'>,
) {
  // A restart revokes every grant. Never persist an Entra assertion or a grant secret.
  const grants = new Map<string, Grant>();
  // Only a preview from this process can authorize this actor and exact snapshot.
  const reviewKey = randomBytes(32);
  const review = (model: ModelLineage, actor: Grant['actor']) =>
    createHmac('sha256', reviewKey)
      .update(
        JSON.stringify([
          actor.tenantId,
          actor.id,
          model.scopeId,
          model.workspaceId,
          model.modelId,
          model.observedAt,
          model.checksum,
        ]),
      )
      .digest('base64url');
  const live = () =>
    process.env.METRICGRAPH_MCP_ENABLED === 'true' &&
    state.workflowMode === 'worker' &&
    !!state.runtime;
  const demo = (actor: Actor) =>
    state.workflowMode === 'inline-demo' && !state.runtime && demoAccess(actor);
  const mayIssue = (request: FastifyRequest) =>
    live() &&
    request.protocol === 'https' &&
    request.actor.mode === 'entra' &&
    request.actor.roles.includes('Administrator');
  function prune() {
    for (const [key, g] of grants) if (g.expiresAt <= Date.now()) grants.delete(key);
  }
  function current(
    model: ModelLineage | undefined | null,
    selection: { scopeId: string; modelId: string },
  ): model is ModelLineage {
    return (
      !!model &&
      !model.stale &&
      !model.synthetic &&
      model.scopeId === selection.scopeId &&
      model.modelId === selection.modelId
    );
  }
  app.addHook('onClose', async () => {
    grants.clear();
  });
  app.get('/api/v1/connections/mcp', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    prune();
    return {
      mode: demo(request.actor) ? 'demo' : mayIssue(request) ? 'live' : 'disabled',
      minutes: ttl / 60_000,
      grants: [...grants.values()].filter((g) => owner(g, request.actor)).map(publicGrant),
    };
  });
  app.post('/api/v1/connections/mcp/preview', { bodyLimit: 4096 }, async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const selected = preview.safeParse(request.body);
    if (!selected.success) return reply.code(400).send({ message: 'Select a scope and a model.' });
    const { scopeId, modelId } = selected.data;
    const sample =
      demo(request.actor) &&
      scopeId === 'scope-enterprise-demo' &&
      (modelId === 'wwi-finance' || modelId === 'wwi-sales');
    const model = sample
      ? demoLineage(modelId)
      : mayIssue(request)
        ? await state.runtime!.lineage(request.actor, scopeId, modelId)
        : null;
    if (!model || (!sample && !current(model, selected.data)))
      return reply.code(403).send({ message: 'A current authorized model is required.' });
    const first = model.measures.find(
      (m) => !m.hidden && (!sample || m.id === modelId + '-net-revenue'),
    );
    if (!first) return reply.code(409).send({ message: 'This model has no visible measures.' });
    try {
      const { tool } = selected.data;
      const result = readMetadata(
        model,
        tool,
        tool === 'list_measures' ? {} : { measureId: first.id },
      );
      return {
        reviewId: sample ? null : review(model, request.actor),
        tool,
        measure: first.name,
        observedAt: model.observedAt,
        result,
      };
    } catch {
      return reply
        .code(409)
        .send({ message: 'This snapshot cannot be shared. Check the model coverage.' });
    }
  });
  app.post('/api/v1/connections/mcp/grants', { bodyLimit: 4096 }, async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const selected = issue.safeParse(request.body);
    if (!mayIssue(request) || !selected.success)
      return reply.code(403).send({ message: 'Access must be enabled, reviewed and confirmed.' });
    const { scopeId, modelId, reviewId } = selected.data;
    const model = await state.runtime!.lineage(request.actor, scopeId, modelId);
    if (
      !current(model, selected.data) ||
      review(model, request.actor) !== reviewId ||
      !model.measures.some((m) => !m.hidden)
    )
      return reply
        .code(409)
        .send({ message: 'The reviewed model changed or is unavailable. Review access again.' });
    prune();
    const expiresAt = Math.min(Date.now() + ttl, request.actor.accessExpiresAt ?? 0);
    if (expiresAt <= Date.now())
      return reply.code(401).send({ message: 'Sign in again before granting access.' });
    if (
      grants.size >= 256 ||
      [...grants.values()].filter((g) => owner(g, request.actor)).length >= 4
    )
      return reply
        .code(429)
        .send({ message: 'Revoke an existing grant or wait for it to expire.' });
    const secret = randomBytes(32).toString('base64url');
    const grant: Grant = {
      id: randomUUID(),
      scopeId,
      modelId,
      reviewId,
      actor: { id: request.actor.id, tenantId: request.actor.tenantId },
      expiresAt,
      reads: 0,
      lastReadAt: null,
      lastTool: null,
    };
    grants.set(digest(secret), grant);
    request.log.info({ grantId: grant.id, expiresAt }, 'MCP grant created');
    return reply.code(201).send({ grant: publicGrant(grant), secret });
  });
  app.delete<{ Params: { id: string } }>(
    '/api/v1/connections/mcp/grants/:id',
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      for (const [key, g] of grants)
        if (g.id === request.params.id && owner(g, request.actor)) {
          grants.delete(key);
          request.log.info({ grantId: g.id }, 'MCP grant revoked');
          return reply.code(204).send();
        }
      return reply.code(404).send({ message: 'Grant not found.' });
    },
  );
  // The stdio bridge has a separate credential, accepted ONLY on this route.
  app.post('/api/v1/mcp/read', { bodyLimit: 4096 }, async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const deny = () => reply.code(403).send({ message: 'MCP access is unavailable.' });
    const raw = request.headers['x-metricgraph-mcp-grant'];
    if (
      !live() ||
      request.protocol !== 'https' ||
      typeof raw !== 'string' ||
      !/^[-_a-zA-Z0-9]{43}$/.test(raw)
    )
      return deny();
    prune();
    const key = digest(raw),
      grant = grants.get(key);
    if (!grant) return deny();
    const input = read.safeParse(request.body);
    if (!input.success) return reply.code(400).send({ message: 'Unsupported metadata request.' });
    const model = await state.runtime!.lineage(grant.actor, grant.scopeId, grant.modelId);
    if (
      !current(model, grant) ||
      review(model, grant.actor) !== grant.reviewId ||
      grants.get(key) !== grant ||
      grant.expiresAt <= Date.now()
    ) {
      grants.delete(key);
      return deny();
    }
    try {
      const result = readMetadata(model, input.data.tool, input.data.arguments);
      grant.reads++;
      grant.lastTool = input.data.tool;
      grant.lastReadAt = Date.now();
      request.log.info({ grantId: grant.id, tool: grant.lastTool }, 'MCP metadata read');
      return { result };
    } catch {
      return reply.code(400).send({ message: 'Unsupported metadata request.' });
    }
  });
}
