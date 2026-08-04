import type {
  ClassificationResult,
  ContextSlice,
  GraphViewModel,
  KPIConcept,
  KPIContractVersion,
  KPIProjection,
  KPIVariant,
  ImplementationBinding,
  ObservedMeasure,
  ReconciliationCase,
  SandboxMetric,
  ScanJob,
  ScopePreflight,
  WorkspaceScope,
  ResolvedWorkspace,
} from '@metricgraph/contracts';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const contentHeaders = init?.body ? { 'content-type': 'application/json' } : {};
  const response = await fetch(path, {
    ...init,
    headers: { ...contentHeaders, ...init?.headers },
  });
  const payload = (await response.json()) as T & { message?: string };
  if (!response.ok)
    throw new ApiError(payload.message ?? `Request failed (${response.status}).`, response.status);
  return payload;
}

export interface OverviewData {
  estate: {
    workspaces: number;
    semanticModels: number;
    reports: number;
    measures: number;
    kpis: number;
  };
  attention: {
    pendingReviews: number;
    conflicts: number;
    expiringSandbox: number;
    coverageGaps: number;
  };
  coverage: {
    inventory: number;
    semanticMetadata: number;
    visualUsage: number;
    dependency: number;
    limitations: string[];
  };
  recentActivity: Array<{
    id: string;
    action: string;
    subjectType: string;
    occurredAt: string;
    actorId: string;
  }>;
}

export interface KPIRecordData {
  concept: KPIConcept;
  versions: KPIContractVersion[];
  variants: KPIVariant[];
  projections: KPIProjection[];
  contextSlices: ContextSlice[];
  implementationBindings: ImplementationBinding[];
  relatedMeasures: ObservedMeasure[];
  activeResolution: unknown;
}

export interface ReviewCaseView extends ReconciliationCase {
  left?: ObservedMeasure;
  right?: ObservedMeasure;
}

export interface MeasureView extends ObservedMeasure {
  classification: ClassificationResult | null;
}

export interface SandboxView extends SandboxMetric {
  expiryState: string;
}

export interface GovernanceScore {
  key: string;
  label: string;
  numerator: number;
  denominator: number;
  score: number;
}

export interface CapabilityView {
  capability: string;
  state: string;
  provider: string;
  limitation: string | null;
}

export type ResolutionView = ResolvedWorkspace;

export const queries = {
  overview: () => api<OverviewData>('/api/v1/overview'),
  kpis: () => api<{ items: KPIConcept[] }>('/api/v1/kpis'),
  kpi: (id: string) => api<KPIRecordData>(`/api/v1/kpis/${id}`),
  measures: () => api<{ items: MeasureView[] }>('/api/v1/measures'),
  reviews: () => api<{ items: ReviewCaseView[] }>('/api/v1/review-cases'),
  sandbox: () => api<{ items: SandboxView[] }>('/api/v1/sandbox'),
  governance: () => api<{ scores: GovernanceScore[] }>('/api/v1/governance-health'),
  capabilities: () =>
    api<{ provider: string; capabilities: CapabilityView[]; liveTenantValidated: boolean }>(
      '/api/v1/connections/capabilities',
    ),
  scopes: () => api<{ items: WorkspaceScope[] }>('/api/v1/scopes'),
  graph: (focus: string, lens: string, depth: number) =>
    api<GraphViewModel>(`/api/v1/graph/${focus}?lens=${lens}&depth=${depth}&limit=120`),
  resolve: (names: string[]) =>
    api<{ items: ResolutionView[] }>('/api/v1/connections/fabric/resolve', {
      method: 'POST',
      body: JSON.stringify({ names }),
    }),
  preflight: (workspaceIds: string[]) =>
    api<ScopePreflight>('/api/v1/connections/fabric/preflight', {
      method: 'POST',
      body: JSON.stringify({ workspaceIds }),
    }),
  createScope: (input: {
    name: string;
    tenantId: string;
    workspaceIds: string[];
    inputNames: string[];
    externalDependencyPolicy: string;
  }) =>
    api<{ item: WorkspaceScope }>('/api/v1/scopes', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  startScan: (scopeId: string) =>
    api<{ item: ScanJob }>(`/api/v1/scopes/${scopeId}/scans`, { method: 'POST' }),
  scan: (jobId: string) => api<{ item: ScanJob }>(`/api/v1/scans/${jobId}`),
  decideReview: (id: string, reason: string) =>
    api<{ item: ReconciliationCase }>(`/api/v1/review-cases/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({
        subjectType: 'RECONCILIATION_CASE',
        subjectId: id,
        decision: 'APPROVED',
        reason,
        evidenceLinks: [],
      }),
    }),
  promoteSandbox: (sandboxMetricId: string, proposedName: string, rationale: string) =>
    api<{ draft: SandboxMetric; rationale: string }>('/api/v1/sandbox/promote', {
      method: 'POST',
      body: JSON.stringify({ sandboxMetricId, proposedName, rationale }),
    }),
  closeSandbox: (id: string, action: 'archive' | 'dispose', reason: string) =>
    api<{ item: SandboxMetric }>(`/api/v1/sandbox/${id}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
};
