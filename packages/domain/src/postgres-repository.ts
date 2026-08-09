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
import type { Pool, PoolClient } from 'pg';
import type { RegistryRepository } from './repository.js';

type Row = Record<string, unknown>;

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

function dateOnly(value: unknown): string {
  return (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);
}

function nullableIso(value: unknown): string | null {
  return value === null || value === undefined ? null : iso(value);
}

function nullableDate(value: unknown): string | null {
  return value === null || value === undefined ? null : dateOnly(value);
}

function nullableText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function json<T>(value: unknown): T {
  return (typeof value === 'string' ? JSON.parse(value) : value) as T;
}

function scopeFromRow(row: Row): WorkspaceScope {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    name: String(row.name),
    revision: Number(row.revision),
    status: row.status as WorkspaceScope['status'],
    externalDependencyPolicy:
      row.external_dependency_policy as WorkspaceScope['externalDependencyPolicy'],
    createdBy: String(row.created_by),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function entryFromRow(row: Row): WorkspaceScopeEntry {
  return {
    id: String(row.id),
    scopeId: String(row.scope_id),
    workspaceId: String(row.workspace_id),
    inputName: String(row.input_name),
    displayNameAtSelection: String(row.display_name_at_selection),
    currentDisplayName: String(row.current_display_name),
    state: row.state as WorkspaceScopeEntry['state'],
    selectedBy: String(row.selected_by),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function jobFromRow(row: Row): ScanJob {
  return {
    id: String(row.id),
    scopeId: String(row.scope_id),
    type: row.type as ScanJob['type'],
    status: row.status as ScanJob['status'],
    stage: row.stage as ScanJob['stage'],
    progress: Number(row.progress),
    attempt: Number(row.attempt),
    maxAttempts: Number(row.max_attempts),
    nextAttemptAt: nullableIso(row.next_attempt_at),
    leaseOwner: nullableText(row.lease_owner),
    leaseExpiresAt: nullableIso(row.lease_expires_at),
    watermark: nullableText(row.watermark),
    startedBy: String(row.started_by),
    startedAt: nullableIso(row.started_at),
    completedAt: nullableIso(row.completed_at),
    lastError: nullableText(row.last_error),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function identityPolicyFromRow(row: Row): IdentityPolicy {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    trustPlane: row.trust_plane as IdentityPolicy['trustPlane'],
    allowedIdentityClasses: json<IdentityPolicy['allowedIdentityClasses']>(
      row.allowed_identity_classes,
    ),
    downstreamAudience: nullableText(row.downstream_audience),
    downstreamScopes: json<string[]>(row.downstream_scopes),
    interactiveUserRequired: Boolean(row.interactive_user_required),
    rlsPolicy: row.rls_policy as IdentityPolicy['rlsPolicy'],
    enabled: Boolean(row.enabled),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function conceptFromRow(row: Row): KPIConcept {
  return {
    id: String(row.id),
    name: String(row.name),
    aliases: json<string[]>(row.aliases),
    businessQuestion: String(row.business_question),
    domain: String(row.domain),
    ownerId: String(row.owner_id),
    stewardId: String(row.steward_id),
    lifecycle: row.lifecycle as KPIConcept['lifecycle'],
    criticality: row.criticality as KPIConcept['criticality'],
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function versionFromRow(row: Row): KPIContractVersion {
  return {
    id: String(row.id),
    kpiConceptId: String(row.kpi_concept_id),
    version: Number(row.version),
    definition: String(row.definition),
    numerator: nullableText(row.numerator),
    denominator: nullableText(row.denominator),
    inclusions: json<string[]>(row.inclusions),
    exclusions: json<string[]>(row.exclusions),
    filters: json<string[]>(row.filters),
    grain: String(row.grain),
    timeBasis: String(row.time_basis),
    unit: String(row.unit),
    format: String(row.format),
    limitations: json<string[]>(row.limitations),
    approverId: nullableText(row.approver_id),
    lifecycle: row.lifecycle as KPIContractVersion['lifecycle'],
    immutable: Boolean(row.immutable),
    validFrom: dateOnly(row.valid_from),
    validTo: nullableDate(row.valid_to),
    systemFrom: iso(row.system_from),
    systemTo: nullableIso(row.system_to),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function variantFromRow(row: Row): KPIVariant {
  return {
    id: String(row.id),
    kpiConceptId: String(row.kpi_concept_id),
    type: row.type as KPIVariant['type'],
    name: String(row.name),
    scopePredicate: json<KPIVariant['scopePredicate']>(row.scope_predicate),
    changedClauses: json<string[]>(row.changed_clauses),
    businessJustification: String(row.business_justification),
    ownerId: String(row.owner_id),
    approverId: nullableText(row.approver_id),
    precedence: Number(row.precedence),
    lifecycle: row.lifecycle as KPIVariant['lifecycle'],
    validFrom: dateOnly(row.valid_from),
    validTo: nullableDate(row.valid_to),
    systemFrom: iso(row.system_from),
    systemTo: nullableIso(row.system_to),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function sandboxFromRow(row: Row): SandboxMetric {
  return {
    id: String(row.id),
    type: row.type as SandboxMetric['type'],
    name: String(row.name),
    purpose: String(row.purpose),
    audience: json<string[]>(row.audience),
    sourceKpiId: nullableText(row.source_kpi_id),
    formulaReference: String(row.formula_reference),
    ownerId: String(row.owner_id),
    startsAt: iso(row.starts_at),
    expiresAt: iso(row.expires_at),
    successCriteria: String(row.success_criteria),
    promotionCriteria: String(row.promotion_criteria),
    disposalRule: String(row.disposal_rule),
    lifecycle: row.lifecycle as SandboxMetric['lifecycle'],
    trustZone: 'SANDBOX',
    productionConsumptionCount: Number(row.production_consumption_count),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function auditFromRow(row: Row): AuditEvent {
  return {
    id: String(row.id),
    actorId: String(row.actor_id),
    action: String(row.action),
    subjectType: String(row.subject_type),
    subjectId: String(row.subject_id),
    reason: nullableText(row.reason),
    before: row.before_state,
    after: row.after_state,
    occurredAt: iso(row.occurred_at),
    correlationId: String(row.correlation_id),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

async function insertAudit(client: PoolClient, event: AuditEvent): Promise<void> {
  await client.query(
    `INSERT INTO audit_events
       (id, actor_id, action, subject_type, subject_id, reason, before_state, after_state,
        occurred_at, correlation_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12)
     ON CONFLICT (id) DO NOTHING`,
    [
      event.id,
      event.actorId,
      event.action,
      event.subjectType,
      event.subjectId,
      event.reason,
      JSON.stringify(event.before),
      JSON.stringify(event.after),
      event.occurredAt,
      event.correlationId,
      event.createdAt,
      event.updatedAt,
    ],
  );
}

export class PostgresRegistryRepository implements RegistryRepository {
  constructor(private readonly pool: Pool) {}

  private async transaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Preserve the original failure.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async createScope(
    scope: WorkspaceScope,
    entries: WorkspaceScopeEntry[],
    audit: AuditEvent,
  ): Promise<void> {
    if (new Set(entries.map(({ workspaceId }) => workspaceId)).size !== entries.length) {
      throw new Error('A workspace can appear only once in a scope revision.');
    }
    await this.transaction(async (client) => {
      await client.query(
        `INSERT INTO workspace_scopes
           (id, tenant_id, name, revision, status, external_dependency_policy,
            created_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          scope.id,
          scope.tenantId,
          scope.name,
          scope.revision,
          scope.status,
          scope.externalDependencyPolicy,
          scope.createdBy,
          scope.createdAt,
          scope.updatedAt,
        ],
      );
      for (const entry of entries) {
        await client.query(
          `INSERT INTO workspace_scope_entries
             (id, scope_id, workspace_id, input_name, display_name_at_selection,
              current_display_name, state, selected_by, created_at, updated_at)
           VALUES ($1, $2, $3::uuid, $4, $5, $6, $7, $8, $9, $10)`,
          [
            entry.id,
            entry.scopeId,
            entry.workspaceId,
            entry.inputName,
            entry.displayNameAtSelection,
            entry.currentDisplayName,
            entry.state,
            entry.selectedBy,
            entry.createdAt,
            entry.updatedAt,
          ],
        );
      }
      await insertAudit(client, audit);
    });
  }

  async getScope(
    id: string,
  ): Promise<{ scope: WorkspaceScope; entries: WorkspaceScopeEntry[] } | null> {
    const [scope, entries] = await Promise.all([
      this.pool.query<Row>('SELECT * FROM workspace_scopes WHERE id = $1', [id]),
      this.pool.query<Row>(
        'SELECT * FROM workspace_scope_entries WHERE scope_id = $1 ORDER BY created_at, id',
        [id],
      ),
    ]);
    const row = scope.rows[0];
    return row ? { scope: scopeFromRow(row), entries: entries.rows.map(entryFromRow) } : null;
  }

  async listScopes(): Promise<WorkspaceScope[]> {
    const result = await this.pool.query<Row>(
      'SELECT * FROM workspace_scopes ORDER BY created_at, id',
    );
    return result.rows.map(scopeFromRow);
  }

  async saveIdentityPolicies(policies: IdentityPolicy[]): Promise<void> {
    await this.transaction(async (client) => {
      for (const policy of policies) {
        await client.query(
          `INSERT INTO identity_policies
             (id, tenant_id, trust_plane, allowed_identity_classes, downstream_audience,
              downstream_scopes, interactive_user_required, rls_policy, enabled,
              created_at, updated_at)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb, $7, $8, $9, $10, $11)
           ON CONFLICT (tenant_id, trust_plane) DO UPDATE SET
             allowed_identity_classes = EXCLUDED.allowed_identity_classes,
             downstream_audience = EXCLUDED.downstream_audience,
             downstream_scopes = EXCLUDED.downstream_scopes,
             interactive_user_required = EXCLUDED.interactive_user_required,
             rls_policy = EXCLUDED.rls_policy,
             enabled = EXCLUDED.enabled,
             updated_at = EXCLUDED.updated_at`,
          [
            policy.id,
            policy.tenantId,
            policy.trustPlane,
            JSON.stringify(policy.allowedIdentityClasses),
            policy.downstreamAudience,
            JSON.stringify(policy.downstreamScopes),
            policy.interactiveUserRequired,
            policy.rlsPolicy,
            policy.enabled,
            policy.createdAt,
            policy.updatedAt,
          ],
        );
      }
    });
  }

  async listIdentityPolicies(tenantId: string): Promise<IdentityPolicy[]> {
    const result = await this.pool.query<Row>(
      'SELECT * FROM identity_policies WHERE tenant_id = $1 ORDER BY trust_plane',
      [tenantId],
    );
    return result.rows.map(identityPolicyFromRow);
  }

  async createScanJob(job: ScanJob, audit: AuditEvent): Promise<void> {
    await this.transaction(async (client) => {
      await client.query(
        `INSERT INTO scan_jobs
           (id, scope_id, type, status, stage, progress, attempt, max_attempts,
            next_attempt_at, lease_owner, lease_expires_at, watermark, started_by,
            started_at, completed_at, last_error, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                 $15, $16, $17, $18)`,
        [
          job.id,
          job.scopeId,
          job.type,
          job.status,
          job.stage,
          job.progress,
          job.attempt,
          job.maxAttempts,
          job.nextAttemptAt,
          job.leaseOwner,
          job.leaseExpiresAt,
          job.watermark,
          job.startedBy,
          job.startedAt,
          job.completedAt,
          job.lastError,
          job.createdAt,
          job.updatedAt,
        ],
      );
      await insertAudit(client, audit);
    });
  }

  async updateScanJob(job: ScanJob): Promise<void> {
    const result = await this.pool.query<{ id: string }>(
      `UPDATE scan_jobs SET
         status = $2, stage = $3, progress = $4, attempt = $5, max_attempts = $6,
         next_attempt_at = $7, lease_owner = $8, lease_expires_at = $9, watermark = $10,
         started_at = $11, completed_at = $12, last_error = $13, updated_at = $14
       WHERE id = $1 RETURNING id`,
      [
        job.id,
        job.status,
        job.stage,
        job.progress,
        job.attempt,
        job.maxAttempts,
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
    if (result.rows.length !== 1) throw new Error(`Scan job ${job.id} does not exist.`);
  }

  async getScanJob(id: string): Promise<ScanJob | null> {
    const result = await this.pool.query<Row>('SELECT * FROM scan_jobs WHERE id = $1', [id]);
    return result.rows[0] ? jobFromRow(result.rows[0]) : null;
  }

  async listScanJobs(scopeId?: string): Promise<ScanJob[]> {
    const result = scopeId
      ? await this.pool.query<Row>(
          'SELECT * FROM scan_jobs WHERE scope_id = $1 ORDER BY created_at, id',
          [scopeId],
        )
      : await this.pool.query<Row>('SELECT * FROM scan_jobs ORDER BY created_at, id');
    return result.rows.map(jobFromRow);
  }

  async saveKpiConcept(concept: KPIConcept, audit: AuditEvent): Promise<void> {
    await this.transaction(async (client) => {
      await client.query(
        `INSERT INTO kpi_concepts
           (id, name, aliases, business_question, domain, owner_id, steward_id,
            lifecycle, criticality, created_at, updated_at)
         VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, aliases = EXCLUDED.aliases,
           business_question = EXCLUDED.business_question, domain = EXCLUDED.domain,
           owner_id = EXCLUDED.owner_id, steward_id = EXCLUDED.steward_id,
           lifecycle = EXCLUDED.lifecycle, criticality = EXCLUDED.criticality,
           updated_at = EXCLUDED.updated_at`,
        [
          concept.id,
          concept.name,
          JSON.stringify(concept.aliases),
          concept.businessQuestion,
          concept.domain,
          concept.ownerId,
          concept.stewardId,
          concept.lifecycle,
          concept.criticality,
          concept.createdAt,
          concept.updatedAt,
        ],
      );
      await insertAudit(client, audit);
    });
  }

  async saveContractVersion(version: KPIContractVersion, audit: AuditEvent): Promise<void> {
    await this.transaction(async (client) => {
      const result = await client.query<{ id: string }>(
        `INSERT INTO kpi_contract_versions
           (id, kpi_concept_id, version, definition, numerator, denominator, inclusions,
            exclusions, filters, grain, time_basis, unit, format, limitations, approver_id,
            lifecycle, immutable, valid_from, valid_to, system_from, system_to, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10,
                 $11, $12, $13, $14::jsonb, $15, $16, $17, $18, $19, $20, $21, $22, $23)
         ON CONFLICT (id) DO UPDATE SET definition = EXCLUDED.definition,
           numerator = EXCLUDED.numerator, denominator = EXCLUDED.denominator,
           inclusions = EXCLUDED.inclusions, exclusions = EXCLUDED.exclusions,
           filters = EXCLUDED.filters, grain = EXCLUDED.grain, time_basis = EXCLUDED.time_basis,
           unit = EXCLUDED.unit, format = EXCLUDED.format, limitations = EXCLUDED.limitations,
           approver_id = EXCLUDED.approver_id, lifecycle = EXCLUDED.lifecycle,
           immutable = EXCLUDED.immutable, valid_from = EXCLUDED.valid_from,
           valid_to = EXCLUDED.valid_to, system_from = EXCLUDED.system_from,
           system_to = EXCLUDED.system_to, updated_at = EXCLUDED.updated_at
         WHERE NOT kpi_contract_versions.immutable
         RETURNING id`,
        [
          version.id,
          version.kpiConceptId,
          version.version,
          version.definition,
          version.numerator,
          version.denominator,
          JSON.stringify(version.inclusions),
          JSON.stringify(version.exclusions),
          JSON.stringify(version.filters),
          version.grain,
          version.timeBasis,
          version.unit,
          version.format,
          JSON.stringify(version.limitations),
          version.approverId,
          version.lifecycle,
          version.immutable,
          version.validFrom,
          version.validTo,
          version.systemFrom,
          version.systemTo,
          version.createdAt,
          version.updatedAt,
        ],
      );
      if (result.rows.length !== 1)
        throw new Error('Approved KPI contract versions are immutable.');
      await insertAudit(client, audit);
    });
  }

  async saveVariant(variant: KPIVariant, audit: AuditEvent): Promise<void> {
    await this.transaction(async (client) => {
      await client.query(
        `INSERT INTO kpi_variants
           (id, kpi_concept_id, type, name, scope_predicate, changed_clauses,
            business_justification, owner_id, approver_id, precedence, lifecycle,
            valid_from, valid_to, system_from, system_to, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11,
                 $12, $13, $14, $15, $16, $17)
         ON CONFLICT (id) DO UPDATE SET type = EXCLUDED.type, name = EXCLUDED.name,
           scope_predicate = EXCLUDED.scope_predicate, changed_clauses = EXCLUDED.changed_clauses,
           business_justification = EXCLUDED.business_justification, owner_id = EXCLUDED.owner_id,
           approver_id = EXCLUDED.approver_id, precedence = EXCLUDED.precedence,
           lifecycle = EXCLUDED.lifecycle, valid_from = EXCLUDED.valid_from,
           valid_to = EXCLUDED.valid_to, system_from = EXCLUDED.system_from,
           system_to = EXCLUDED.system_to, updated_at = EXCLUDED.updated_at`,
        [
          variant.id,
          variant.kpiConceptId,
          variant.type,
          variant.name,
          JSON.stringify(variant.scopePredicate),
          JSON.stringify(variant.changedClauses),
          variant.businessJustification,
          variant.ownerId,
          variant.approverId,
          variant.precedence,
          variant.lifecycle,
          variant.validFrom,
          variant.validTo,
          variant.systemFrom,
          variant.systemTo,
          variant.createdAt,
          variant.updatedAt,
        ],
      );
      await insertAudit(client, audit);
    });
  }

  async listContractVersions(kpiConceptId: string): Promise<KPIContractVersion[]> {
    const result = await this.pool.query<Row>(
      `SELECT * FROM kpi_contract_versions
       WHERE kpi_concept_id = $1 ORDER BY version, system_from`,
      [kpiConceptId],
    );
    return result.rows.map(versionFromRow);
  }

  async listVariants(kpiConceptId: string): Promise<KPIVariant[]> {
    const result = await this.pool.query<Row>(
      'SELECT * FROM kpi_variants WHERE kpi_concept_id = $1 ORDER BY precedence DESC, id',
      [kpiConceptId],
    );
    return result.rows.map(variantFromRow);
  }

  async saveSandboxMetric(metric: SandboxMetric, audit: AuditEvent): Promise<void> {
    await this.transaction(async (client) => {
      await client.query(
        `INSERT INTO sandbox_metrics
           (id, type, name, purpose, audience, source_kpi_id, formula_reference, owner_id,
            starts_at, expires_at, success_criteria, promotion_criteria, disposal_rule,
            lifecycle, trust_zone, production_consumption_count, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, $13,
                 $14, 'SANDBOX', $15, $16, $17)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, purpose = EXCLUDED.purpose,
           audience = EXCLUDED.audience, source_kpi_id = EXCLUDED.source_kpi_id,
           formula_reference = EXCLUDED.formula_reference, owner_id = EXCLUDED.owner_id,
           starts_at = EXCLUDED.starts_at, expires_at = EXCLUDED.expires_at,
           success_criteria = EXCLUDED.success_criteria,
           promotion_criteria = EXCLUDED.promotion_criteria,
           disposal_rule = EXCLUDED.disposal_rule, lifecycle = EXCLUDED.lifecycle,
           production_consumption_count = EXCLUDED.production_consumption_count,
           updated_at = EXCLUDED.updated_at`,
        [
          metric.id,
          metric.type,
          metric.name,
          metric.purpose,
          JSON.stringify(metric.audience),
          metric.sourceKpiId,
          metric.formulaReference,
          metric.ownerId,
          metric.startsAt,
          metric.expiresAt,
          metric.successCriteria,
          metric.promotionCriteria,
          metric.disposalRule,
          metric.lifecycle,
          metric.productionConsumptionCount,
          metric.createdAt,
          metric.updatedAt,
        ],
      );
      await insertAudit(client, audit);
    });
  }

  async listSandboxMetrics(): Promise<SandboxMetric[]> {
    const result = await this.pool.query<Row>(
      'SELECT * FROM sandbox_metrics ORDER BY expires_at, id',
    );
    return result.rows.map(sandboxFromRow);
  }

  async saveApproval(decision: ApprovalDecision, audit: AuditEvent): Promise<void> {
    await this.transaction(async (client) => {
      await client.query(
        `INSERT INTO approval_decisions
           (id, subject_type, subject_id, decision, actor_id, reason, decided_at,
            evidence_links, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
         ON CONFLICT (id) DO NOTHING`,
        [
          decision.id,
          decision.subjectType,
          decision.subjectId,
          decision.decision,
          decision.actorId,
          decision.reason,
          decision.decidedAt,
          JSON.stringify(decision.evidenceLinks),
          decision.createdAt,
          decision.updatedAt,
        ],
      );
      await insertAudit(client, audit);
    });
  }

  async saveAuditEvent(event: AuditEvent): Promise<void> {
    await this.transaction(async (client) => {
      await insertAudit(client, event);
    });
  }

  async listAuditEvents(subjectType?: string, subjectId?: string): Promise<AuditEvent[]> {
    const clauses: string[] = [];
    const parameters: string[] = [];
    if (subjectType !== undefined) {
      parameters.push(subjectType);
      clauses.push(`subject_type = $${parameters.length}`);
    }
    if (subjectId !== undefined) {
      parameters.push(subjectId);
      clauses.push(`subject_id = $${parameters.length}`);
    }
    const result = await this.pool.query<Row>(
      `SELECT * FROM audit_events${clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''}
       ORDER BY occurred_at, id`,
      parameters,
    );
    return result.rows.map(auditFromRow);
  }

  async listKpiConcepts(): Promise<KPIConcept[]> {
    const result = await this.pool.query<Row>('SELECT * FROM kpi_concepts ORDER BY name, id');
    return result.rows.map(conceptFromRow);
  }
}
