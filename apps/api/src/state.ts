import { classifyMeasure } from '@metricgraph/classification';
import {
  createAgentCompletionProvider,
  type AgentCompletionProvider,
} from '@metricgraph/agent-harness';
import type {
  ApprovalDecision,
  AuditEvent,
  ClassificationResult,
  KPIConcept,
  KPIContractVersion,
  ReconciliationCase,
  ScanJob,
  WorkspaceScope,
  WorkspaceScopeEntry,
  IdentityPolicy,
} from '@metricgraph/contracts';
import {
  InMemoryRegistryRepository,
  transitionScanJob,
  type RegistryRepository,
} from '@metricgraph/domain';
import { createFabricProviderSet, type FabricProviderSet } from '@metricgraph/fabric-connector';
import { reconcileMeasures } from '@metricgraph/reconciliation';
import { defaultIdentityPolicies } from '@metricgraph/microsoft-identity';
import { syntheticEstate, type SyntheticEstate } from '@metricgraph/test-fixtures';
import type { PostgresRuntimeRepository } from './runtime-repository.js';

const now = '2026-08-04T05:00:00.000Z';

export interface ReviewWorkflowDecision {
  id: string;
  subjectId: string;
  decision: string;
  reason: string;
  decidedBy: string;
  decidedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateDraftPromotion {
  concept: KPIConcept;
  contractVersion: KPIContractVersion;
  inheritedEndorsement: false;
  sourceReviewCaseId: string;
}

export function createAuditEvent(input: {
  actorId: string;
  action: string;
  subjectType: string;
  subjectId: string;
  reason?: string | null;
  before?: unknown;
  after?: unknown;
}): AuditEvent {
  return {
    id: `audit-${crypto.randomUUID()}`,
    actorId: input.actorId,
    action: input.action,
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    reason: input.reason ?? null,
    before: input.before ?? null,
    after: input.after ?? null,
    occurredAt: new Date().toISOString(),
    correlationId: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function classifications(): ClassificationResult[] {
  const visualCoverage =
    syntheticEstate.reports.filter(({ provenance }) => provenance.coverageState === 'COMPLETE')
      .length / syntheticEstate.reports.length;
  const usageByMeasureId = new Map<string, typeof syntheticEstate.usageObservations>();
  for (const usage of syntheticEstate.usageObservations) {
    const observations = usageByMeasureId.get(usage.measureId) ?? [];
    observations.push(usage);
    usageByMeasureId.set(usage.measureId, observations);
  }
  const inboundDependencyCountByName = new Map<string, number>();
  for (const measure of syntheticEstate.observedMeasures) {
    for (const match of measure.expression.matchAll(/\[([^\]]+)\]/g)) {
      const referencedName = match[1]!;
      inboundDependencyCountByName.set(
        referencedName,
        (inboundDependencyCountByName.get(referencedName) ?? 0) + 1,
      );
    }
  }
  const semanticModelById = new Map(
    syntheticEstate.semanticModels.map((model) => [model.id, model]),
  );
  return syntheticEstate.observedMeasures.map((measure) =>
    classifyMeasure({
      measure,
      usage: usageByMeasureId.get(measure.id) ?? [],
      inboundDependencyCount: inboundDependencyCountByName.get(measure.name) ?? 0,
      outboundDependencyCount: (measure.expression.match(/\[[^\]]+\]/g) ?? []).length,
      dependencyDepth: measure.hidden ? 2 : 1,
      containingModelEndorsement:
        semanticModelById.get(measure.semanticModelId)?.endorsement ?? null,
      reportDefinitionCoverage: visualCoverage,
      targetRelationships: /target|plan|budget/i.test(measure.name) ? 1 : 0,
    }),
  );
}

export class ApplicationState {
  readonly repository: RegistryRepository;
  readonly fabric: FabricProviderSet;
  readonly workflowMode: 'inline-demo' | 'worker';
  readonly runtime: PostgresRuntimeRepository | null;
  readonly estate: SyntheticEstate;
  readonly classifications: ClassificationResult[];
  readonly reconciliationCases: ReconciliationCase[];
  readonly identityPolicies: IdentityPolicy[];
  readonly agent: AgentCompletionProvider;
  private scanPolls = new Map<string, number>();
  private readonly reviewWorkflowDecisions = new Map<string, ReviewWorkflowDecision>();

