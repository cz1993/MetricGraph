import type { ScanJob } from '@metricgraph/contracts';
import type { MetadataScanResult } from '@metricgraph/fabric-connector';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

export interface ScanBatchRecord {
  id: string;
  providerScanId: string | null;
  status: string;
  workspaceIds: string[];
  errorCode: string | null;
}

interface ScannerWorkspace {
  id: string;
  name: string;
  capacityId?: string;
  domainId?: string;
  state?: string;
  datasets?: ScannerDataset[];
  reports?: ScannerReport[];
}

interface ScannerDataset {
  id: string;
  name: string;
  description?: string;
  configuredBy?: string;
  endorsementDetails?: { endorsement?: string };
  sensitivityLabel?: { labelId?: string };
  tables?: ScannerTable[];
}

interface ScannerTable {
  name: string;
  measures?: ScannerMeasure[];
}

interface ScannerMeasure {
  name: string;
  expression?: string;
  description?: string;
  formatString?: string;
  isHidden?: boolean;
}

interface ScannerReport {
  id: string;
  name: string;
  datasetId?: string;
  datasetWorkspaceId?: string;
  reportType?: string;
  configuredBy?: string;
  endorsementDetails?: { endorsement?: string };
  sensitivityLabel?: { labelId?: string };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function scannerWorkspaces(result: MetadataScanResult): ScannerWorkspace[] {
  return result.workspaces.filter((workspace): workspace is ScannerWorkspace => {
    if (!isRecord(workspace)) return false;
    return typeof workspace.id === 'string' && typeof workspace.name === 'string';
  });
}

function stableId(prefix: string, ...parts: string[]): string {
  return `${prefix}-${createHash('sha256').update(parts.join('\u001f')).digest('hex').slice(0, 24)}`;
}

function normalizedExpression(expression: string): string {
  return expression.replace(/\s+/g, ' ').trim();
}

function rowToScanJob(row: Record<string, unknown>): ScanJob {
  const optionalText = (value: unknown) => (typeof value === 'string' ? value : null);
  const optionalDate = (value: unknown) =>
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'string' || typeof value === 'number'
        ? new Date(value).toISOString()
        : null;
  return {
    id: String(row.id),
    scopeId: String(row.scope_id),
    type: row.type as ScanJob['type'],
    status: row.status as ScanJob['status'],
    stage: row.stage as ScanJob['stage'],
    progress: Number(row.progress),
    attempt: Number(row.attempt),
    maxAttempts: Number(row.max_attempts),
    nextAttemptAt: optionalDate(row.next_attempt_at),
    leaseOwner: optionalText(row.lease_owner),
    leaseExpiresAt: optionalDate(row.lease_expires_at),
    watermark: optionalText(row.watermark),
    startedBy: String(row.started_by),
    startedAt: optionalDate(row.started_at),
    completedAt: optionalDate(row.completed_at),
    lastError: optionalText(row.last_error),
    createdAt: new Date(String(row.created_at)).toISOString(),
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  };
}

export class PostgresScanJobStore {
  constructor(private readonly pool: Pool) {}

