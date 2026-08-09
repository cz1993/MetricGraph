export type Identifier = string;
export type IsoDate = string;
export type IsoDateTime = string;

export type CoverageState = 'COMPLETE' | 'PARTIAL' | 'UNAVAILABLE' | 'UNKNOWN';
export type EvidenceState = 'OBSERVED' | 'INFERRED' | 'APPROVED';
export type TrustPlane = 'CONTROL_METADATA' | 'SEMANTIC_QUERY' | 'AGENT_ARTIFACT' | 'PUBLICATION';
export type IdentityClass =
  | 'INTERACTIVE_USER'
  | 'SCANNER_WORKLOAD'
  | 'PRIVILEGED_METADATA'
  | 'AI_WORKLOAD'
  | 'PUBLISHER_WORKLOAD';
export type CapabilityState =
  | 'AVAILABLE'
  | 'AVAILABLE_PREVIEW'
  | 'AVAILABLE_WITH_USER_CONSENT'
  | 'ADDITIONAL_PERMISSION_REQUIRED'
  | 'TENANT_SETTING_REQUIRED'
  | 'CAPACITY_REQUIRED'
  | 'UNSUPPORTED_MODEL'
  | 'UNAVAILABLE'
  | 'DEGRADED'
  | 'STALE_COMPATIBILITY_TEST';
export type LifecycleState =
  'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'ACTIVE' | 'DEPRECATED' | 'ARCHIVED' | 'DISPOSED';

export interface Provenance {
  provider: string;
  sourceId: string;
  parserVersion: string;
  apiVersion: string;
  evidenceState: EvidenceState;
  confidence: number;
  coverageState: CoverageState;
  coverageLimitations: string[];
  firstObservedAt: IsoDateTime;
  lastObservedAt: IsoDateTime;
}