  constructor(
    repository: RegistryRepository = new InMemoryRegistryRepository(),
    workflowMode: 'inline-demo' | 'worker' = 'inline-demo',
    runtime: PostgresRuntimeRepository | null = null,
  ) {
    this.repository = repository;
    this.workflowMode = workflowMode;
    this.runtime = runtime;
    this.fabric = createFabricProviderSet();
    this.estate =
      workflowMode === 'inline-demo'
        ? syntheticEstate
        : {
            ...syntheticEstate,
            workspaces: [],
            semanticModels: [],
            reports: [],
            reportPages: [],
            reportVisuals: [],
            observedMeasures: [],
            observedDimensions: [],
            usageObservations: [],
            kpiConcepts: [],
            contractVersions: [],
            projections: [],
            variants: [],
            contextSlices: [],
            implementationBindings: [],
            sandboxMetrics: [],
            graphNodes: [],
            graphEdges: [],
            coverageObservations: [],
            externalEvidenceBoundaries: [],
          };
    this.classifications = workflowMode === 'inline-demo' ? classifications() : [];
    this.reconciliationCases =
      workflowMode === 'inline-demo'
        ? [
            ...reconcileMeasures(
              this.estate.observedMeasures.filter((m) => m.semanticModelId.startsWith('wwi-')),
            ),
            ...reconcileMeasures(
              this.estate.observedMeasures.filter((m) => !m.semanticModelId.startsWith('wwi-')),
            ),
          ]
        : [];
    this.agent = createAgentCompletionProvider();
    this.identityPolicies = defaultIdentityPolicies(
      process.env.AZURE_TENANT_ID ?? 'synthetic-tenant',
      this.agent.profile.state === 'READY',
    );
  }

  async seed(): Promise<void> {
    await this.repository.saveIdentityPolicies(this.identityPolicies);
    if (this.workflowMode === 'worker') return;
    const selected = syntheticEstate.workspaces.slice(0, 3);
    const scope: WorkspaceScope = {
      id: 'scope-enterprise-demo',
      tenantId: 'synthetic-tenant',
      name: 'Enterprise KPI scope',
      revision: 1,
      status: 'ACTIVE',
      externalDependencyPolicy: 'PROMPT_TO_EXPAND',
      createdBy: 'development-user',
      createdAt: now,
      updatedAt: now,
    };
    const entries: WorkspaceScopeEntry[] = selected.map(({ workspaceId, displayName }) => ({
      id: `scope-entry-${workspaceId}`,
      scopeId: scope.id,
      workspaceId,
      inputName: displayName,
      displayNameAtSelection: displayName,
      currentDisplayName: displayName,
      state: 'ACTIVE',
      selectedBy: 'development-user',
      createdAt: now,
      updatedAt: now,
    }));
    if (await this.repository.getScope(scope.id)) return;
    await this.repository.createScope(
      scope,
      entries,
      createAuditEvent({
        actorId: 'development-user',
        action: 'SCOPE_CREATED',
        subjectType: 'WORKSPACE_SCOPE',
        subjectId: scope.id,
        after: scope,
      }),
    );
    await Promise.all(
      syntheticEstate.kpiConcepts.map((concept) =>
        this.repository.saveKpiConcept(
          concept,
          createAuditEvent({
            actorId: 'fixture-seed',
            action: 'KPI_SEEDED',
            subjectType: 'KPI_CONCEPT',
            subjectId: concept.id,
            after: concept,
          }),
        ),
      ),
    );
    await Promise.all(
      syntheticEstate.contractVersions.map((version) =>
        this.repository.saveContractVersion(
          version,
          createAuditEvent({
            actorId: 'fixture-seed',
            action: 'CONTRACT_VERSION_SEEDED',
            subjectType: 'KPI_CONTRACT_VERSION',
            subjectId: version.id,
            after: version,
          }),
        ),
      ),
    );
    await Promise.all(
      syntheticEstate.variants.map((variant) =>
        this.repository.saveVariant(
          variant,
          createAuditEvent({
            actorId: 'fixture-seed',
            action: 'VARIANT_SEEDED',
            subjectType: 'KPI_VARIANT',
            subjectId: variant.id,
            after: variant,
          }),
        ),
      ),
    );
    await Promise.all(
      syntheticEstate.sandboxMetrics.map((metric) =>
        this.repository.saveSandboxMetric(
          metric,
          createAuditEvent({
            actorId: 'fixture-seed',
            action: 'SANDBOX_METRIC_SEEDED',
            subjectType: 'SANDBOX_METRIC',
            subjectId: metric.id,
            after: metric,
          }),
        ),
      ),
    );
  }

