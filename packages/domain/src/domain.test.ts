import type {
  ApprovalDecision,
  AuditEvent,
  KPIContractVersion,
  KPIVariant,
  SandboxMetric,
  ScanJob,
  WorkspaceScope,
  WorkspaceScopeEntry,
} from '@metricgraph/contracts';
import {
  GovernanceConflictError,
  InMemoryRegistryRepository,
  approveContract,
  assertNoBaseVersionOverlap,
  containsDate,
  matchesScope,
  promoteSandboxToDraft,
  rangesOverlap,
  resolveKpiForContext,
  retryDelayMs,
  sandboxState,
  transitionScanJob,
  validateVariant,
} from './index.js';

const now = '2026-08-04T00:00:00.000Z';
const base = { createdAt: now, updatedAt: now };
const approval: ApprovalDecision = {
  ...base,
  id: 'approval-1',
  subjectType: 'KPI_CONTRACT_VERSION',
  subjectId: 'draft',
  decision: 'APPROVED',
  actorId: 'approver',
  reason: 'Definition is complete.',
  decidedAt: now,
  evidenceLinks: [],
};

function contract(overrides: Partial<KPIContractVersion> = {}): KPIContractVersion {
  return {
    ...base,
    id: 'contract-1',
    kpiConceptId: 'kpi-1',
    version: 1,
    definition: 'Definition',
    numerator: null,
    denominator: null,
    inclusions: [],
    exclusions: [],
    filters: [],
    grain: 'day',
    timeBasis: 'date',
    unit: 'count',
    format: '0',
    limitations: [],
    approverId: null,
    lifecycle: 'APPROVED',
    immutable: true,
    validFrom: '2026-01-01',
    validTo: null,
    systemFrom: now,
    systemTo: null,
    ...overrides,
  };
}

function variant(overrides: Partial<KPIVariant> = {}): KPIVariant {
  return {
    ...base,
    id: 'variant-1',
    kpiConceptId: 'kpi-1',
    type: 'GEOGRAPHIC',
    name: 'Canada',
    scopePredicate: { region: 'Canada' },
    changedClauses: ['exclusions'],
    businessJustification: 'Required policy.',
    ownerId: 'owner',
    approverId: 'approver',
    precedence: 50,
    lifecycle: 'APPROVED',
    validFrom: '2026-01-01',
    validTo: null,
    systemFrom: now,
    systemTo: null,
    ...overrides,
  };
}

function sandbox(overrides: Partial<SandboxMetric> = {}): SandboxMetric {
  return {
    ...base,
    id: 'sandbox-1',
    type: 'SIMULATION',
    name: 'Simulation',
    purpose: 'Test',
    audience: ['Finance'],
    sourceKpiId: 'kpi-1',
    formulaReference: 'fixture',
    ownerId: 'owner',
    startsAt: '2026-08-01T00:00:00.000Z',
    expiresAt: '2026-09-01T00:00:00.000Z',
    successCriteria: 'Useful',
    promotionCriteria: 'Approved',
    disposalRule: 'Archive',
    lifecycle: 'ACTIVE',
    trustZone: 'SANDBOX',
    productionConsumptionCount: 0,
    ...overrides,
  };
}

