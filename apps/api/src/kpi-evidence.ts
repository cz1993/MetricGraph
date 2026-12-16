import { demoEvidence, pilotConcept } from '@metricgraph/test-fixtures';
import { resolveGovernedKpi, unavailableDecision } from '@metricgraph/domain';
import type { KpiContextInput, KpiDecision } from '@metricgraph/contracts';
import type { Actor } from './auth.js';
import type { ApplicationState } from './state.js';

export function demoAccess(actor: Actor, scopeId?: string) {
  return (
    actor.mode === 'development' &&
    actor.tenantId === 'synthetic-tenant' &&
    (!scopeId || scopeId === 'scope-enterprise-demo')
  );
}
export async function modelEvidence(
  state: ApplicationState,
  actor: Actor,
  id: string,
  scopeId?: string,
) {
  if (state.runtime) return state.runtime.modelEvidence(actor, id, scopeId);
  return state.workflowMode === 'inline-demo' && demoAccess(actor, scopeId)
    ? demoEvidence(id)
    : null;
}

export async function catalogRecord(
  state: ApplicationState,
  actor: Actor,
  id: string,
  query: KpiContextInput & { semanticModelId?: string | undefined },
) {
  const { scopeId } = query;
  const modelIds = state.runtime
    ? await state.runtime.kpiModels(actor, id, scopeId)
    : demoModels(state, id);
  if (!modelIds.length) return null;
  const modelId = query.semanticModelId ?? modelIds[0]!;
  if (!modelIds.includes(modelId)) return null;
  const data = await modelEvidence(state, actor, modelId, scopeId);
  if (!data) return null;
  const registry = data.registry;
  const concept = registry.kpiConcepts.find((c) => c.id === id);
  if (!concept) return null;
  const related = (v: { kpiConceptId: string }) => v.kpiConceptId === id;
  const versions = registry.contractVersions
    .filter(related)
    .toSorted((a, b) => b.version - a.version);
  const implementationBindings = registry.implementationBindings.filter((b) =>
    versions.some((v) => v.id === b.contractVersionId),
  );
  const ambiguous = !query.semanticModelId && modelIds.length > 1;
  const decision: KpiDecision = ambiguous
    ? {
        ...unavailableDecision('MODEL_REQUIRED', 'Which semantic model applies?'),
        state: 'CLARIFY',
      }
    : resolveGovernedKpi(
        { ...query, conceptId: id, description: concept.name, semanticModelId: modelId },
        data,
      );
  if (state.runtime && decision.measureId) {
    const view = await state.runtime.graph({
      actor,
      focusNodeId: decision.measureId,
      lens: 'USAGE_IMPACT',
      direction: 'BOTH',
      depth: 3,
      limit: 100,
      ...(scopeId ? { scopeId } : {}),
    });
    if (view && !view.coverage.limitations.some((l) => l.includes('Stale'))) {
      const usage = (view.reportConnections ?? []).filter(
        (link) => link.kind === 'DIRECT' || link.kind === 'DEPENDENCY',
      );
      decision.usage = usage.slice(0, 10);
      if (usage.length > 10) decision.gaps.push('Usage is limited to ten distinct reports.');
      decision.gaps.push(...view.coverage.limitations);
    } else
      decision.gaps.push(
        'Current graph paths are unavailable. Only direct registry observations are shown.',
      );
  }
  if (decision.gaps.length && decision.state === 'RECOMMEND') decision.coverage = 'PARTIAL';
  return {
    concept,
    versions,
    variants: registry.variants.filter(related),
    projections: registry.projections.filter(related),
    contextSlices: registry.contextSlices.filter(related),
    implementationBindings: ambiguous ? [] : implementationBindings,
    relatedMeasures: ambiguous
      ? []
      : data.measures.filter((m) => implementationBindings.some((b) => b.measureId === m.id)),
    modelIds,
    activeResolution: decision,
  };
}
function demoModels(state: ApplicationState, id: string) {
  if (id === pilotConcept.id) return ['model-finance'];
  const versions = new Set(
    state.estate.contractVersions.filter((v) => v.kpiConceptId === id).map((v) => v.id),
  );
  const measures = new Set(
    state.estate.implementationBindings
      .filter((b) => versions.has(b.contractVersionId))
      .map((b) => b.measureId),
  );
  return [
    ...new Set(
      state.estate.observedMeasures.filter((m) => measures.has(m.id)).map((m) => m.semanticModelId),
    ),
  ];
}