  async claim(workerId: string, leaseSeconds = 60): Promise<ScanJob | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const selected = await client.query<Record<string, unknown>>(
        `SELECT * FROM scan_jobs
         WHERE (
           (status IN ('QUEUED', 'RETRY_SCHEDULED')
             AND (next_attempt_at IS NULL OR next_attempt_at <= now()))
           OR (status = 'RUNNING' AND lease_expires_at < now())
         )
         ORDER BY created_at
         FOR UPDATE SKIP LOCKED
         LIMIT 1`,
      );
      const row = selected.rows[0];
      if (!row) {
        await client.query('COMMIT');
        return null;
      }
      const updated = await client.query<Record<string, unknown>>(
        `UPDATE scan_jobs
         SET status = 'RUNNING',
             lease_owner = $2,
             lease_expires_at = now() + ($3 * interval '1 second'),
             started_at = COALESCE(started_at, now()),
             updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [row.id, workerId, leaseSeconds],
      );
      await client.query('COMMIT');
      const claimed = updated.rows[0];
      return claimed ? rowToScanJob(claimed) : null;
    } catch (error) {
      await safeRollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  async update(job: ScanJob): Promise<void> {
    await this.pool.query(
      `UPDATE scan_jobs
       SET status = $2, stage = $3, progress = $4, attempt = $5,
           next_attempt_at = $6, lease_owner = $7, lease_expires_at = $8,
           watermark = $9, started_at = $10, completed_at = $11,
           last_error = $12, updated_at = $13
       WHERE id = $1`,
      [
        job.id,
        job.status,
        job.stage,
        job.progress,
        job.attempt,
        job.nextAttemptAt,
        job.leaseOwner,
        job.leaseExpiresAt,
        job.watermark,
        job.startedAt,
        job.completedAt,
        job.lastError,
        job.updatedAt,
      ],
    );
  }

  async renewLease(jobId: string, workerId: string, leaseSeconds = 60): Promise<void> {
    const result = await this.pool.query<{ id: string }>(
      `UPDATE scan_jobs
       SET lease_expires_at = now() + ($3 * interval '1 second'), updated_at = now()
       WHERE id = $1 AND status = 'RUNNING' AND lease_owner = $2
       RETURNING id`,
      [jobId, workerId, leaseSeconds],
    );
    if (result.rows.length !== 1) throw new Error(`Scan job ${jobId} lease is no longer owned.`);
  }

  async listScopeWorkspaceIds(scopeId: string): Promise<string[]> {
    const result = await this.pool.query<{ workspace_id: string }>(
      `SELECT workspace_id::text
       FROM workspace_scope_entries
       WHERE scope_id = $1 AND state = 'ACTIVE'
       ORDER BY created_at, id`,
      [scopeId],
    );
    return result.rows.map(({ workspace_id }) => workspace_id);
  }

  async listBatches(jobId: string): Promise<ScanBatchRecord[]> {
    const result = await this.pool.query<{
      id: string;
      provider_scan_id: string | null;
      status: string;
      workspace_ids: string[];
      error_code: string | null;
    }>(
      `SELECT id, provider_scan_id, status, workspace_ids, error_code
       FROM scan_batches
       WHERE scan_job_id = $1
       ORDER BY created_at, id`,
      [jobId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      providerScanId: row.provider_scan_id,
      status: row.status,
      workspaceIds: row.workspace_ids,
      errorCode: row.error_code,
    }));
  }

  async createBatch(jobId: string, workspaceIds: string[]): Promise<ScanBatchRecord> {
    const timestamp = new Date().toISOString();
    const batch: ScanBatchRecord = {
      id: `scan-batch-${crypto.randomUUID()}`,
      providerScanId: null,
      status: 'STARTING',
      workspaceIds,
      errorCode: null,
    };
    await this.pool.query(
      `INSERT INTO scan_batches
         (id, scan_job_id, workspace_ids, status, attempt, created_at, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, 0, $5, $5)`,
      [batch.id, jobId, JSON.stringify(workspaceIds), batch.status, timestamp],
    );
    return batch;
  }

  async updateBatch(
    batchId: string,
    input: { providerScanId?: string; status: string; errorCode?: string | null },
  ): Promise<void> {
    await this.pool.query(
      `UPDATE scan_batches
       SET provider_scan_id = COALESCE($2, provider_scan_id), status = $3,
           error_code = $4, updated_at = now()
       WHERE id = $1`,
      [batchId, input.providerScanId ?? null, input.status, input.errorCode ?? null],
    );
  }

  async isCancelled(jobId: string): Promise<boolean> {
    const result = await this.pool.query<{ status: string }>(
      'SELECT status FROM scan_jobs WHERE id = $1',
      [jobId],
    );
    return result.rows[0]?.status === 'CANCELLED';
  }

  async persistScanResult(job: ScanJob, result: MetadataScanResult): Promise<void> {
    const client = await this.pool.connect();
    const retrievedAt = new Date().toISOString();
    const payload = JSON.stringify(result.workspaces);
    const contentHash = createHash('sha256').update(payload).digest('hex');
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO scan_snapshots
           (id, scan_job_id, source_type, source_id, retrieved_at, content_hash,
            parser_version, api_version, normalized_payload, warnings, errors, created_at, updated_at)
         VALUES ($1, $2, 'POWER_BI_ADMIN_SCAN', $3, $4, $5, 'metricgraph-scanner-v1',
                 'powerbi-v1.0', $6::jsonb, '[]'::jsonb, $7::jsonb, $4, $4)
         ON CONFLICT (scan_job_id, source_type, source_id, content_hash) DO NOTHING`,
        [
          stableId('snapshot', job.id, result.scanId, contentHash),
          job.id,
          result.scanId,
          retrievedAt,
          contentHash,
          payload,
          JSON.stringify(result.errors),
        ],
      );

