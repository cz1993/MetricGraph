import type { ScanJob } from '@metricgraph/contracts';
import { retryDelayMs, transitionScanJob } from '@metricgraph/domain';
import {
  PbirVisualUsageProvider,
  modelRelationships,
  type MetadataScanResult,
  type FabricProviderSet,
} from '@metricgraph/fabric-connector';
import type { PostgresScanJobStore, ReportEvidence } from './job-store.js';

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
  | 'stageBatch'
  | 'publishBatches'
>;

const scannerRequest = {
  lineage: true,
  datasetSchema: true,
  datasetExpressions: true,
  datasourceDetails: true,
  artifactUsers: false,
};

export class ScanWorker {
  constructor(
    private readonly store: ScanJobStore,
    private readonly providers: FabricProviderSet,
    private readonly workerId: string,
  ) {}

  private async collectRelationships(
    jobId: string,
    result: MetadataScanResult,
    workspaceIds: string[],
  ) {
    if (
      !this.providers.semanticModelDefinitions ||
      !this.providers.capabilities.isAvailable('SEMANTIC_MODEL_DEFINITION')
    )
      return;
    result.modelRelationships = [];
    for (const workspace of result.workspaces) {
      const row = workspace as { id?: unknown; datasets?: unknown[] };
      if (
        typeof row?.id !== 'string' ||
        !workspaceIds.includes(row.id) ||
        !Array.isArray(row.datasets)
      )
        continue;
      for (const dataset of row.datasets) {
        const id = (dataset as { id?: unknown })?.id;
        if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) continue;
        await this.store.renewLease(jobId, this.workerId);
        try {
          const definition =
            await this.providers.semanticModelDefinitions.getSemanticModelDefinition(row.id, id);
          result.modelRelationships.push({
            workspaceId: row.id,
            datasetId: id,
            ...modelRelationships(definition),
          });
        } catch {
          result.modelRelationships.push({
            workspaceId: row.id,
            datasetId: id,
            relationships: [],
            complete: false,
          });
        }
      }
    }
  }

  private async collectReportEvidence(
    jobId: string,
    result: {
      workspaces: unknown[];
    },
    workspaceIds: string[],
  ): Promise<ReportEvidence[]> {
    const reports = result.workspaces.flatMap((workspace) => {
      if (!workspace || typeof workspace !== 'object') return [];
      const row = workspace as { id?: unknown; reports?: unknown[] };
      if (
        typeof row.id !== 'string' ||
        !workspaceIds.includes(row.id) ||
        !Array.isArray(row.reports)
      )
        return [];
      return row.reports.flatMap((report) => {
        if (!report || typeof report !== 'object') return [];
        const item = report as { id?: unknown; reportType?: unknown };
        return typeof item.id === 'string'
          ? [{ workspaceId: row.id as string, reportId: item.id, format: item.reportType }]
          : [];
      });
    });
    if (reports.length === 0) return [];
    const capability = this.providers.capabilities.get('REPORT_VISUAL_BINDINGS');
    if (!this.providers.capabilities.isAvailable('REPORT_VISUAL_BINDINGS')) {
      return reports.map(({ workspaceId, reportId }) => ({
        workspaceId,
        reportId,
        coverage: 'UNAVAILABLE',
        limitation: capability?.limitation ?? 'Report visual bindings are unavailable.',
        observations: [],
      }));
    }
    const parser = new PbirVisualUsageProvider();
    const evidence: ReportEvidence[] = [];
    let renewedAt = Date.now();
    for (const report of reports) {
      if (Date.now() - renewedAt >= 15_000) {
        await this.store.renewLease(jobId, this.workerId);
        renewedAt = Date.now();
      }
      try {
        const definition = await this.providers.reportDefinitions.getReportDefinition(
          report.workspaceId,
          report.reportId,
          report.format === 'PBIRLegacy' ? 'PBIRLegacy' : 'PBIR',
        );
        const parsed = await parser.extractVisualUsage(definition);
        evidence.push({
          workspaceId: report.workspaceId,
          reportId: report.reportId,
          coverage: parsed.coverage,
          limitation: parsed.warnings.join(' ') || definition.limitation,
          observations: parsed.observations,
        });
      } catch (error) {
        evidence.push({
          workspaceId: report.workspaceId,
          reportId: report.reportId,
          coverage: 'UNAVAILABLE',
          limitation:
            error instanceof Error ? error.message : 'Report definition enrichment failed.',
          observations: [],
        });
      }
    }
    return evidence;
  }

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
      await this.store.update(failed, this.workerId);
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
    await this.store.update(running, this.workerId);
    const scopeIds = await this.store.listScopeWorkspaceIds(job.scopeId);
    if (scopeIds.length === 0) throw new Error('The workspace scope has no active entries.');
    const workspaceBatches = Array.from({ length: Math.ceil(scopeIds.length / 100) }, (_, index) =>
      scopeIds.slice(index * 100, index * 100 + 100),
    );
    const persistedBatches = await this.store.listBatches(job.id);
    const selected: string[] = [];
    let completedWithGaps = false;
    for (const [index, workspaceIds] of workspaceBatches.entries()) {
      const attempts = persistedBatches.filter(
        (candidate) =>
          candidate.workspaceIds.length === workspaceIds.length &&
          candidate.workspaceIds.every(
            (workspaceId, itemIndex) => workspaceId === workspaceIds[itemIndex],
          ),
      );
      const saved = attempts.findLast(
        (b) => b.status === 'COMPLETED' || b.status === 'COMPLETED_WITH_GAPS',
      );
      if (saved) {
        selected.push(saved.id);
        completedWithGaps ||= saved.status === 'COMPLETED_WITH_GAPS';
        continue;
      }
      let batch = attempts.findLast((b) => b.status === 'RUNNING' && b.providerScanId);
      let scanId =
        batch?.status === 'RUNNING' && batch.providerScanId ? batch.providerScanId : null;
      if (!scanId) {
        batch = await this.store.createBatch(job.id, workspaceIds, this.workerId);
        const scan = await this.providers.metadataScanner.startScan({
          workspaceIds,
          ...scannerRequest,
        });
        scanId = scan.scanId;
        await this.store.updateBatch(
          batch.id,
          { providerScanId: scanId, status: 'RUNNING' },
          this.workerId,
        );
      }
      if (!batch) throw new Error('Scan batch state could not be established.');
      let status = await this.providers.metadataScanner.getScanStatus(scanId);
      for (
        let poll = 0;
        (status.status === 'NotStarted' || status.status === 'Running') && poll < 120;
        poll += 1
      ) {
        if (await this.store.isCancelled(job.id)) return;
        await this.store.renewLease(job.id, this.workerId);
        await new Promise((resolve) =>
          setTimeout(resolve, this.providers.mode === 'synthetic' ? 25 : 30_000),
        );
        status = await this.providers.metadataScanner.getScanStatus(scanId);
      }
      if (status.status !== 'Succeeded') {
        await this.store.updateBatch(
          batch.id,
          {
            status: 'FAILED',
            errorCode: status.status,
          },
          this.workerId,
        );
        throw new Error(status.error ?? `Scanner ended in ${status.status}.`);
      }
      const result = await this.providers.metadataScanner.getScanResult(scanId);
      await this.store.update(
        {
          ...running,
          stage: 'ENRICHING_REPORT_USAGE',
          progress: Math.round(15 + ((index + 0.5) / workspaceBatches.length) * 75),
          updatedAt: new Date().toISOString(),
        },
        this.workerId,
      );
      await this.collectRelationships(job.id, result, workspaceIds);
      const reportEvidence = await this.collectReportEvidence(job.id, result, workspaceIds);
      const statusCode = await this.store.stageBatch(running, batch, result, reportEvidence);
      selected.push(batch.id);
      completedWithGaps ||= statusCode === 'COMPLETED_WITH_GAPS';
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
    await this.store.publishBatches(complete, this.workerId, selected);
  }
}
