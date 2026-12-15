import type {
  ContextSlice,
  DependencyObservation,
  FabricWorkspace,
  GraphEdge,
  GraphNode,
  ImplementationBinding,
  KPIConcept,
  KPIContractVersion,
  KPIProjection,
  KPIVariant,
  ObservedDimension,
  ObservedMeasure,
  Provenance,
  ReconciliationCase,
  Report,
  SandboxMetric,
  SemanticModel,
  UsageObservation,
} from '@metricgraph/contracts';

export interface DimensionUsageProjection {
  id: string;
  dimensionId: string;
  reportId: string;
  visualRole: string;
  provenance: Provenance;
  createdAt: string;
  updatedAt: string;
}

export interface RegistryProjectionInput {
  workspaces?: FabricWorkspace[];
  semanticModels?: SemanticModel[];
  kpiConcepts: KPIConcept[];
  contractVersions: KPIContractVersion[];
  projections: KPIProjection[];
  variants: KPIVariant[];
  contextSlices: ContextSlice[];
  observedMeasures: ObservedMeasure[];
  observedDimensions: ObservedDimension[];
  reports: Report[];
  usageObservations: UsageObservation[];
  dimensionUsageObservations?: DimensionUsageProjection[];
  dependencies?: DependencyObservation[];
  implementationBindings: ImplementationBinding[];
  reconciliationCases: ReconciliationCase[];
  sandboxMetrics: SandboxMetric[];
}

function graphId(kind: string, id: string): string {
  return `projection:${kind}:${id}`;
}

function stableLayout(id: string): GraphNode['layout'] {
  let hash = 2166136261;
  for (const character of id) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  const angle = ((hash >>> 0) % 360) * (Math.PI / 180);
  const radius = 90 + ((hash >>> 8) % 170);
  return {
    x: Number((Math.cos(angle) * radius).toFixed(3)),
    y: Number((Math.sin(angle) * radius).toFixed(3)),
    z: ((hash >>> 16) % 140) - 70,
  };
}