describe('temporal governance', () => {
  it('evaluates inclusive dates and ranges', () => {
    expect(containsDate({ validFrom: '2026-01-01', validTo: '2026-01-31' }, '2026-01-31')).toBe(
      true,
    );
    expect(containsDate({ validFrom: '2026-01-01', validTo: null }, '2027-01-01')).toBe(true);
    expect(containsDate({ validFrom: '2026-01-01', validTo: '2026-01-31' }, '2025-12-31')).toBe(
      false,
    );
    expect(
      rangesOverlap(
        { validFrom: '2026-01-01', validTo: null },
        { validFrom: '2030-01-01', validTo: null },
      ),
    ).toBe(true);
    expect(
      rangesOverlap(
        { validFrom: '2026-01-01', validTo: '2026-01-31' },
        { validFrom: '2026-02-01', validTo: null },
      ),
    ).toBe(false);
  });

  it('detects overlapping base versions', () => {
    expect(() =>
      assertNoBaseVersionOverlap([
        contract({ id: 'a', validTo: '2026-06-30' }),
        contract({ id: 'b', version: 2, validFrom: '2026-06-30' }),
      ]),
    ).toThrow(GovernanceConflictError);
    expect(() =>
      assertNoBaseVersionOverlap([
        contract({ id: 'a', validTo: '2026-06-30' }),
        contract({ id: 'b', version: 2, validFrom: '2026-07-01' }),
      ]),
    ).not.toThrow();
  });

  it('resolves an approved base and highest precedence matching variant', () => {
    expect(matchesScope({ region: ['Canada', 'USA'] }, { region: 'Canada' })).toBe(true);
    expect(matchesScope({ region: 'Canada' }, {})).toBe(false);
    const result = resolveKpiForContext({
      versions: [contract()],
      variants: [variant(), variant({ id: 'high', precedence: 80 })],
      date: '2026-08-04',
      context: { region: 'Canada' },
    });
    expect(result.variant?.id).toBe('high');
    expect(result.explanation).toHaveLength(2);
  });

  it('fails closed on missing, multiple, and equal-precedence definitions', () => {
    expect(() =>
      resolveKpiForContext({ versions: [], variants: [], date: '2026-08-04', context: {} }),
    ).toThrow('No approved');
    expect(() =>
      resolveKpiForContext({
        versions: [contract({ id: 'a' }), contract({ id: 'b' })],
        variants: [],
        date: '2026-08-04',
        context: {},
      }),
    ).toThrow('Multiple approved');
    expect(() =>
      resolveKpiForContext({
        versions: [contract()],
        variants: [variant({ id: 'a' }), variant({ id: 'b' })],
        date: '2026-08-04',
        context: { region: 'Canada' },
      }),
    ).toThrow('Equal-precedence');
  });
});

describe('governance rules', () => {
  it('makes approved contracts immutable', () => {
    const approved = approveContract(
      contract({ id: 'draft', lifecycle: 'DRAFT', immutable: false }),
      approval,
    );
    expect(approved).toMatchObject({
      lifecycle: 'APPROVED',
      immutable: true,
      approverId: 'approver',
    });
    expect(() => approveContract(approved, approval)).toThrow('immutable');
    expect(() => approveContract(contract({ id: 'other', immutable: false }), approval)).toThrow(
      'does not reference',
    );
    expect(() =>
      approveContract(contract({ id: 'draft', immutable: false }), {
        ...approval,
        decision: 'REJECTED',
      }),
    ).toThrow('Only an approval');
  });

  it('requires changed clauses, expiry for exceptions, and no equal-precedence overlap', () => {
    expect(() => validateVariant(variant({ changedClauses: [] }), [])).toThrow('changed clause');
    expect(() => validateVariant(variant({ type: 'EXCEPTION', validTo: null }), [])).toThrow(
      'expiry',
    );
    expect(() =>
      validateVariant(variant({ id: 'candidate' }), [variant({ id: 'existing' })]),
    ).toThrow('Governance conflict');
    expect(() =>
      validateVariant(variant({ id: 'candidate', precedence: 80 }), [variant({ id: 'existing' })]),
    ).not.toThrow();
  });

  it('keeps sandbox promotion in draft and evaluates expiry states', () => {
    expect(sandboxState(sandbox(), '2026-07-01T00:00:00.000Z')).toBe('SCHEDULED');
    expect(sandboxState(sandbox(), '2026-08-05T00:00:00.000Z')).toBe('ACTIVE');
    expect(sandboxState(sandbox(), '2026-08-25T00:00:00.000Z')).toBe('EXPIRING');
    expect(sandboxState(sandbox(), '2026-09-01T00:00:00.000Z')).toBe('EXPIRED');
    expect(sandboxState(sandbox({ lifecycle: 'ARCHIVED' }), '2026-08-05T00:00:00.000Z')).toBe(
      'CLOSED',
    );
    expect(promoteSandboxToDraft(sandbox())).toEqual(
      expect.objectContaining({ lifecycle: 'DRAFT', inheritedEndorsement: false }),
    );
    expect(() => promoteSandboxToDraft(sandbox({ lifecycle: 'EXPIRED' as never }))).toThrow(
      'Only an active',
    );
  });
});