      const scope = await client.query<{ tenant_id: string }>(
        'SELECT tenant_id FROM workspace_scopes WHERE id = $1',
        [job.scopeId],
      );
      const tenantId = scope.rows[0]?.tenant_id;
      if (!tenantId) throw new Error(`Workspace scope ${job.scopeId} does not exist.`);

      for (const workspace of scannerWorkspaces(result)) {
        const provenance = {
          provider: 'POWER_BI_ADMIN_SCANNER',
          scanJobId: job.id,
          sourceId: workspace.id,
          observedAt: retrievedAt,
          coverageState: result.coverage,
        };
        await client.query(
          `INSERT INTO fabric_workspaces
             (id, tenant_id, workspace_id, display_name, capacity_id, domain_id, state,
              provenance, created_at, updated_at)
           VALUES ($1, $2, $3::uuid, $4, $5::uuid, $6::uuid, $7, $8::jsonb, $9, $9)
           ON CONFLICT (workspace_id) DO UPDATE SET
             display_name = EXCLUDED.display_name, capacity_id = EXCLUDED.capacity_id,
             domain_id = EXCLUDED.domain_id, state = EXCLUDED.state,
             provenance = EXCLUDED.provenance, updated_at = EXCLUDED.updated_at`,
          [
            stableId('fabric-workspace', workspace.id),
            tenantId,
            workspace.id,
            workspace.name,
            workspace.capacityId ?? null,
            workspace.domainId ?? null,
            workspace.state ?? 'Active',
            JSON.stringify(provenance),
            retrievedAt,
          ],
        );

        const modelIds = new Set((workspace.datasets ?? []).map(({ id }) => id));
        for (const dataset of workspace.datasets ?? []) {
          const semanticModelId = stableId('semantic-model', workspace.id, dataset.id);
          await client.query(
            `INSERT INTO semantic_models
               (id, workspace_id, source_id, name, description, endorsement, sensitivity_label,
                owner_id, provenance, created_at, updated_at)
             VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $10)
             ON CONFLICT (workspace_id, source_id) DO UPDATE SET
               name = EXCLUDED.name, description = EXCLUDED.description,
               endorsement = EXCLUDED.endorsement, sensitivity_label = EXCLUDED.sensitivity_label,
               owner_id = EXCLUDED.owner_id, provenance = EXCLUDED.provenance,
               updated_at = EXCLUDED.updated_at`,
            [
              semanticModelId,
              workspace.id,
              dataset.id,
              dataset.name,
              dataset.description ?? null,
              dataset.endorsementDetails?.endorsement ?? null,
              dataset.sensitivityLabel?.labelId ?? null,
              dataset.configuredBy ?? null,
              JSON.stringify({ ...provenance, sourceId: dataset.id }),
              retrievedAt,
            ],
          );
          for (const table of dataset.tables ?? []) {
            for (const measure of table.measures ?? []) {
              const expression = measure.expression ?? '';
              const sourceId = `${table.name}.${measure.name}`;
              await client.query(
                `INSERT INTO observed_measures
                   (id, semantic_model_id, source_id, table_name, name, description, expression,
                    normalized_expression, format_string, display_folder, hidden, expression_hash,
                    provenance, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10, $11, $12::jsonb, $13, $13)
                 ON CONFLICT (semantic_model_id, source_id) DO UPDATE SET
                   name = EXCLUDED.name, description = EXCLUDED.description,
                   expression = EXCLUDED.expression,
                   normalized_expression = EXCLUDED.normalized_expression,
                   format_string = EXCLUDED.format_string, hidden = EXCLUDED.hidden,
                   expression_hash = EXCLUDED.expression_hash, provenance = EXCLUDED.provenance,
                   updated_at = EXCLUDED.updated_at`,
                [
                  stableId('measure', workspace.id, dataset.id, sourceId),
                  semanticModelId,
                  sourceId,
                  table.name,
                  measure.name,
                  measure.description ?? null,
                  expression,
                  normalizedExpression(expression),
                  measure.formatString ?? null,
                  measure.isHidden ?? false,
                  createHash('sha256').update(normalizedExpression(expression)).digest('hex'),
                  JSON.stringify({ ...provenance, sourceId }),
                  retrievedAt,
                ],
              );
            }
          }
        }

        for (const report of workspace.reports ?? []) {
          const modelId =
            report.datasetId && modelIds.has(report.datasetId)
              ? stableId('semantic-model', workspace.id, report.datasetId)
              : null;
          await client.query(
            `INSERT INTO reports
               (id, workspace_id, semantic_model_id, source_id, name, format, endorsement,
                sensitivity_label, owner_id, provenance, created_at, updated_at)
             VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $11)
             ON CONFLICT (workspace_id, source_id) DO UPDATE SET
               semantic_model_id = EXCLUDED.semantic_model_id, name = EXCLUDED.name,
               format = EXCLUDED.format, endorsement = EXCLUDED.endorsement,
               sensitivity_label = EXCLUDED.sensitivity_label, owner_id = EXCLUDED.owner_id,
               provenance = EXCLUDED.provenance, updated_at = EXCLUDED.updated_at`,
            [
              stableId('report', workspace.id, report.id),
              workspace.id,
              modelId,
              report.id,
              report.name,
              report.reportType ?? null,
              report.endorsementDetails?.endorsement ?? null,
              report.sensitivityLabel?.labelId ?? null,
              report.configuredBy ?? null,
              JSON.stringify({ ...provenance, sourceId: report.id }),
              retrievedAt,
            ],
          );
          if (
            report.datasetId &&
            report.datasetWorkspaceId &&
            report.datasetWorkspaceId !== workspace.id
          ) {
            await client.query(
              `INSERT INTO external_evidence_boundaries
                 (id, scope_id, source_item_id, external_workspace_id, external_item_id,
                  boundary_type, status, evidence_only, provenance, created_at, updated_at)
               VALUES ($1, $2, $3, $4::uuid, $5, 'REFERENCED_MODEL', 'OBSERVED', true,
                       $6::jsonb, $7, $7)
               ON CONFLICT (id) DO UPDATE SET provenance = EXCLUDED.provenance,
                 updated_at = EXCLUDED.updated_at`,
              [
                stableId('external-boundary', job.scopeId, report.id, report.datasetId),
                job.scopeId,
                report.id,
                report.datasetWorkspaceId,
                report.datasetId,
                JSON.stringify({ ...provenance, evidenceOnly: true }),
                retrievedAt,
              ],
            );
          }
        }

        await client.query(
          `INSERT INTO coverage_observations
             (id, scan_job_id, subject_type, subject_id, inventory, semantic_metadata,
              visual_usage, dependency, restriction_reason, observed_at, created_at, updated_at)
           VALUES ($1, $2, 'WORKSPACE', $3, $4, $4, 'NOT_OBSERVED', $4, $5, $6, $6, $6)
           ON CONFLICT (id) DO UPDATE SET inventory = EXCLUDED.inventory,
             semantic_metadata = EXCLUDED.semantic_metadata, dependency = EXCLUDED.dependency,
             restriction_reason = EXCLUDED.restriction_reason,
             observed_at = EXCLUDED.observed_at, updated_at = EXCLUDED.updated_at`,
          [
            stableId('coverage', job.id, workspace.id),
            job.id,
            workspace.id,
            result.coverage,
            result.errors.length > 0 ? 'One or more scanner gaps were recorded.' : null,
            retrievedAt,
          ],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await safeRollback(client);
      throw error;
    } finally {
      client.release();
    }
  }
}

async function safeRollback(client: PoolClient): Promise<void> {
  try {
    await client.query('ROLLBACK');
  } catch {
    // The original transaction error remains authoritative.
  }
}
