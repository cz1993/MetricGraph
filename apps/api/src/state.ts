import { classifyMeasure } from '@metricgraph/classification';
import type {
  ApprovalDecision,
  AuditEvent,
  ClassificationResult,
  ReconciliationCase,
  ScanJob,
  WorkspaceScope,
  WorkspaceScopeEntry,
} from '@metricgraph/contracts';
import {
  InMemoryRegistryRepository,
  transitionScanJob,
  type RegistryRepository,
} from '@metricgraph/domain';
import { createFabricProviderSet, type FabricProviderSet } from '@metricgraph/fabric-connector';
import { reconcileMeasures } from '@metricgraph/reconciliation';
import { syntheticEstate, type SyntheticEstate } from '@metricgraph/test-fixtures';
import type { PostgresRuntimeRepository } from './runtime-repository.js';

const now = '2026-08-04T05:00:00.000Z';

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
  return syntheticEstate.observedMeasures.map((measure) =>
    classifyMeasure({
      measure,
      usage: syntheticEstate.usageObservations.filter(({ measureId }) => measureId === measure.id),
      inboundDependencyCount: syntheticEstate.observedMeasures.filter(({ expression }) =>
        expression.includes(`[${measure.name}]`),
      ).length,
      outboundDependencyCount: (measure.expression.match(/\[[^\]]+\]/g) ?? []).length,
      dependencyDepth: measure.hidden ? 2 : 1,
      containingModelEndorsement:
        syntheticEstate.semanticModels.find(({ id }) => id === measure.semanticModelId)
          ?.endorsement ?? null,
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
  private scanPolls = new Map<string, number>();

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
      workflowMode === 'inline-demo' ? reconcileMeasures(syntheticEstate.observedMeasures) : [];
  }

  async seed(): Promise<void> {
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
