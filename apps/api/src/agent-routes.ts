import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  agentHarnessManifest,
  normalizeDaxQuery,
  validateDax,
  type AgentContextBundle,
} from '@metricgraph/agent-harness';
import {
  daxPreviewRequestSchema,
  type AgentDraftOutput,
  type DaxPreviewResponse,
  type DaxValidationIssue,
  type ObservedMeasure,
} from '@metricgraph/contracts';
import { requireRole } from './auth.js';
import { createAuditEvent, type ApplicationState } from './state.js';

function setupMetadata() {
  return {
    foundry: {
      recommended: true,
      authMode: 'Microsoft Entra ID or managed identity',
      requiredServerSettings: [
        'METRICGRAPH_AI_ENABLED=true',
        'METRICGRAPH_AI_PROVIDER=MICROSOFT_FOUNDRY',
        'METRICGRAPH_AI_ENDPOINT',
        'METRICGRAPH_AI_MODEL',
        'METRICGRAPH_AI_ALLOWED_HOSTS',
      ],
      credentialSource:
        'DefaultAzureCredential: managed identity, workload federation, service principal, or local Azure CLI identity.',
      tokenScope: 'https://ai.azure.com/.default',
    },
    custom: {
      recommended: false,
      authMode: 'Server-side API key secret',
      requiredServerSettings: [
        'METRICGRAPH_AI_ENABLED=true',
        'METRICGRAPH_AI_PROVIDER=OPENAI_COMPATIBLE',
        'METRICGRAPH_AI_ENDPOINT',
        'METRICGRAPH_AI_MODEL',
        'METRICGRAPH_AI_ALLOWED_HOSTS',
        'METRICGRAPH_AI_API_KEY',
      ],
      credentialSource:
        'Inject METRICGRAPH_AI_API_KEY from Key Vault or an approved deployment secret store. It is never returned to Studio.',
      tokenScope: null,
    },
  };
}

function contextFor(
  state: ApplicationState,
  input: {
    semanticModelId: string;
    sourceMeasureId: string;
    dimensionId?: string | undefined;
  },
  tenantId: string,
): { context: AgentContextBundle; measure: ObservedMeasure } {
  const measure = state.estate.observedMeasures.find(({ id }) => id === input.sourceMeasureId);
  if (!measure || measure.semanticModelId !== input.semanticModelId) {
    const error = new Error('The selected measure is not part of the confirmed semantic model.');
    Object.assign(error, { statusCode: 404, code: 'MEASURE_OUTSIDE_MODEL' });
    throw error;
  }
  const model = state.estate.semanticModels.find(({ id }) => id === input.semanticModelId);
  if (!model) {
    const error = new Error('The selected semantic model is not available in the active scope.');
    Object.assign(error, { statusCode: 404, code: 'MODEL_OUTSIDE_SCOPE' });
    throw error;
  }
  const dimensions = state.estate.observedDimensions.filter(
    ({ semanticModelId }) => semanticModelId === model.id,
  );
  const selectedDimension = input.dimensionId
    ? dimensions.find(({ id }) => id === input.dimensionId)
    : null;
  if (input.dimensionId && !selectedDimension) {
    const error = new Error('The selected dimension is not part of the confirmed semantic model.');
    Object.assign(error, { statusCode: 400, code: 'DIMENSION_OUTSIDE_MODEL' });
    throw error;
  }
  return {
    measure,
    context: {
      tenantId,
      workspaceId: model.workspaceId,
      semanticModelId: model.id,
      semanticModelName: model.name,
      sourceMeasure: {
        id: measure.id,
        tableName: measure.tableName,
        name: measure.name,
        expression: state.agent.profile.dataPolicy === 'METADATA_ONLY' ? '' : measure.expression,
        description: measure.description,
        formatString: measure.formatString,
      },
      allowedMeasures: state.estate.observedMeasures
        .filter(({ semanticModelId }) => semanticModelId === model.id)
        .slice(0, 500)
        .map(({ tableName, name }) => ({ tableName, name })),
      allowedDimensions: dimensions.slice(0, 500).map(({ id, tableName, columnName }) => ({
        id,
        tableName,
        columnName,
      })),
      selectedDimension: selectedDimension
        ? {
            id: selectedDimension.id,
            tableName: selectedDimension.tableName,
            columnName: selectedDimension.columnName,
          }
        : null,
      untrustedEvidence: [model.description, measure.description]
        .filter((value): value is string => Boolean(value))
        .map((value) => value.slice(0, 1_000)),
      sourceSnapshotAt: measure.provenance.lastObservedAt,
    },
  };
}

