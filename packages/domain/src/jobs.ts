import type { ScanJob, ScanJobStatus, ScanStage } from '@metricgraph/contracts';

const stageOrder: ScanStage[] = [
  'RESOLVING_SCOPE',
  'INVENTORYING_ITEMS',
  'READING_SEMANTIC_METADATA',
  'ENRICHING_REPORT_USAGE',
  'PROJECTING_GRAPH',
  'CLASSIFYING_MEASURES',
  'CREATING_REVIEW_CASES',
  'COMPLETE',
];

export function transitionScanJob(
  job: ScanJob,
  next: { status: ScanJobStatus; stage?: ScanStage; progress?: number; error?: string | null },
  now: string,
): ScanJob {
  const nextStage = next.stage ?? job.stage;
  if (
    stageOrder.indexOf(nextStage) < stageOrder.indexOf(job.stage) &&
    next.status !== 'RETRY_SCHEDULED'
  ) {
    throw new Error('A scan job cannot move backward unless a retry is scheduled.');
  }
  if (job.status === 'COMPLETED' || job.status === 'CANCELLED') {
    throw new Error(`Terminal scan job ${job.id} cannot transition.`);
  }
  const progress = next.progress ?? job.progress;
  if (progress < 0 || progress > 100) throw new Error('Scan progress must be between 0 and 100.');
  return {
    ...job,
    status: next.status,
    stage: nextStage,
    progress,
    lastError: next.error === undefined ? job.lastError : next.error,
    startedAt: job.startedAt ?? (next.status === 'RUNNING' ? now : null),
    completedAt:
      next.status === 'COMPLETED' || next.status === 'COMPLETED_WITH_GAPS' ? now : job.completedAt,
    updatedAt: now,
  };
}

export function retryDelayMs(attempt: number, baseMs = 1_000, jitter = 0): number {
  if (attempt < 1) throw new Error('Retry attempts start at one.');
  const boundedAttempt = Math.min(attempt, 8);
  const delay = baseMs * 2 ** (boundedAttempt - 1);
  return Math.round(delay + delay * Math.max(0, Math.min(jitter, 1)));
}