function node(
  kind: string,
  record: { id: string; createdAt: string; updatedAt: string },
  label: string,
  properties: Record<string, unknown>,
  checkpoint: number,
): GraphNode {
  const id = graphId(kind, record.id);
  return {
    id,
    kind,
    sourceRecordId: record.id,
    sourceRecordVersion: record.updatedAt,
    label,
    properties,
    layout: stableLayout(id),
    projectionCheckpoint: checkpoint,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function registryProvenance(sourceId: string, observedAt: string): Provenance {
  return {
    provider: 'RELATIONAL_REGISTRY',
    sourceId,
    parserVersion: 'graph-projector-1.0.0',
    apiVersion: 'registry-v1',
    evidenceState: 'OBSERVED',
    confidence: 1,
    coverageState: 'COMPLETE',
    coverageLimitations: [],
    firstObservedAt: observedAt,
    lastObservedAt: observedAt,
  };
}

export function projectRegistryGraph(
  input: RegistryProjectionInput,
  checkpoint: number,
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const workspaceRecordIds = new Map(
    (input.workspaces ?? []).map((workspace) => [workspace.workspaceId, workspace.id]),
  );
  const semanticModelIds = new Set((input.semanticModels ?? []).map(({ id }) => id));
  const nodes = [
    ...(input.workspaces ?? []).map((item) =>
      node('FabricWorkspace', item, item.displayName, { state: item.state }, checkpoint),
    ),
    ...(input.semanticModels ?? []).map((item) =>
      node(
        'SemanticModel',
        item,
        item.name,
        {
          endorsement: item.endorsement,
          observedAt: item.provenance.lastObservedAt,
          coverage: item.provenance.coverageState,
        },
        checkpoint,
      ),
    ),
    ...input.kpiConcepts.map((item) =>
      node(
        'KPIConcept',
        item,
        item.name,
        { lifecycle: item.lifecycle, domain: item.domain },
        checkpoint,
      ),
    ),
    ...input.contractVersions.map((item) =>
      node(
        'KPIContractVersion',
        item,
        `Version ${item.version}`,
        { lifecycle: item.lifecycle, validFrom: item.validFrom, validTo: item.validTo },
        checkpoint,
      ),
    ),
    ...input.projections.map((item) =>
      node('KPIProjection', item, item.name, { type: item.type }, checkpoint),
    ),
    ...input.variants.map((item) =>
      node(
        'KPIVariant',
        item,
        item.name,
        {
          type: item.type,
          lifecycle: item.lifecycle,
          scopePredicate: item.scopePredicate,
          validFrom: item.validFrom,
          validTo: item.validTo,
        },
        checkpoint,
      ),
    ),
    ...input.contextSlices.map((item) =>
      node('ContextSlice', item, item.label, item.dimensions, checkpoint),
    ),
    ...input.observedMeasures.map((item) =>
      node(
        'ObservedMeasure',
        item,
        `${item.tableName}.[${item.name}]`,
        { observedAt: item.provenance.lastObservedAt, coverage: item.provenance.coverageState },
        checkpoint,
      ),
    ),
    ...input.observedDimensions.map((item) =>
      node(
        'ObservedDimension',
        item,
        `${item.tableName}.${item.columnName}`,
        { dataType: item.dataType },
        checkpoint,
      ),
    ),
    ...input.reports.map((item) =>
      node(
        'Report',
        item,
        item.name,
        { observedAt: item.provenance.lastObservedAt, coverage: item.provenance.coverageState },
        checkpoint,
      ),
    ),
    ...input.sandboxMetrics.map((item) =>
      node(
        'SandboxMetric',
        item,
        item.name,
        { lifecycle: item.lifecycle, expiresAt: item.expiresAt },
        checkpoint,
      ),
    ),
  ];
  const edges: GraphEdge[] = [];
  const add = (
    sourceKind: string,
    sourceId: string,
    targetKind: string,
    targetId: string,
    type: string,
    record: { id: string; createdAt: string; updatedAt: string },
    provenance = registryProvenance(record.id, record.updatedAt),
    properties: Record<string, unknown> = {},
  ) => {
    edges.push({
      id: graphId('edge', `${type}:${record.id}`),
      sourceNodeId: graphId(sourceKind, sourceId),
      targetNodeId: graphId(targetKind, targetId),
      type,
      provenance,
      properties,
      projectionCheckpoint: checkpoint,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  };

  (input.semanticModels ?? []).forEach((item) =>
    add(
      'SemanticModel',
      item.id,
      'FabricWorkspace',
      workspaceRecordIds.get(item.workspaceId) ?? item.workspaceId,
      'IN_WORKSPACE',
      item,
      item.provenance,
    ),
  );
  input.observedMeasures.forEach((item) =>
    add(
      'ObservedMeasure',
      item.id,
      'SemanticModel',
      item.semanticModelId,
      'DEFINED_IN',
      item,
      item.provenance,
    ),
  );
  input.observedDimensions.forEach((item) =>
    add(
      'ObservedDimension',
      item.id,
      'SemanticModel',
      item.semanticModelId,
      'DEFINED_IN',
      item,
      item.provenance,
    ),
  );
  input.reports.forEach((item) => {
    if (item.semanticModelId && semanticModelIds.has(item.semanticModelId)) {
      add(
        'Report',
        item.id,
        'SemanticModel',
        item.semanticModelId,
        'BINDS_TO',
        item,
        item.provenance,
      );
    }
  });

  input.contractVersions.forEach((item) =>
    add('KPIConcept', item.kpiConceptId, 'KPIContractVersion', item.id, 'HAS_VERSION', item),
  );
  input.projections.forEach((item) =>
    add('KPIProjection', item.id, 'KPIConcept', item.kpiConceptId, 'PROJECTS', item),
  );
  input.variants.forEach((item) =>
    add('KPIVariant', item.id, 'KPIConcept', item.kpiConceptId, 'VARIANT_OF', item),
  );
  input.contextSlices.forEach((item) =>
    add('KPIConcept', item.kpiConceptId, 'ContextSlice', item.id, 'SCOPED_TO', item),
  );
  input.implementationBindings.forEach((item) =>
    add(
      'ObservedMeasure',
      item.measureId,
      'KPIContractVersion',
      item.contractVersionId,
      'IMPLEMENTS',
      item,
      registryProvenance(item.id, item.updatedAt),
      {
        variantId: item.variantId,
        projectionId: item.projectionId,
        conformance: item.conformance,
        validationState: item.validationState,
      },
    ),
  );
  input.usageObservations.forEach((item) =>
    add(
      'Report',
      item.reportId,
      'ObservedMeasure',
      item.measureId,
      item.direct ? 'DISPLAYS' : 'INDIRECT_OBSERVATION',
      item,
      item.provenance,
      {
        usageClass: item.usageClass,
        direct: item.direct,
      },
    ),
  );
  (input.dimensionUsageObservations ?? []).forEach((item) =>
    add(
      'Report',
      item.reportId,
      'ObservedDimension',
      item.dimensionId,
      'SLICES_BY',
      item,
      item.provenance,
      { visualRole: item.visualRole },
    ),
  );
  (input.dependencies ?? []).forEach((item) => {
    if (!['MEASURE', 'DIMENSION'].includes(item.targetType)) return;
    add(
      'ObservedMeasure',
      item.sourceMeasureId,
      item.targetType === 'MEASURE' ? 'ObservedMeasure' : 'ObservedDimension',
      item.targetId,
      'DEPENDS_ON',
      item,
      item.provenance,
      { relationship: item.relationship },
    );
  });
  input.reconciliationCases.forEach((item) => {
    if (item.decision === 'UNRELATED' || item.decision === 'OBSOLETE_IMPLEMENTATION') return;
    const reviewed = Boolean(item.decision !== 'PENDING' && item.decidedAt && item.decidedBy);
    const conflict =
      item.decision === 'CONFLICT' || (!reviewed && item.type === 'SAME_NAME_DIFFERENT_FORMULA');
    add(
      'ObservedMeasure',
      item.leftMeasureId,
      'ObservedMeasure',
      item.rightMeasureId,
      conflict ? 'CONFLICTS_WITH' : 'SIMILAR_TO',
      item,
      {
        ...registryProvenance(item.id, item.updatedAt),
        evidenceState: reviewed ? 'APPROVED' : 'INFERRED',
        confidence: reviewed ? 1 : 0,
      },
      {
        caseId: item.id,
        score: item.score,
        decision: item.decision,
        decidedAt: item.decidedAt,
        decidedBy: item.decidedBy,
      },
    );
  });
  input.sandboxMetrics.forEach((item) => {
    if (item.sourceKpiId)
      add('SandboxMetric', item.id, 'KPIConcept', item.sourceKpiId, 'DERIVED_FROM', item);
  });
  return { nodes, edges };
}
