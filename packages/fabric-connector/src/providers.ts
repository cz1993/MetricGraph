import type { Datasource, RelationshipEvidence } from './lineage.js';
import type {
  CapabilityRecord,
  CoverageState,
  ResolvedWorkspace,
  ScopePreflight,
} from '@metricgraph/contracts';

export interface WorkspaceDirectoryEntry {
  id: string;
  displayName: string;
  capacityId: string | null;
  domainId: string | null;
}

export interface WorkspaceDirectoryProvider {
  listWorkspaces(signal?: AbortSignal): Promise<WorkspaceDirectoryEntry[]>;
  resolveNames(names: string[], signal?: AbortSignal): Promise<ResolvedWorkspace[]>;
  preflight(workspaceIds: string[], signal?: AbortSignal): Promise<ScopePreflight>;
}

export interface MetadataScanRequest {
  workspaceIds: string[];
  lineage: boolean;
  datasetSchema: boolean;
  datasetExpressions: boolean;
  datasourceDetails: boolean;
  artifactUsers: boolean;
}

export interface MetadataScanStatus {
  scanId: string;
  status: 'NotStarted' | 'Running' | 'Succeeded' | 'Failed';
  error: string | null;
}

export interface MetadataScanResult {
  synthetic?: boolean;
  datasources?: Datasource[];
  modelRelationships?: RelationshipEvidence[];
  scanId: string;
  workspaces: unknown[];
  coverage: CoverageState;
  errors: Array<{ workspaceId: string | null; code: string; message: string }>;
}

export interface MetadataScannerProvider {
  startScan(request: MetadataScanRequest, signal?: AbortSignal): Promise<{ scanId: string }>;
  getScanStatus(scanId: string, signal?: AbortSignal): Promise<MetadataScanStatus>;
  getScanResult(scanId: string, signal?: AbortSignal): Promise<MetadataScanResult>;
}

export interface DefinitionPart {
  path: string;
  payload: string;
  payloadType: 'InlineBase64';
}

export interface DefinitionResult {
  format: string | null;
  parts: DefinitionPart[];
  coverage: CoverageState;
  limitation: string | null;
}

export interface SemanticModelDefinitionProvider {
  getSemanticModelDefinition(
    workspaceId: string,
    semanticModelId: string,
    signal?: AbortSignal,
  ): Promise<DefinitionResult>;
}

export interface ReportDefinitionProvider {
  getReportDefinition(
    workspaceId: string,
    reportId: string,
    format?: 'PBIR' | 'PBIRLegacy',
    signal?: AbortSignal,
  ): Promise<DefinitionResult>;
}

export interface VisualUsageProvider {
  extractVisualUsage(definition: DefinitionResult): Promise<{
    observations: unknown[];
    coverage: CoverageState;
    warnings: string[];
  }>;
}

export interface EndorsementProvider {
  getEndorsements(workspaceIds: string[], signal?: AbortSignal): Promise<unknown[]>;
}

export interface LineageProvider {
  getLineage(workspaceIds: string[], signal?: AbortSignal): Promise<unknown[]>;
}

export interface CapabilityRegistry {
  list(): CapabilityRecord[];
  get(capability: string): CapabilityRecord | null;
  isAvailable(capability: string): boolean;
}