describe('scan jobs and repository', () => {
  const job: ScanJob = {
    ...base,
    id: 'scan-1',
    scopeId: 'scope-1',
    type: 'INITIAL',
    status: 'QUEUED',
    stage: 'RESOLVING_SCOPE',
    progress: 0,
    attempt: 0,
    maxAttempts: 5,
    nextAttemptAt: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    watermark: null,
    startedBy: 'user',
    startedAt: null,
    completedAt: null,
    lastError: null,
  };
  const audit: AuditEvent = {
    ...base,
    id: 'audit-1',
    actorId: 'user',
    action: 'CREATED',
    subjectType: 'WORKSPACE_SCOPE',
    subjectId: 'scope-1',
    reason: null,
    before: null,
    after: null,
    occurredAt: now,
    correlationId: 'correlation',
  };
  const scope: WorkspaceScope = {
    ...base,
    id: 'scope-1',
    tenantId: 'tenant',
    name: 'Scope',
    revision: 1,
    status: 'ACTIVE',
    externalDependencyPolicy: 'STRICT',
    createdBy: 'user',
  };
  const entry: WorkspaceScopeEntry = {
    ...base,
    id: 'entry-1',
    scopeId: 'scope-1',
    workspaceId: '6e335e92-a2a2-4b5a-970a-bd6a89fbb765',
    inputName: 'Finance',
    displayNameAtSelection: 'Finance',
    currentDisplayName: 'Finance',
    state: 'ACTIVE',
    selectedBy: 'user',
  };

  it('transitions jobs forward and calculates bounded exponential retries', () => {
    const running = transitionScanJob(job, { status: 'RUNNING', progress: 15 }, now);
    expect(running.startedAt).toBe(now);
    const complete = transitionScanJob(
      running,
      { status: 'COMPLETED', stage: 'COMPLETE', progress: 100 },
      now,
    );
    expect(complete.completedAt).toBe(now);
    expect(() => transitionScanJob(complete, { status: 'RUNNING' }, now)).toThrow('Terminal');
    expect(() =>
      transitionScanJob(running, { status: 'RUNNING', stage: 'RESOLVING_SCOPE' }, now),
    ).not.toThrow();
    expect(() =>
      transitionScanJob(
        { ...running, stage: 'INVENTORYING_ITEMS' },
        { status: 'RUNNING', stage: 'RESOLVING_SCOPE' },
        now,
      ),
    ).toThrow('backward');
    expect(() => transitionScanJob(running, { status: 'RUNNING', progress: 101 }, now)).toThrow(
      'between',
    );
    expect(retryDelayMs(1, 1000, 0)).toBe(1000);
    expect(retryDelayMs(2, 1000, 0.5)).toBe(3000);
    expect(retryDelayMs(20, 1000, 0)).toBe(128000);
    expect(() => retryDelayMs(0)).toThrow('start at one');
  });

  it('persists scopes, jobs, immutable contracts, sandbox, and audit events', async () => {
    const repository = new InMemoryRegistryRepository();
    await repository.createScope(scope, [entry], audit);
    expect(await repository.getScope('scope-1')).toEqual({ scope, entries: [entry] });
    expect(await repository.getScope('missing')).toBeNull();
    expect(await repository.listScopes()).toEqual([scope]);
    await expect(repository.createScope(scope, [entry], audit)).rejects.toThrow('already exists');
    await expect(
      repository.createScope(
        { ...scope, id: 'duplicate' },
        [entry, { ...entry, id: 'entry-2' }],
        audit,
      ),
    ).rejects.toThrow('only once');
    await repository.createScanJob(job, audit);
    expect(await repository.getScanJob(job.id)).toEqual(job);
    expect(await repository.listScanJobs(scope.id)).toHaveLength(1);
    await expect(
      repository.createScanJob({ ...job, id: 'bad', scopeId: 'missing' }, audit),
    ).rejects.toThrow('does not exist');
    await repository.updateScanJob({ ...job, progress: 10 });
    await expect(repository.updateScanJob({ ...job, id: 'missing' })).rejects.toThrow(
      'does not exist',
    );
    await repository.saveContractVersion(contract(), audit);
    await expect(
      repository.saveContractVersion(contract({ definition: 'Changed' }), audit),
    ).rejects.toThrow('immutable');
    await repository.saveVariant(variant(), audit);
    expect(await repository.listVariants('kpi-1')).toHaveLength(1);
    await repository.saveSandboxMetric(sandbox(), audit);
    expect(await repository.listSandboxMetrics()).toHaveLength(1);
    await repository.saveApproval({ ...approval, subjectId: 'contract-1' }, audit);
    expect(await repository.listAuditEvents()).not.toHaveLength(0);
  });
});
