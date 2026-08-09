import type {
  ApprovalDecision,
  AuditEvent,
  KPIConcept,
  KPIContractVersion,
  KPIVariant,
  IdentityPolicy,
  SandboxMetric,
  ScanJob,
  WorkspaceScope,
  WorkspaceScopeEntry,
} from '@metricgraph/contracts';

export interface RegistryRepository {
  createScope(
    scope: WorkspaceScope,
    entries: WorkspaceScopeEntry[],
    audit: AuditEvent,
  ): Promise<void>;
  getScope(id: string): Promise<{ scope: WorkspaceScope; entries: WorkspaceScopeEntry[] } | null>;
  listScopes(): Promise<WorkspaceScope[]>;
  saveIdentityPolicies(policies: IdentityPolicy[]): Promise<void>;
  listIdentityPolicies(tenantId: string): Promise<IdentityPolicy[]>;
  createScanJob(job: ScanJob, audit: AuditEvent): Promise<void>;
  updateScanJob(job: ScanJob): Promise<void>;
  getScanJob(id: string): Promise<ScanJob | null>;
  listScanJobs(scopeId?: string): Promise<ScanJob[]>;
  saveKpiConcept(concept: KPIConcept, audit: AuditEvent): Promise<void>;
  saveContractVersion(version: KPIContractVersion, audit: AuditEvent): Promise<void>;
  saveVariant(variant: KPIVariant, audit: AuditEvent): Promise<void>;
  listContractVersions(kpiConceptId: string): Promise<KPIContractVersion[]>;
  listVariants(kpiConceptId: string): Promise<KPIVariant[]>;
  saveSandboxMetric(metric: SandboxMetric, audit: AuditEvent): Promise<void>;
  listSandboxMetrics(): Promise<SandboxMetric[]>;
  saveApproval(decision: ApprovalDecision, audit: AuditEvent): Promise<void>;
  saveAuditEvent(event: AuditEvent): Promise<void>;
  listAuditEvents(subjectType?: string, subjectId?: string): Promise<AuditEvent[]>;
}

export class InMemoryRegistryRepository implements RegistryRepository {
  readonly scopes = new Map<string, WorkspaceScope>();
  readonly scopeEntries = new Map<string, WorkspaceScopeEntry[]>();
  readonly scanJobs = new Map<string, ScanJob>();
  readonly identityPolicies = new Map<string, IdentityPolicy>();
  readonly concepts = new Map<string, KPIConcept>();
  readonly contractVersions = new Map<string, KPIContractVersion>();
  readonly variants = new Map<string, KPIVariant>();
  readonly sandboxMetrics = new Map<string, SandboxMetric>();
  readonly approvals = new Map<string, ApprovalDecision>();
  readonly auditEvents: AuditEvent[] = [];

  async createScope(
    scope: WorkspaceScope,
    entries: WorkspaceScopeEntry[],
    audit: AuditEvent,
  ): Promise<void> {
    if (this.scopes.has(scope.id)) throw new Error(`Scope ${scope.id} already exists.`);
    if (new Set(entries.map(({ workspaceId }) => workspaceId)).size !== entries.length) {
      throw new Error('A workspace can appear only once in a scope revision.');
    }
    this.scopes.set(scope.id, structuredClone(scope));
    this.scopeEntries.set(scope.id, structuredClone(entries));
    this.auditEvents.push(structuredClone(audit));
  }

  async getScope(
    id: string,
  ): Promise<{ scope: WorkspaceScope; entries: WorkspaceScopeEntry[] } | null> {
    const scope = this.scopes.get(id);
    if (!scope) return null;
    return {
      scope: structuredClone(scope),
      entries: structuredClone(this.scopeEntries.get(id) ?? []),
    };
  }

  async listScopes(): Promise<WorkspaceScope[]> {
    return structuredClone([...this.scopes.values()]);
  }

  async saveIdentityPolicies(policies: IdentityPolicy[]): Promise<void> {
    for (const policy of policies) {
      this.identityPolicies.set(`${policy.tenantId}:${policy.trustPlane}`, structuredClone(policy));
    }
  }

  async listIdentityPolicies(tenantId: string): Promise<IdentityPolicy[]> {
    return structuredClone(
      [...this.identityPolicies.values()]
        .filter((policy) => policy.tenantId === tenantId)
        .toSorted((left, right) => left.trustPlane.localeCompare(right.trustPlane)),
    );
  }

  async createScanJob(job: ScanJob, audit: AuditEvent): Promise<void> {
    if (!this.scopes.has(job.scopeId)) throw new Error(`Scope ${job.scopeId} does not exist.`);
    this.scanJobs.set(job.id, structuredClone(job));
    this.auditEvents.push(structuredClone(audit));
  }

  async updateScanJob(job: ScanJob): Promise<void> {
    if (!this.scanJobs.has(job.id)) throw new Error(`Scan job ${job.id} does not exist.`);
    this.scanJobs.set(job.id, structuredClone(job));
  }

  async getScanJob(id: string): Promise<ScanJob | null> {
    return structuredClone(this.scanJobs.get(id) ?? null);
  }

  async listScanJobs(scopeId?: string): Promise<ScanJob[]> {
    return structuredClone(
      [...this.scanJobs.values()].filter((job) => scopeId === undefined || job.scopeId === scopeId),
    );
  }

  async saveKpiConcept(concept: KPIConcept, audit: AuditEvent): Promise<void> {
    this.concepts.set(concept.id, structuredClone(concept));
    this.auditEvents.push(structuredClone(audit));
  }

  async saveContractVersion(version: KPIContractVersion, audit: AuditEvent): Promise<void> {
    const current = this.contractVersions.get(version.id);
    if (current?.immutable && JSON.stringify(current) !== JSON.stringify(version)) {
      throw new Error('Approved KPI contract versions are immutable.');
    }
    this.contractVersions.set(version.id, structuredClone(version));
    this.auditEvents.push(structuredClone(audit));
  }

  async saveVariant(variant: KPIVariant, audit: AuditEvent): Promise<void> {
    this.variants.set(variant.id, structuredClone(variant));
    this.auditEvents.push(structuredClone(audit));
  }

  async listContractVersions(kpiConceptId: string): Promise<KPIContractVersion[]> {
    return structuredClone(
      [...this.contractVersions.values()].filter(
        (version) => version.kpiConceptId === kpiConceptId,
      ),
    );
  }

  async listVariants(kpiConceptId: string): Promise<KPIVariant[]> {
    return structuredClone(
      [...this.variants.values()].filter((variant) => variant.kpiConceptId === kpiConceptId),
    );
  }

  async saveSandboxMetric(metric: SandboxMetric, audit: AuditEvent): Promise<void> {
    this.sandboxMetrics.set(metric.id, structuredClone(metric));
    this.auditEvents.push(structuredClone(audit));
  }

  async listSandboxMetrics(): Promise<SandboxMetric[]> {
    return structuredClone([...this.sandboxMetrics.values()]);
  }

  async saveApproval(decision: ApprovalDecision, audit: AuditEvent): Promise<void> {
    this.approvals.set(decision.id, structuredClone(decision));
    this.auditEvents.push(structuredClone(audit));
  }

  async saveAuditEvent(event: AuditEvent): Promise<void> {
    this.auditEvents.push(structuredClone(event));
  }

  async listAuditEvents(subjectType?: string, subjectId?: string): Promise<AuditEvent[]> {
    return structuredClone(
      this.auditEvents.filter(
        (event) =>
          (subjectType === undefined || event.subjectType === subjectType) &&
          (subjectId === undefined || event.subjectId === subjectId),
      ),
    );
  }
}
