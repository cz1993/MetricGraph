import type { CoverageState, ObservedMeasure, ObservedDimension } from './types.js';

export interface LineageIndexItem {
  sources: { id: string; name: string }[];
  scopeId: string;
  scopeName: string;
  workspaceName: string;
  workspaceId: string;
  modelId: string;
  sourceId: string;
  name: string;
  observedAt: string;
  stale: boolean;
  synthetic: boolean;
}

export interface SourceAsset {
  id: string;
  kind:
    'Source' | 'Dataflow' | 'Datamart' | 'Upstream model' | 'Transformation' | 'Warehouse table';
  name: string;
  connector?: string;
  upstream: string[];
}

export interface ModelRelationship {
  name: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  active: boolean;
}

export interface ModelSources {
  assets: SourceAsset[];
  // Only these direct inputs feed the model. Table mappings require separate evidence.
  inputs: string[];
  tables: { name: string; sourceIds: string[]; keyColumn?: string }[];
  relationships: ModelRelationship[];
  gaps: string[];
}

export interface VisualBinding {
  fieldId: string;
  role: string;
  kind: 'MEASURE' | 'DIMENSION';
}
export interface LineageReport {
  id: string;
  name: string;
  coverage: CoverageState;
  visuals: {
    pageId: string;
    pageName: string;
    id: string;
    name: string;
    type: string;
    fields: VisualBinding[];
  }[];
}

export type LineageMeasure = Pick<
  ObservedMeasure,
  | 'id'
  | 'tableName'
  | 'name'
  | 'expression'
  | 'description'
  | 'formatString'
  | 'displayFolder'
  | 'hidden'
  | 'expressionHash'
> & {
  dependencies: string[];
  tableDependencies: string[];
  unresolved: number;
};
export type LineageDimension = Pick<
  ObservedDimension,
  'id' | 'tableName' | 'columnName' | 'dataType' | 'hidden'
>;

export interface ModelLineage extends LineageIndexItem, ModelSources {
  checksum: string;
  // Present only for reconciled demo snapshots, never inferred for a live tenant.
  sampleAmounts?: Record<string, number>;
  measures: LineageMeasure[];
  dimensions: LineageDimension[];
  reports: LineageReport[];
}
