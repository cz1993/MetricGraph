import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { demoLineage, wwiRegistry } from '@metricgraph/test-fixtures';
import { mcpRequiresPair, type McpTool, type ModelLineage } from '@metricgraph/contracts';
import { demoAccess } from './kpi-evidence.js';
import type { Actor } from './auth.js';
import type { ApplicationState } from './state.js';
import {
  readMetadata,
  toolNames,
  governanceEvidence,
  previewArguments,
  validateArguments,
  type EvidenceContext,
} from '../../../tools/mcp/read.js';

const id = z.string().min(1).max(256);
const target = z.strictObject({ scopeId: id, modelId: id, comparisonModelId: id.optional() });
const issue = target.extend({ reviewId: id, confirmed: z.literal(true) });
const preview = target.extend({ tool: z.enum(toolNames).default('mg_trace_business_lineage') });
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
  comparisonModelId?: string;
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
const publicGrant = ({
  id,
  scopeId,
  modelId,
  comparisonModelId,
  expiresAt,
  reads,
  lastReadAt,
  lastTool,
}: Grant) => ({
  id,
  scopeId,
  modelId,
  comparisonModelId,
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
  type Selection = z.infer<typeof target>;
  type Pair = { model: ModelLineage; comparison?: ModelLineage };
  const stamp = (m: ModelLineage) => [
    m.scopeId,
    m.workspaceId,
    m.modelId,
    m.observedAt,
    m.checksum,
  ];
  const review = ({ model, comparison }: Pair, actor: Grant['actor']) =>
    createHmac('sha256', reviewKey)
      .update(
        JSON.stringify([
          actor.tenantId,
          actor.id,
          stamp(model),
          comparison ? stamp(comparison) : null,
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
  async function load(
    actor: Grant['actor'],
    { scopeId, modelId, comparisonModelId }: Selection,
    sample = false,
  ): Promise<Pair | null> {
    if (comparisonModelId === modelId) return null;
    if (sample) {
      if (
        scopeId !== 'scope-enterprise-demo' ||
        (modelId !== 'wwi-finance' && modelId !== 'wwi-sales') ||
        (comparisonModelId && (modelId !== 'wwi-finance' || comparisonModelId !== 'wwi-sales'))
      )
        return null;
      return {
        model: demoLineage(modelId)!,
        ...(comparisonModelId ? { comparison: demoLineage(comparisonModelId)! } : {}),
      };
    }
    const [model, comparison] = await Promise.all([
      state.runtime!.lineage(actor, scopeId, modelId),
      comparisonModelId ? state.runtime!.lineage(actor, scopeId, comparisonModelId) : null,
    ]);
    if (
      !current(model, { scopeId, modelId }) ||
      (comparisonModelId &&
        (!current(comparison, { scopeId, modelId: comparisonModelId }) ||
          !comparison.measures.some((m) => !m.hidden)))
    )
      return null;
    return { model, ...(comparison ? { comparison } : {}) };
  }
  async function execute(
    actor: Grant['actor'],
    pair: Pair,
    tool: McpTool,
    args: Record<string, unknown>,
    sample = false,
  ) {
    const input = validateArguments(tool, args);
    const { model, comparison } = pair;
    const context: EvidenceContext = comparison ? { comparison } : {};
    if (tool === 'mg_get_governance_evidence') {
      const measureId = String(input.measureId);
      if (sample)
        context.governance = governanceEvidence(model, measureId, {
          ...wwiRegistry,
          bindingReviews: [],
        });
      else {
        const packet = await state.runtime!.modelEvidence(actor, model.modelId, model.scopeId);
        if (
          !packet ||
          packet.model.id !== model.modelId ||
          packet.model.workspaceId !== model.workspaceId
        )
          throw new Error('Missing governance evidence');
        context.governance = governanceEvidence(
          model,
          measureId,
          packet.registry,
          packet.model.metadataChecksum ?? undefined,
        );
      }
    }
    if (tool === 'mg_detect_definition_drift' && !sample) {
      const baseline = await state.runtime!.previousLineage(actor, model);
      if (baseline) context.baseline = baseline;
    }
    // Recheck the pinned snapshots after the independent evidence lookup.
    if (
      !sample &&
      (tool === 'mg_get_governance_evidence' || tool === 'mg_detect_definition_drift')
    ) {
      const verified = await load(actor, {
        scopeId: model.scopeId,
        modelId: model.modelId,
        comparisonModelId: comparison?.modelId,
      });
      if (!verified || review(verified, actor) !== review(pair, actor))
        throw new Error('Evidence changed');
    }
    return readMetadata(model, tool, input, context);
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
    const { modelId, comparisonModelId, tool } = selected.data;
    const sample = demo(request.actor);
    const pair =
      sample || mayIssue(request) ? await load(request.actor, selected.data, sample) : null;
    if (!pair || (sample && Boolean(comparisonModelId) !== mcpRequiresPair(tool)))
      return reply.code(403).send({ message: 'A current authorized model is required.' });
    const { model, comparison } = pair;
    const first = model.measures.find(
      (m) =>
        !m.hidden &&
        (!sample || m.id === modelId + '-net-revenue') &&
        (!mcpRequiresPair(tool) ||
          comparison?.measures.some((peer) => !peer.hidden && peer.name === m.name)),
    );
    if (!first)
      return reply.code(409).send({ message: 'No matching visible measure for this preview.' });
    try {
      const args = previewArguments(model, tool, first.id, comparison);
      const result = await execute(request.actor, pair, tool, args, sample);
      return {
        reviewId: sample ? null : review(pair, request.actor),
        ...(comparison
          ? { comparison: { modelId: comparison.modelId, observedAt: comparison.observedAt } }
          : {}),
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
    const { scopeId, modelId, comparisonModelId, reviewId } = selected.data;
    const pair = await load(request.actor, selected.data);
    if (
      !pair ||
      review(pair, request.actor) !== reviewId ||
      !pair.model.measures.some((m) => !m.hidden)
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
      ...(comparisonModelId ? { comparisonModelId } : {}),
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
    const pair = await load(grant.actor, grant);
    if (
      !pair ||
      review(pair, grant.actor) !== grant.reviewId ||
      grants.get(key) !== grant ||
      grant.expiresAt <= Date.now()
    ) {
      grants.delete(key);
      return deny();
    }
    try {
      const result = await execute(grant.actor, pair, input.data.tool, input.data.arguments);
      if (grants.get(key) !== grant || grant.expiresAt <= Date.now() || !live()) return deny();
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
