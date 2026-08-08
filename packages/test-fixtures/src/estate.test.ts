import { enterpriseFixtureProfile, syntheticEstate } from './estate.js';

describe('enterprise synthetic estate', () => {
  it('meets the deterministic enterprise scale profile', () => {
    expect(syntheticEstate.workspaces).toHaveLength(enterpriseFixtureProfile.workspaces);
    expect(syntheticEstate.semanticModels).toHaveLength(enterpriseFixtureProfile.semanticModels);
    expect(syntheticEstate.reports).toHaveLength(enterpriseFixtureProfile.reports);
    expect(syntheticEstate.observedMeasures).toHaveLength(
      enterpriseFixtureProfile.observedMeasures,
    );
    expect(syntheticEstate.kpiConcepts).toHaveLength(enterpriseFixtureProfile.kpiConcepts);
    expect(syntheticEstate.observedDimensions).toHaveLength(
      enterpriseFixtureProfile.semanticModels * enterpriseFixtureProfile.dimensionsPerModel,
    );
    expect(syntheticEstate.implementationBindings).toHaveLength(
      enterpriseFixtureProfile.kpiConcepts,
    );
    expect(syntheticEstate.sandboxMetrics).toHaveLength(enterpriseFixtureProfile.sandboxMetrics);
  });

  it('covers governance, evidence, usage, and reconciliation regression scenarios', () => {
    const measureStatuses = new Set(
      syntheticEstate.graphNodes
        .filter(({ kind }) => kind === 'ObservedMeasure')
        .map(({ properties }) => properties.status),
    );

    for (const status of [
      'GOVERNED_KPI',
      'KPI_CANDIDATE_MEASURE',
      'CONFLICTING_MEASURE',
      'REPLICATED_MEASURE',
      'PLACEHOLDER_MEASURE',
      'KPI_PROJECTION',
      'HELPER_MEASURE',
      'UNRESOLVED_MEASURE',
    ]) {
      expect(measureStatuses.has(status)).toBe(true);
    }
    expect(
      new Set(syntheticEstate.reports.map(({ provenance }) => provenance.coverageState)),
    ).toEqual(new Set(['COMPLETE', 'PARTIAL', 'UNAVAILABLE']));
    expect(syntheticEstate.reports.some(({ semanticModelId }) => semanticModelId === null)).toBe(
      true,
    );
    expect(
      syntheticEstate.workspaces.filter(({ displayName }) => displayName === 'Regional Sales'),
    ).toHaveLength(2);
    expect(syntheticEstate.variants.some(({ lifecycle }) => lifecycle === 'IN_REVIEW')).toBe(true);
    expect(
      syntheticEstate.sandboxMetrics.some(({ productionConsumptionCount }) =>
        Boolean(productionConsumptionCount),
      ),
    ).toBe(true);
    expect(syntheticEstate.externalEvidenceBoundaries.length).toBeGreaterThan(0);
  });

  it('keeps every generated relationship referentially valid', () => {
    const workspaceIds = new Set(syntheticEstate.workspaces.map(({ workspaceId }) => workspaceId));
    const modelIds = new Set(syntheticEstate.semanticModels.map(({ id }) => id));
    const reportIds = new Set(syntheticEstate.reports.map(({ id }) => id));
    const measureIds = new Set(syntheticEstate.observedMeasures.map(({ id }) => id));
    const dimensionIds = new Set(syntheticEstate.observedDimensions.map(({ id }) => id));
    const graphNodeIds = new Set(syntheticEstate.graphNodes.map(({ id }) => id));

    expect(
      syntheticEstate.semanticModels.every(({ workspaceId }) => workspaceIds.has(workspaceId)),
    ).toBe(true);
    expect(
      syntheticEstate.reports.every(
        ({ workspaceId, semanticModelId }) =>
          workspaceIds.has(workspaceId) &&
          (semanticModelId === null || modelIds.has(semanticModelId)),
      ),
    ).toBe(true);
    expect(
      syntheticEstate.observedMeasures.every(({ semanticModelId }) =>
        modelIds.has(semanticModelId),
      ),
    ).toBe(true);
    expect(
      syntheticEstate.usageObservations.every(
        ({ reportId, measureId }) => reportIds.has(reportId) && measureIds.has(measureId),
      ),
    ).toBe(true);
    expect(
      syntheticEstate.dimensionUsageObservations.every(
        ({ dimensionId, reportId }) => dimensionIds.has(dimensionId) && reportIds.has(reportId),
      ),
    ).toBe(true);
    expect(
      syntheticEstate.graphEdges.every(
        ({ sourceNodeId, targetNodeId }) =>
          graphNodeIds.has(sourceNodeId) && graphNodeIds.has(targetNodeId),
      ),
    ).toBe(true);
  });

  it('is collision-free across high-volume identifiers', () => {
    const collections = [
      syntheticEstate.semanticModels,
      syntheticEstate.reports,
      syntheticEstate.observedMeasures,
      syntheticEstate.kpiConcepts,
      syntheticEstate.graphNodes,
      syntheticEstate.graphEdges,
    ];

    for (const collection of collections) {
      expect(new Set(collection.map(({ id }) => id)).size).toBe(collection.length);
    }
  });
});
