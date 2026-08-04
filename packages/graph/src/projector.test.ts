import { reconcileMeasures } from '@metricgraph/reconciliation';
import { syntheticEstate } from '@metricgraph/test-fixtures';
import { projectRegistryGraph } from './projector.js';

describe('relational graph projector', () => {
  it('rebuilds stable provenance-rich nodes and edges from authoritative records', () => {
    const input = {
      workspaces: syntheticEstate.workspaces,
      semanticModels: syntheticEstate.semanticModels,
      kpiConcepts: syntheticEstate.kpiConcepts,
      contractVersions: syntheticEstate.contractVersions,
      projections: syntheticEstate.projections,
      variants: syntheticEstate.variants,
      contextSlices: syntheticEstate.contextSlices,
      observedMeasures: syntheticEstate.observedMeasures,
      observedDimensions: syntheticEstate.observedDimensions,
      reports: syntheticEstate.reports,
      usageObservations: syntheticEstate.usageObservations,
      implementationBindings: syntheticEstate.implementationBindings,
      reconciliationCases: reconcileMeasures(syntheticEstate.observedMeasures),
      sandboxMetrics: syntheticEstate.sandboxMetrics,
    };
    const first = projectRegistryGraph(input, 7);
    const rebuilt = projectRegistryGraph(input, 8);
    expect(first.nodes.length).toBeGreaterThan(40);
    expect(first.edges.length).toBeGreaterThan(20);
    expect(first.nodes.map(({ layout }) => layout)).toEqual(
      rebuilt.nodes.map(({ layout }) => layout),
    );
    expect(first.nodes.every(({ projectionCheckpoint }) => projectionCheckpoint === 7)).toBe(true);
    expect(rebuilt.edges.every(({ projectionCheckpoint }) => projectionCheckpoint === 8)).toBe(
      true,
    );
    expect(first.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'HAS_VERSION' }),
        expect.objectContaining({ type: 'IN_WORKSPACE' }),
        expect.objectContaining({ type: 'DEFINED_IN' }),
        expect.objectContaining({ type: 'BINDS_TO' }),
        expect.objectContaining({ type: 'PROJECTS' }),
        expect.objectContaining({ type: 'VARIANT_OF' }),
        expect.objectContaining({ type: 'SCOPED_TO' }),
        expect.objectContaining({ type: 'IMPLEMENTS' }),
        expect.objectContaining({ type: 'DISPLAYS' }),
        expect.objectContaining({ type: 'DERIVED_FROM' }),
      ]),
    );
    expect(first.edges.every(({ provenance }) => provenance.firstObservedAt.length > 0)).toBe(true);
  });
});
