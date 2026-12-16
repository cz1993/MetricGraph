import type { ScanJob } from '@metricgraph/contracts';
import type { FabricProviderSet } from '@metricgraph/fabric-connector';
import type { PostgresScanJobStore } from './job-store.js';
import { ScanWorker } from './worker.js';

function queuedJob(): ScanJob {
  return {
    id: 'scan-1',
    scopeId: 'scope-1',
    type: 'INITIAL',
    status: 'QUEUED',
    stage: 'RESOLVING_SCOPE',
    progress: 0,
    attempt: 0,
    maxAttempts: 5,
    nextAttemptAt: null,
    leaseOwner: 'worker-1',
    leaseExpiresAt: '2026-08-04T05:01:00.000Z',
    watermark: null,
    startedBy: 'tester',
    startedAt: null,
    completedAt: null,
    lastError: null,
    createdAt: '2026-08-04T05:00:00.000Z',
    updatedAt: '2026-08-04T05:00:00.000Z',
  };
}

describe('ScanWorker', () => {
  it('resumes completed 100-workspace batches and records partial coverage', async () => {
    const job = queuedJob();
    const workspaceIds = Array.from({ length: 101 }, (_, index) => `workspace-${index + 1}`);
    const updates: ScanJob[] = [];
    const store = {
      claim: vi.fn().mockResolvedValue(job),
      update: vi.fn(async (updated: ScanJob) => {
        updates.push(structuredClone(updated));
      }),
      renewLease: vi.fn(),
      listScopeWorkspaceIds: vi.fn().mockResolvedValue(workspaceIds),
      listBatches: vi.fn().mockResolvedValue([
        {
          id: 'batch-1',
          providerScanId: 'provider-1',
          status: 'COMPLETED',
          workspaceIds: workspaceIds.slice(0, 100),
          errorCode: null,
        },
      ]),
      createBatch: vi.fn().mockResolvedValue({
        id: 'batch-2',
        providerScanId: null,
        status: 'STARTING',
        workspaceIds: workspaceIds.slice(100),
        errorCode: null,
      }),
      updateBatch: vi.fn(),
      isCancelled: vi.fn().mockResolvedValue(false),
      stageBatch: vi.fn().mockResolvedValue('COMPLETED_WITH_GAPS'),
      publishBatches: vi.fn(),
    } satisfies Pick<
      PostgresScanJobStore,
      | 'claim'
      | 'update'
      | 'renewLease'
      | 'listScopeWorkspaceIds'
      | 'listBatches'
      | 'createBatch'
      | 'updateBatch'
      | 'isCancelled'
      | 'stageBatch'
      | 'publishBatches'
    >;
    const scanner = {
      startScan: vi.fn().mockResolvedValue({ scanId: 'provider-2' }),
      getScanStatus: vi.fn().mockResolvedValue({
        scanId: 'provider-2',
        status: 'Succeeded',
        error: null,
      }),
      getScanResult: vi.fn().mockResolvedValue({
        scanId: 'provider-2',
        workspaces: [{ id: 'workspace-101', name: 'Last' }],
        coverage: 'PARTIAL',
        errors: [{ workspaceId: null, code: 'VISUAL_GAP', message: 'Definitions unavailable.' }],
      }),
    };
    const providers = {
      mode: 'fabric',
      metadataScanner: scanner,
    } as unknown as FabricProviderSet;

    expect(await new ScanWorker(store, providers, 'worker-1').runOnce()).toBe(true);
    expect(scanner.startScan).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceIds: ['workspace-101'] }),
    );
    expect(store.stageBatch).toHaveBeenCalledTimes(1);
    expect(store.publishBatches).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'COMPLETED_WITH_GAPS',
        stage: 'COMPLETE',
        progress: 100,
        leaseOwner: null,
      }),
      'worker-1',
      ['batch-1', 'batch-2'],
    );
    expect(updates.every((update) => update.status === 'RUNNING')).toBe(true);
  });
});