  async createScope(input: {
    name: string;
    tenantId: string;
    workspaceIds: string[];
    inputNames: string[];
    externalDependencyPolicy: WorkspaceScope['externalDependencyPolicy'];
    actorId: string;
  }): Promise<WorkspaceScope> {
    const timestamp = new Date().toISOString();
    const scope: WorkspaceScope = {
      id: `scope-${crypto.randomUUID()}`,
      tenantId: input.tenantId,
      name: input.name,
      revision: 1,
      status: 'ACTIVE',
      externalDependencyPolicy: input.externalDependencyPolicy,
      createdBy: input.actorId,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const entries: WorkspaceScopeEntry[] = input.workspaceIds.map((workspaceId, index) => {
      const workspace = syntheticEstate.workspaces.find(
        (candidate) => candidate.workspaceId === workspaceId,
      );
      const inputName = input.inputNames[index] ?? workspace?.displayName ?? workspaceId;
      return {
        id: `scope-entry-${crypto.randomUUID()}`,
        scopeId: scope.id,
        workspaceId,
        inputName,
        displayNameAtSelection: workspace?.displayName ?? inputName,
        currentDisplayName: workspace?.displayName ?? inputName,
        state: 'ACTIVE',
        selectedBy: input.actorId,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    });
    await this.repository.createScope(
      scope,
      entries,
      createAuditEvent({
        actorId: input.actorId,
        action: 'SCOPE_CREATED',
        subjectType: 'WORKSPACE_SCOPE',
        subjectId: scope.id,
        after: { scope, entries },
      }),
    );
    return scope;
  }

  async createScanJob(scopeId: string, actorId: string): Promise<ScanJob> {
    const timestamp = new Date().toISOString();
    const previousJobs = await this.repository.listScanJobs(scopeId);
    const previousSuccessful = previousJobs
      .filter(({ status }) => status === 'COMPLETED' || status === 'COMPLETED_WITH_GAPS')
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
    const job: ScanJob = {
      id: `scan-${crypto.randomUUID()}`,
      scopeId,
      type: previousSuccessful ? 'INCREMENTAL' : 'INITIAL',
      status: 'QUEUED',
      stage: 'RESOLVING_SCOPE',
      progress: 0,
      attempt: 0,
      maxAttempts: 5,
      nextAttemptAt: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      watermark: previousSuccessful?.watermark ?? null,
      startedBy: actorId,
      startedAt: null,
      completedAt: null,
      lastError: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.repository.createScanJob(
      job,
      createAuditEvent({
        actorId,
        action: 'SCAN_INITIATED',
        subjectType: 'SCAN_JOB',
        subjectId: job.id,
        after: job,
      }),
    );
    this.scanPolls.set(job.id, 0);
    return job;
  }

  async progressScanJob(jobId: string): Promise<ScanJob | null> {
    const job = await this.repository.getScanJob(jobId);
    if (!job || ['COMPLETED', 'COMPLETED_WITH_GAPS', 'FAILED', 'CANCELLED'].includes(job.status)) {
      return job;
    }
    if (this.workflowMode === 'worker') return job;
    const polls = (this.scanPolls.get(jobId) ?? 0) + 1;
    this.scanPolls.set(jobId, polls);
    const stages: Array<[ScanJob['stage'], number]> = [
      ['RESOLVING_SCOPE', 8],
      ['INVENTORYING_ITEMS', 28],
      ['READING_SEMANTIC_METADATA', 48],
      ['ENRICHING_REPORT_USAGE', 68],
      ['PROJECTING_GRAPH', 82],
      ['CLASSIFYING_MEASURES', 92],
      ['CREATING_REVIEW_CASES', 97],
      ['COMPLETE', 100],
    ];
    const [stage, progress] = stages[Math.min(polls - 1, stages.length - 1)]!;
    const updated = transitionScanJob(
      job,
      {
        status: stage === 'COMPLETE' ? 'COMPLETED_WITH_GAPS' : 'RUNNING',
        stage,
        progress,
      },
      new Date().toISOString(),
    );
    await this.repository.updateScanJob(updated);
    return updated;
  }

  async saveApproval(decision: ApprovalDecision): Promise<void> {
    await this.repository.saveApproval(
      decision,
      createAuditEvent({
        actorId: decision.actorId,
        action: 'APPROVAL_DECISION_RECORDED',
        subjectType: decision.subjectType,
        subjectId: decision.subjectId,
        reason: decision.reason,
        after: decision,
      }),
    );
  }

  getReviewWorkflowDecision(subjectId: string): ReviewWorkflowDecision | null {
    return this.reviewWorkflowDecisions.get(subjectId) ?? null;
  }

  recordReviewWorkflowDecision(input: {
    subjectId: string;
    decision: string;
    actorId: string;
    reason: string;
  }): ReviewWorkflowDecision {
    const timestamp = new Date().toISOString();
    const existing = this.reviewWorkflowDecisions.get(input.subjectId);
    const decision: ReviewWorkflowDecision = {
      id: existing?.id ?? `review-workflow-${crypto.randomUUID()}`,
      subjectId: input.subjectId,
      decision: input.decision,
      reason: input.reason,
      decidedBy: input.actorId,
      decidedAt: timestamp,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    this.reviewWorkflowDecisions.set(input.subjectId, decision);
    void this.repository.saveAuditEvent(
      createAuditEvent({
        actorId: input.actorId,
        action: 'REVIEW_WORKFLOW_DECISION_RECORDED',
        subjectType: 'REVIEW_CASE',
        subjectId: input.subjectId,
        reason: input.reason,
        before: existing,
        after: decision,
      }),
    );
    return decision;
  }

  async promoteCandidateToDraft(
    reviewCaseId: string,
    actorId: string,
    rationale: string,
  ): Promise<CandidateDraftPromotion | null> {
    if (!reviewCaseId.startsWith('candidate:')) return null;
    const measureId = reviewCaseId.slice('candidate:'.length);
    const classification = this.classifications.find(
      ({ measureId: candidateMeasureId, classification: candidateClass }) =>
        candidateMeasureId === measureId &&
        ['CANONICAL_KPI_CANDIDATE', 'PRESENTED_METRIC_CANDIDATE'].includes(candidateClass),
    );
    const measure = this.estate.observedMeasures.find(({ id }) => id === measureId);
    if (!classification || !measure) return null;
    const timestamp = new Date().toISOString();
    const conceptId = `draft-kpi-${measure.id}`;
    const contractVersionId = `draft-contract-${measure.id}`;
    const matchingConcept = this.estate.kpiConcepts.find(({ name, aliases }) =>
      [name, ...aliases].some((alias) => alias.toLowerCase() === measure.name.toLowerCase()),
    );
    const concept: KPIConcept = {
      id: conceptId,
      name: `${measure.name} governed draft`,
      aliases: [measure.name],
      businessQuestion: `Should ${measure.name} become a governed KPI, governed projection, variant, alias, or remain an unmanaged report measure?`,
      domain: matchingConcept?.domain ?? 'Unassigned',
      ownerId: actorId,
      stewardId: actorId,
      lifecycle: 'DRAFT',
      criticality: matchingConcept?.criticality ?? 'MEDIUM',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const contractVersion: KPIContractVersion = {
      id: contractVersionId,
      kpiConceptId: conceptId,
      version: 1,
      definition: `Draft generated from candidate measure ${measure.tableName}.[${measure.name}]. ${classification.explanation}`,
      numerator: measure.expression,
      denominator: null,
      inclusions: [],
      exclusions: [],
      filters: [],
      grain: 'To be confirmed by steward',
      timeBasis: 'To be confirmed by steward',
      unit: measure.formatString ?? 'Metric',
      format: measure.formatString ?? 'General',
      limitations: [
        'Draft generated from review evidence; not approved, certified, promoted, or master-data endorsed.',
        rationale,
      ],
      approverId: null,
      lifecycle: 'DRAFT',
      immutable: false,
      validFrom: '2026-08-07',
      validTo: null,
      systemFrom: timestamp,
      systemTo: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.repository.saveKpiConcept(
      concept,
      createAuditEvent({
        actorId,
        action: 'CANDIDATE_DRAFT_KPI_CREATED',
        subjectType: 'KPI_CONCEPT',
        subjectId: concept.id,
        reason: rationale,
        after: concept,
      }),
    );
    await this.repository.saveContractVersion(
      contractVersion,
      createAuditEvent({
        actorId,
        action: 'CANDIDATE_DRAFT_CONTRACT_CREATED',
        subjectType: 'KPI_CONTRACT_VERSION',
        subjectId: contractVersion.id,
        reason: rationale,
        after: contractVersion,
      }),
    );
    this.recordReviewWorkflowDecision({
      subjectId: reviewCaseId,
      decision: 'PROMOTED_TO_DRAFT',
      actorId,
      reason: rationale,
    });
    return {
      concept,
      contractVersion,
      inheritedEndorsement: false,
      sourceReviewCaseId: reviewCaseId,
    };
  }

  async closeSandboxMetric(
    id: string,
    lifecycle: 'ARCHIVED' | 'DISPOSED',
    actorId: string,
    reason: string,
  ) {
    const current = (await this.repository.listSandboxMetrics()).find((metric) => metric.id === id);
    if (!current) return null;
    if (current.lifecycle === 'DISPOSED') throw new Error('A disposed sandbox metric is terminal.');
    const updated = { ...current, lifecycle, updatedAt: new Date().toISOString() };
    await this.repository.saveSandboxMetric(
      updated,
      createAuditEvent({
        actorId,
        action: lifecycle === 'ARCHIVED' ? 'SANDBOX_ARCHIVED' : 'SANDBOX_DISPOSED',
        subjectType: 'SANDBOX_METRIC',
        subjectId: id,
        reason,
        before: current,
        after: updated,
      }),
    );
    return updated;
  }
}