function syntheticExecution(input: {
  state: ApplicationState;
  dax: string;
  sourceName: string;
  proposedName: string;
  selectedDimension: AgentContextBundle['selectedDimension'];
}) {
  if (input.state.workflowMode !== 'inline-demo') {
    return {
      state: 'NOT_EXECUTED' as const,
      evidenceBoundary: 'CONFIGURATION_ONLY' as const,
      columns: [],
      rows: [],
      resultHash: null,
      expiresAt: null,
    };
  }
  const resultHash = createHash('sha256').update(input.dax).digest('hex');
  const seed = Number.parseInt(resultHash.slice(0, 8), 16);
  const baseline = 850_000 + (seed % 300_000);
  const delta = ((seed % 1801) - 900) / 10_000;
  const proposed = Math.round(baseline * (1 + delta));
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  if (input.selectedDimension) {
    const rows = ['North', 'South', 'East', 'West'].map((member, index) => ({
      [input.selectedDimension!.columnName]: member,
      [input.sourceName]: Math.round(baseline * (0.19 + index * 0.04)),
      [input.proposedName]: Math.round(proposed * (0.19 + index * 0.04)),
    }));
    return {
      state: 'SYNTHETIC_PREVIEW' as const,
      evidenceBoundary: 'SYNTHETIC' as const,
      columns: [
        { name: input.selectedDimension.columnName, dataType: 'STRING' as const },
        { name: input.sourceName, dataType: 'NUMBER' as const },
        { name: input.proposedName, dataType: 'NUMBER' as const },
      ],
      rows,
      resultHash,
      expiresAt,
    };
  }
  return {
    state: 'SYNTHETIC_PREVIEW' as const,
    evidenceBoundary: 'SYNTHETIC' as const,
    columns: [
      { name: 'Definition', dataType: 'STRING' as const },
      { name: 'Illustrative value', dataType: 'NUMBER' as const },
    ],
    rows: [
      { Definition: input.sourceName, 'Illustrative value': baseline },
      { Definition: input.proposedName, 'Illustrative value': proposed },
    ],
    resultHash,
    expiresAt,
  };
}

function validationState(issues: DaxValidationIssue[]): 'PASSED' | 'WARNING' | 'FAILED' {
  if (issues.some(({ severity }) => severity === 'ERROR')) return 'FAILED';
  if (issues.length > 0) return 'WARNING';
  return 'PASSED';
}

