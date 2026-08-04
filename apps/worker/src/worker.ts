import type { ScanJob } from '@metricgraph/contracts';
import { retryDelayMs, transitionScanJob } from '@metricgraph/domain';
import type { FabricProviderSet } from '@metricgraph/fabric-connector';
import type { PostgresScanJobStore } from './job-store.js';

type ScanJobStore = Pick<
  PostgresScanJobStore,
  | 'claim'
  | 'update'
  | 'renewLease'
  | 'listScopeWorkspaceIds'
  | 'listBatches'
  | 'createBatch'
  | 'updateBatch'
  | 'isCancelled'
  | 'persistScanResult'
>;

const scannerRequest = {
  lineage: true,
  datasetSchema: true,
  datasetExpressions: true,
  datasourceDetails: false,
  artifactUsers: false,
};

export class ScanWorker {
  constructor(
    private readonly store: ScanJobStore,
    private readonly providers: FabricProviderSet,
    private readonly workerId: string,
  ) {}

  async runOnce(): Promise<boolean> {
    const job = await this.store.claim(this.workerId);
    if (!job) return false;
    try {
      await this.execute(job);
    } catch (error) {
      const attempt = job.attempt + 1;
      const now = new Date();
      const terminal = attempt >= job.maxAttempts;
      const failed: ScanJob = {
        ...job,
        status: terminal ? 'FAILED' : 'RETRY_SCHEDULED',
        attempt,
        nextAttemptAt: terminal
          ? null
          : new Date(now.getTime() + retryDelayMs(attempt, 1_000, Math.random())).toISOString(),
        leaseOwner: null,
        leaseExpiresAt: null,
        lastError: error instanceof Error ? error.message : 'Unknown scan error.',
        completedAt: terminal ? now.toISOString() : null,
        updatedAt: now.toISOString(),
      };
      await this.store.update(failed);
    }
    return true;
  }

  private async execute(job: ScanJob): Promise<void> {
    const now = new Date().toISOString();
    const running = transitionScanJob(
      job,
      { status: 'RUNNING', stage: 'INVENTORYING_ITEMS', progress: 15, error: null },
      now,
    );
    await this.store.update(running);
    const scopeIds = await this.store.listScopeWorkspaceIds(job.scopeId);
    if (scopeIds.length === 0) throw new Error('The workspace scope has no active entries.');
    const workspaceBatches = Array.from({ length: Math.ceil(scopeIds.length / 100) }, (_, index) =>
      scopeIds.slice(index * 100, index * 100 + 100),
    );
    const persistedBatches = await this.store.listBatches(job.id);
    let completedWithGaps = persistedBatches.some(({ status }) => status === 'COMPLETED_WITH_GAPS');
    for (const [index, workspaceIds] of workspaceBatches.entries()) {
      const existing = persistedBatches.find(
        (candidate) =>
          candidate.workspaceIds.length === workspaceIds.length &&
          candidate.workspaceIds.every(
            (workspaceId, itemIndex) => workspaceId === workspaceIds[itemIndex],
          ),
      );
      if (existing?.status === 'COMPLETED' || existing?.status === 'COMPLETED_WITH_GAPS') continue;
      let batch = existing;
      let scanId =
        batch?.status === 'RUNNING' && batch.providerScanId ? batch.providerScanId : null;
      if (!scanId) {
        batch = await this.store.createBatch(job.id, workspaceIds);
        const scan = await this.providers.metadataScanner.startScan({
          workspaceIds,
          ...scannerRequest,
        });
        scanId = scan.scanId;
        await this.store.updateBatch(batch.id, { providerScanId: scanId, status: 'RUNNING' });
      }
      if (!batch) throw new Error('Scan batch state could not be established.');
      let status = await this.providers.metadataScanner.getScanStatus(scanId);
      for (
        let poll = 0;
        (status.status === 'NotStarted' || status.status === 'Running') && poll < 120;
        poll += 1
      ) {
        if (await this.store.isCancelled(job.id)) {
          await this.store.updateBatch(batch.id, { status: 'CANCELLED' });
          return;
        }
        await this.store.renewLease(job.id, this.workerId);
        await new Promise((resolve) =>
          setTimeout(resolve, this.providers.mode === 'synthetic' ? 25 : 30_000),
        );
        status = await this.providers.metadataScanner.getScanStatus(scanId);
      }
      if (status.status !== 'Succeeded') {
        await this.store.updateBatch(batch.id, {
          status: 'FAILED',
          errorCode: status.status,
        });
        throw new Error(status.error ?? `Scanner ended in ${status.status}.`);
      }
      const result = await this.providers.metadataScanner.getScanResult(scanId);
      await this.store.persistScanResult(running, result);
      const batchHasGaps = result.errors.length > 0 || result.coverage !== 'COMPLETE';
      completedWithGaps ||= batchHasGaps;
      await this.store.updateBatch(batch.id, {
        status: batchHasGaps ? 'COMPLETED_WITH_GAPS' : 'COMPLETED',
        errorCode: batchHasGaps ? 'COVERAGE_GAP' : null,
      });
      await this.store.update({
        ...running,
        progress: Math.round(((index + 1) / workspaceBatches.length) * 90),
        updatedAt: new Date().toISOString(),
      });
    }
    const complete = transitionScanJob(
      running,
      {
        status: completedWithGaps ? 'COMPLETED_WITH_GAPS' : 'COMPLETED',
        stage: 'COMPLETE',
        progress: 100,
      },
      new Date().toISOString(),
    );
    complete.leaseOwner = null;
    complete.leaseExpiresAt = null;
    complete.watermark = new Date().toISOString();
    await this.store.update(complete);
  }
}
