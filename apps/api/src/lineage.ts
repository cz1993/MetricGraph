import type { FastifyInstance } from 'fastify';
import { demoLineage, demoLineageModels, wwiData, wwiModels } from '@metricgraph/test-fixtures';
import { demoAccess } from './kpi-evidence.js';
import type { ApplicationState } from './state.js';

export function registerLineage(app: FastifyInstance, state: ApplicationState) {
  // This sample is independent of all tenant scans. Never expose it as live data.
  app.get('/api/v1/demo/wwi', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    if (state.runtime || state.workflowMode !== 'inline-demo' || !demoAccess(request.actor))
      return reply
        .code(404)
        .send({ error: 'NOT_FOUND', message: 'The WWI sample is only available in demo mode.' });
    return { ...wwiData, observedAt: wwiModels[0]!.observedAt };
  });
  const scope = { type: 'string', minLength: 1, maxLength: 256 };
  app.get<{ Querystring: { scopeId?: string } }>(
    '/api/v1/lineage',
    {
      schema: {
        tags: ['Graph'],
        summary: 'List scanned models by authorized scope',
        querystring: { type: 'object', properties: { scopeId: scope } },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const { scopeId } = request.query;
      const items = state.runtime
        ? await state.runtime.lineageModels(request.actor, scopeId)
        : state.workflowMode === 'inline-demo' && demoAccess(request.actor, scopeId)
          ? demoLineageModels()
          : [];
      return { items };
    },
  );
  app.get<{ Params: { modelId: string }; Querystring: { scopeId: string } }>(
    '/api/v1/lineage/:modelId',
    {
      schema: {
        tags: ['Graph'],
        summary: 'Read one source, model and visual snapshot for ontology review',
        querystring: { type: 'object', required: ['scopeId'], properties: { scopeId: scope } },
        params: { type: 'object', properties: { modelId: scope }, required: ['modelId'] },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const { modelId } = request.params;
      const { scopeId } = request.query;
      const data = state.runtime
        ? await state.runtime.lineage(request.actor, scopeId, modelId)
        : state.workflowMode === 'inline-demo' && demoAccess(request.actor, scopeId)
          ? demoLineage(modelId)
          : null;
      if (!data)
        return reply
          .code(404)
          .send({ error: 'NOT_FOUND', message: 'No scanned model is available in this scope.' });
      return data;
    },
  );
}