export async function registerAgentRoutes(
  app: FastifyInstance,
  state: ApplicationState,
): Promise<void> {
  app.get(
    '/api/v1/agent/configuration',
    { preHandler: requireRole('Viewer', 'Administrator') },
    async () => ({
      provider: state.agent.profile,
      harness: agentHarnessManifest,
      setup: setupMetadata(),
      manualDaxAvailable: true,
      naturalLanguageAvailable: state.agent.profile.state === 'READY',
      evidenceBoundary:
        state.workflowMode === 'inline-demo' ? 'SYNTHETIC_LOCAL' : 'CONFIGURATION_ONLY',
    }),
  );

  app.post(
    '/api/v1/agent/dax/preview',
    {
      preHandler: requireRole('Viewer', 'Steward', 'TechnicalReviewer', 'Administrator'),
    },
    async (request, reply) => {
      const parsed = daxPreviewRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: 'INVALID_INPUT', details: parsed.error.issues });
      }
      if (!parsed.data.confirmedModel) {
        return reply.code(400).send({
          error: 'MODEL_CONFIRMATION_REQUIRED',
          message: 'Confirm the selected semantic model before drafting or previewing DAX.',
        });
      }
      const { context, measure } = contextFor(state, parsed.data, request.actor.tenantId);
      let draft: AgentDraftOutput;
      if (parsed.data.inputMode === 'NATURAL_LANGUAGE') {
        draft = await state.agent.draftDax({ intent: parsed.data.input, context });
      } else {
        const normalized = normalizeDaxQuery({
          dax: parsed.data.input,
          tableName: measure.tableName,
          proposedName: `${measure.name} preview`,
        });
        draft = {
          proposedName: `${measure.name} preview`,
          ...normalized,
          explanation: 'User-supplied DAX retained for governed validation and preview.',
          assumptions: [
            'The selected semantic model and source measure are confirmed by the user.',
          ],
          confidence: 1,
        };
      }
      const allowedMeasures = new Set(context.allowedMeasures.map(({ name }) => name));
      const allowedColumns = new Set(context.allowedDimensions.map(({ columnName }) => columnName));
      const allowedTables = new Set([
        ...context.allowedMeasures.map(({ tableName }) => tableName),
        ...context.allowedDimensions.map(({ tableName }) => tableName),
      ]);
      allowedMeasures.add(draft.proposedName);
      const checkedExpression = validateDax({
        dax: draft.measureExpression,
        allowedMeasures,
        allowedColumns,
        allowedTables,
      });
      const checkedQuery = validateDax({
        dax: draft.daxQuery,
        allowedMeasures,
        allowedColumns,
        allowedTables,
      });
      const issues = [...checkedExpression.issues, ...checkedQuery.issues].filter(
        (issue, index, all) =>
          all.findIndex(
            (candidate) => candidate.code === issue.code && candidate.message === issue.message,
          ) === index,
      );
      const stateValue = validationState(issues);
      const execution =
        stateValue === 'FAILED'
          ? {
              state: 'NOT_EXECUTED' as const,
              evidenceBoundary: 'CONFIGURATION_ONLY' as const,
              columns: [],
              rows: [],
              resultHash: null,
              expiresAt: null,
            }
          : syntheticExecution({
              state,
              dax: draft.daxQuery,
              sourceName: measure.name,
              proposedName: draft.proposedName,
              selectedDimension: context.selectedDimension,
            });
      const response: DaxPreviewResponse = {
        inputMode: parsed.data.inputMode,
        generatedBy: parsed.data.inputMode === 'DAX' ? 'USER' : 'AI_PROVIDER',
        providerKind: state.agent.profile.kind,
        sourceMeasureId: measure.id,
        semanticModelId: measure.semanticModelId,
        ...draft,
        validation: {
          state: stateValue,
          issues,
          referencedObjects: [
            ...new Set([...checkedExpression.referencedObjects, ...checkedQuery.referencedObjects]),
          ].toSorted(),
        },
        execution,
        provenance: {
          contextVersion: agentHarnessManifest.contextVersion,
          instructionVersion: agentHarnessManifest.instructionVersion,
          sourceSnapshotAt: context.sourceSnapshotAt,
          warnings: [
            execution.evidenceBoundary === 'SYNTHETIC'
              ? 'Illustrative synthetic values are not live semantic-model query results.'
              : 'DAX was validated but not executed because no semantic-query runtime is configured.',
            'No production semantic model or report was modified.',
          ],
        },
      };
      await state.repository.saveAuditEvent(
        createAuditEvent({
          actorId: request.actor.id,
          action: 'DAX_PREVIEW_VALIDATED',
          subjectType: 'SEMANTIC_MODEL',
          subjectId: measure.semanticModelId,
          after: {
            inputMode: response.inputMode,
            providerKind: response.providerKind,
            sourceMeasureId: response.sourceMeasureId,
            validationState: response.validation.state,
            resultHash: response.execution.resultHash,
          },
        }),
      );
      return response;
    },
  );
}