export interface EntityBase {
  id: Identifier;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface TemporalRecord {
  validFrom: IsoDate;
  validTo: IsoDate | null;
  systemFrom: IsoDateTime;
  systemTo: IsoDateTime | null;
}

export interface WorkspaceScope extends EntityBase {
  tenantId: Identifier;
  name: string;
  revision: number;
  status: 'ACTIVE' | 'DISABLED';
  externalDependencyPolicy: 'STRICT' | 'EVIDENCE_ONLY' | 'PROMPT_TO_EXPAND';
  createdBy: Identifier;
}

export interface WorkspaceScopeEntry extends EntityBase {
  scopeId: Identifier;
  workspaceId: Identifier;
  inputName: string;
  displayNameAtSelection: string;
  currentDisplayName: string;
  state: 'ACTIVE' | 'UNAVAILABLE' | 'REMOVED';
  selectedBy: Identifier;
}

export interface ExternalEvidenceBoundary extends EntityBase {
  scopeId: Identifier;
  sourceItemId: Identifier;
  externalWorkspaceId: Identifier;
  externalItemId: Identifier;
  boundaryType: 'REFERENCED_MODEL' | 'EXTERNAL_CONSUMER';
  status: 'RESOLVED' | 'INACCESSIBLE' | 'UNKNOWN';
  evidenceOnly: true;
  provenance: Provenance;
}

export interface CapabilityRecord extends EntityBase {
  capability: string;
  provider: string;
  state: CapabilityState;
  trustPlane: TrustPlane;
  identityClass: IdentityClass;
  scopeLevel: 'TENANT' | 'WORKSPACE' | 'SEMANTIC_MODEL';
  featureFlag: string;
  apiVersion: string;
  supportedFormats: string[];
  requiredTenantSetting: string | null;
  requiredPermission: string | null;
  fallbackChain: string[];
  lastCheckedAt: IsoDateTime;
  limitation: string | null;
}

export interface IdentityPolicy extends EntityBase {
  tenantId: Identifier;
  trustPlane: TrustPlane;
  allowedIdentityClasses: IdentityClass[];
  downstreamAudience: string | null;
  downstreamScopes: string[];
  interactiveUserRequired: boolean;
  rlsPolicy: 'PRESERVE_USER_CONTEXT' | 'METADATA_ONLY' | 'NOT_APPLICABLE';
  enabled: boolean;
}

export interface AuthorizedResourceBinding {
  tenantId: Identifier;
  workspaceId: Identifier;
  semanticModelId: Identifier | null;
  trustPlane: TrustPlane;
  identityClass: IdentityClass;
}

export type ScanJobStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'RETRY_SCHEDULED'
  | 'PAUSED'
  | 'CANCEL_REQUESTED'
  | 'CANCELLED'
  | 'COMPLETED'
  | 'COMPLETED_WITH_GAPS'
  | 'FAILED';

export type ScanStage =
  | 'RESOLVING_SCOPE'
  | 'INVENTORYING_ITEMS'
  | 'READING_SEMANTIC_METADATA'
  | 'ENRICHING_REPORT_USAGE'
  | 'PROJECTING_GRAPH'
  | 'CLASSIFYING_MEASURES'
  | 'CREATING_REVIEW_CASES'
  | 'COMPLETE';

export interface ScanJob extends EntityBase {
  scopeId: Identifier;
  type: 'INITIAL' | 'INCREMENTAL' | 'RETRY' | 'RECLASSIFY';
  status: ScanJobStatus;
  stage: ScanStage;
  progress: number;
  attempt: number;
  maxAttempts: number;
  nextAttemptAt: IsoDateTime | null;
  leaseOwner: string | null;
  leaseExpiresAt: IsoDateTime | null;
  watermark: string | null;
  startedBy: Identifier;
  startedAt: IsoDateTime | null;
  completedAt: IsoDateTime | null;
  lastError: string | null;
}

export interface ScanBatch extends EntityBase {
  scanJobId: Identifier;
  workspaceIds: Identifier[];
  providerScanId: string | null;
  status: ScanJobStatus;
  attempt: number;
  nextAttemptAt: IsoDateTime | null;
  errorCode: string | null;
}

export interface ScanSnapshot extends EntityBase {
  scanJobId: Identifier;
  sourceType: string;
  sourceId: Identifier;
  sourceModifiedAt: IsoDateTime | null;
  retrievedAt: IsoDateTime;
  contentHash: string;
  parserVersion: string;
  apiVersion: string;
  normalizedPayload: unknown;
  warnings: string[];
  errors: string[];
}

export interface CoverageObservation extends EntityBase {
  scanJobId: Identifier;
  subjectType: string;
  subjectId: Identifier;
  inventory: CoverageState;
  semanticMetadata: CoverageState;
  visualUsage: CoverageState;
  dependency: CoverageState;
  restrictionReason: string | null;
  observedAt: IsoDateTime;
}

export interface FabricWorkspace extends EntityBase {
  tenantId: Identifier;
  workspaceId: Identifier;
  displayName: string;
  capacityId: Identifier | null;
  domainId: Identifier | null;
  state: string;
  provenance: Provenance;
}

export interface SemanticModel extends EntityBase {
  workspaceId: Identifier;
  sourceId: Identifier;
  name: string;
  description: string | null;
  endorsement: string | null;
  sensitivityLabel: string | null;
  ownerId: Identifier | null;
  provenance: Provenance;
}

export interface Report extends EntityBase {
  workspaceId: Identifier;
  semanticModelId: Identifier | null;
  sourceId: Identifier;
  name: string;
  format: string | null;
  endorsement: string | null;
  sensitivityLabel: string | null;
  ownerId: Identifier | null;
  provenance: Provenance;
}

export interface ReportPage extends EntityBase {
  reportId: Identifier;
  sourceId: Identifier;
  name: string;
  displayName: string;
  hidden: boolean;
  ordinal: number;
  provenance: Provenance;
}

export interface ReportVisual extends EntityBase {
  reportPageId: Identifier;
  sourceId: Identifier;
  name: string;
  title: string | null;
  visualType: string;
  hidden: boolean;
  provenance: Provenance;
}

export interface ObservedMeasure extends EntityBase {
  semanticModelId: Identifier;
  sourceId: Identifier;
  tableName: string;
  name: string;
  description: string | null;
  expression: string;
  normalizedExpression: string;
  formatString: string | null;
  displayFolder: string | null;
  hidden: boolean;
  expressionHash: string;
  provenance: Provenance;
}

export interface ObservedDimension extends EntityBase {
  semanticModelId: Identifier;
  sourceId: Identifier;
  tableName: string;
  columnName: string;
  dataType: string;
  hidden: boolean;
  provenance: Provenance;
}

export type UsageClass =
  | 'PRIMARY_QUANTITATIVE'
  | 'SECONDARY_QUANTITATIVE'
  | 'COMPARATIVE'
  | 'TOOLTIP'
  | 'CONDITIONAL_PRESENTATION'
  | 'TEXT_NAVIGATION'
  | 'FILTER_SELECTION'
  | 'HIDDEN_SUPPORT'
  | 'EXTERNAL_RESULT';

export interface UsageObservation extends EntityBase {
  measureId: Identifier;
  reportId: Identifier;
  pageId: Identifier | null;
  visualId: Identifier | null;
  visualRole: string;
  usageClass: UsageClass;
  direct: boolean;
  provenance: Provenance;
}

export interface DependencyObservation extends EntityBase {
  sourceMeasureId: Identifier;
  targetType: 'MEASURE' | 'DIMENSION' | 'COLUMN' | 'CALCULATION_ITEM';
  targetId: Identifier;
  relationship: string;
  provenance: Provenance;
}

export type ClassificationClass =
  | 'CANONICAL_KPI_CANDIDATE'
  | 'PRESENTED_METRIC_CANDIDATE'
  | 'KPI_PROJECTION'
  | 'COMPARATIVE_OR_TARGET_MEASURE'
  | 'HELPER_OR_COMPONENT_MEASURE'
  | 'FORMAT_OR_TEXT_HELPER'
  | 'UNRESOLVED_MEASURE';

export interface ClassificationEvidence {
  code: string;
  label: string;
  detail: string;
  weight: number;
  sourceLinks: string[];
}

export interface ClassificationResult extends EntityBase {
  measureId: Identifier;
  classification: ClassificationClass;
  secondaryTags: string[];
  confidence: number;
  explanation: string;
  evidence: ClassificationEvidence[];
  engineVersion: string;
  requiresHumanReview: true;
}

export type ReconciliationType =
  | 'EXACT_FORMULA_DUPLICATE'
  | 'NORMALIZED_FORMULA_DIFFERENT_NAME'
  | 'SAME_NAME_DIFFERENT_FORMULA'
  | 'NEAR_DUPLICATE'
  | 'POTENTIAL_PROJECTION'
  | 'LIKELY_HELPER_COMPONENT';

export type ReconciliationDecision =
  | 'ALIAS'
  | 'EXACT_IMPLEMENTATION'
  | 'APPROXIMATE_IMPLEMENTATION'
  | 'LEGITIMATE_VARIANT'
  | 'CONFLICT'
  | 'OBSOLETE_IMPLEMENTATION'
  | 'UNRELATED'
  | 'PENDING';

export interface ReconciliationCase extends EntityBase {
  type: ReconciliationType;
  leftMeasureId: Identifier;
  rightMeasureId: Identifier;
  score: number;
  reasons: string[];
  decision: ReconciliationDecision;
  decidedBy: Identifier | null;
  decidedAt: IsoDateTime | null;
}

export interface KPIConcept extends EntityBase {
  name: string;
  aliases: string[];
  businessQuestion: string;
  domain: string;
  ownerId: Identifier;
  stewardId: Identifier;
  lifecycle: LifecycleState;
  criticality: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
}

export interface KPIContractVersion extends EntityBase, TemporalRecord {
  kpiConceptId: Identifier;
  version: number;
  definition: string;
  numerator: string | null;
  denominator: string | null;
  inclusions: string[];
  exclusions: string[];
  filters: string[];
  grain: string;
  timeBasis: string;
  unit: string;
  format: string;
  limitations: string[];
  approverId: Identifier | null;
  lifecycle: LifecycleState;
  immutable: boolean;
}

export interface KPIProjection extends EntityBase {
  kpiConceptId: Identifier;
  type:
    | 'CURRENT_PERIOD'
    | 'MTD'
    | 'QTD'
    | 'YTD'
    | 'PRIOR_YEAR'
    | 'ROLLING_PERIOD'
    | 'TARGET'
    | 'VARIANCE';
  name: string;
  description: string;
}

export interface KPIVariant extends EntityBase, TemporalRecord {
  kpiConceptId: Identifier;
  type: 'ORGANIZATIONAL' | 'GEOGRAPHIC' | 'PRODUCT' | 'REGULATORY' | 'CHANNEL' | 'EXCEPTION';
  name: string;
  scopePredicate: Record<string, string | string[]>;
  changedClauses: string[];
  businessJustification: string;
  ownerId: Identifier;
  approverId: Identifier | null;
  precedence: number;
  lifecycle: LifecycleState;
}

export interface ContextSlice extends EntityBase {
  kpiConceptId: Identifier;
  dimensions: Record<string, string | string[]>;
  label: string;
}

export interface ImplementationBinding extends EntityBase {
  contractVersionId: Identifier;
  variantId: Identifier | null;
  projectionId: Identifier | null;
  measureId: Identifier;
  conformance: 'EXACT' | 'EQUIVALENT' | 'APPROXIMATE' | 'CONFLICTING' | 'DEPRECATED' | 'UNKNOWN';
  validationState: 'PASSED' | 'WARNING' | 'FAILED' | 'NOT_RUN';
}

export type SandboxType =
  'TEMPORARY_KPI' | 'AB_METRIC' | 'SIMULATION' | 'FORECAST_WHAT_IF' | 'PROTOTYPE_REPLACEMENT';

export interface SandboxMetric extends EntityBase {
  type: SandboxType;
  name: string;
  purpose: string;
  audience: string[];
  sourceKpiId: Identifier | null;
  formulaReference: string;
  ownerId: Identifier;
  startsAt: IsoDateTime;
  expiresAt: IsoDateTime;
  successCriteria: string;
  promotionCriteria: string;
  disposalRule: string;
  lifecycle: LifecycleState;
  trustZone: 'SANDBOX';
  productionConsumptionCount: number;
}

export interface ApprovalDecision extends EntityBase {
  subjectType: string;
  subjectId: Identifier;
  decision: 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED';
  actorId: Identifier;
  reason: string;
  decidedAt: IsoDateTime;
  evidenceLinks: string[];
}

export interface AuditEvent extends EntityBase {
  actorId: Identifier;
  action: string;
  subjectType: string;
  subjectId: Identifier;
  reason: string | null;
  before: unknown;
  after: unknown;
  occurredAt: IsoDateTime;
  correlationId: Identifier;
}

export interface GraphNode extends EntityBase {
  kind: string;
  sourceRecordId: Identifier;
  sourceRecordVersion: string;
  label: string;
  properties: Record<string, unknown>;
  layout: { x: number; y: number; z: number };
  projectionCheckpoint: number;
}

export interface GraphEdge extends EntityBase {
  sourceNodeId: Identifier;
  targetNodeId: Identifier;
  type: string;
  provenance: Provenance;
  properties: Record<string, unknown>;
  projectionCheckpoint: number;
}

export interface GraphCoverage {
  state: CoverageState;
  freshness: IsoDateTime;
  limitations: string[];
  nodeCount: number;
  edgeCount: number;
  capped: boolean;
}

export interface GraphViewModel {
  focusNodeId: Identifier;
  nodes: GraphNode[];
  edges: GraphEdge[];
  coverage: GraphCoverage;
  explanationPaths: Array<{ nodeIds: Identifier[]; edgeIds: Identifier[]; narrative: string }>;
}

export type AgentProviderKind = 'MICROSOFT_FOUNDRY' | 'OPENAI_COMPATIBLE' | 'DISABLED';
export type AgentProviderState = 'READY' | 'DISABLED' | 'CONFIGURATION_REQUIRED' | 'POLICY_BLOCKED';

export interface AgentProviderProfile {
  kind: AgentProviderKind;
  state: AgentProviderState;
  authMode: 'ENTRA_ID' | 'API_KEY' | 'NONE';
  endpointHost: string | null;
  model: string | null;
  endpointConfigured: boolean;
  credentialConfigured: boolean;
  hostAllowlisted: boolean;
  liveValidated: boolean;
  dataPolicy: 'METADATA_AND_DAX_ONLY' | 'METADATA_ONLY';
  limitations: string[];
}

export interface AgentHarnessManifest {
  contextVersion: string;
  instructionVersion: string;
  skills: Array<{ id: string; description: string }>;
  toolAllowlist: string[];
  safeguards: string[];
  excludedDataClasses: string[];
  maxContextCharacters: number;
}

export interface DaxValidationIssue {
  code: string;
  severity: 'ERROR' | 'WARNING';
  message: string;
}

export interface DaxPreviewRequest {
  inputMode: 'NATURAL_LANGUAGE' | 'DAX';
  input: string;
  sourceMeasureId: Identifier;
  semanticModelId: Identifier;
  confirmedModel: boolean;
  dimensionId?: Identifier;
}

export interface DaxPreviewResponse {
  inputMode: DaxPreviewRequest['inputMode'];
  generatedBy: 'USER' | 'AI_PROVIDER';
  providerKind: AgentProviderKind;
  sourceMeasureId: Identifier;
  semanticModelId: Identifier;
  proposedName: string;
  measureExpression: string;
  daxQuery: string;
  explanation: string;
  assumptions: string[];
  confidence: number;
  validation: {
    state: 'PASSED' | 'WARNING' | 'FAILED';
    issues: DaxValidationIssue[];
    referencedObjects: string[];
  };
  execution: {
    state: 'SYNTHETIC_PREVIEW' | 'NOT_EXECUTED';
    evidenceBoundary: 'SYNTHETIC' | 'CONFIGURATION_ONLY';
    columns: Array<{ name: string; dataType: 'STRING' | 'NUMBER' }>;
    rows: Array<Record<string, string | number>>;
    resultHash: string | null;
    expiresAt: string | null;
  };
  provenance: {
    contextVersion: string;
    instructionVersion: string;
    sourceSnapshotAt: string;
    warnings: string[];
  };
}

export type RegistryEntity =
  | WorkspaceScope
  | WorkspaceScopeEntry
  | ExternalEvidenceBoundary
  | CapabilityRecord
  | ScanJob
  | ScanBatch
  | ScanSnapshot
  | CoverageObservation
  | FabricWorkspace
  | SemanticModel
  | Report
  | ReportPage
  | ReportVisual
  | ObservedMeasure
  | ObservedDimension
  | UsageObservation
  | DependencyObservation
  | ClassificationResult
  | ReconciliationCase
  | KPIConcept
  | KPIContractVersion
  | KPIProjection
  | KPIVariant
  | ContextSlice
  | ImplementationBinding
  | SandboxMetric
  | ApprovalDecision
  | AuditEvent
  | GraphNode
  | GraphEdge;
