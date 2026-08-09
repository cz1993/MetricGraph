import { PGlite } from '@electric-sql/pglite';
import type {
  ApprovalDecision,
  AuditEvent,
  IdentityPolicy,
  ScanJob,
  WorkspaceScope,
  WorkspaceScopeEntry,
} from '@metricgraph/contracts';
import { syntheticEstate } from '@metricgraph/test-fixtures';
import type { Pool } from 'pg';
import { PostgresRegistryRepository } from './postgres-repository.js';
import { readMigration } from '../../../tools/migrate.js';

async function migration(): Promise<string> {
  return readMigration('up');
}

function poolAdapter(database: PGlite): Pool {
  const query = database.query.bind(database) as Pool['query'];
  return {
    query,
    connect: async () => ({ query, release: () => undefined }),
  } as unknown as Pool;
}

function audit(action: string, subjectType: string, subjectId: string): AuditEvent {
  const timestamp = '2026-08-04T05:00:00.000Z';
  return {
    id: `audit-${action}-${subjectId}`,
    actorId: 'tester',
    action,
    subjectType,
    subjectId,
    reason: 'Integration verification.',
    before: null,
    after: { subjectId },
    occurredAt: timestamp,
    correlationId: `correlation-${action}`,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

describe('PostgresRegistryRepository', () => {
  it('persists workflow and governance records atomically and preserves immutability', async () => {
    const database = new PGlite();
    try {
      await database.exec(await migration());
      const repository = new PostgresRegistryRepository(poolAdapter(database));
      const timestamp = '2026-08-04T05:00:00.000Z';
      const scope: WorkspaceScope = {
        id: 'scope-integration',
        tenantId: 'tenant-integration',
        name: 'Integration scope',
        revision: 1,
        status: 'ACTIVE',
        externalDependencyPolicy: 'EVIDENCE_ONLY',
        createdBy: 'tester',
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const entry: WorkspaceScopeEntry = {
        id: 'entry-integration',
        scopeId: scope.id,
        workspaceId: '11111111-1111-4111-8111-111111111111',
        inputName: 'Finance',
        displayNameAtSelection: 'Finance',
        currentDisplayName: 'Finance renamed',
        state: 'ACTIVE',
        selectedBy: 'tester',
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await repository.createScope(
        scope,
        [entry],
        audit('SCOPE_CREATED', 'WORKSPACE_SCOPE', scope.id),
      );
      expect(await repository.getScope(scope.id)).toEqual({ scope, entries: [entry] });
      expect(await repository.listScopes()).toEqual([scope]);

      const policies: IdentityPolicy[] = [
        {
          id: 'identity-policy-integration-query',
          tenantId: scope.tenantId,
          trustPlane: 'SEMANTIC_QUERY',
          allowedIdentityClasses: ['INTERACTIVE_USER'],
          downstreamAudience: 'https://analysis.windows.net/powerbi/api',
          downstreamScopes: ['https://analysis.windows.net/powerbi/api/.default'],
          interactiveUserRequired: true,
          rlsPolicy: 'PRESERVE_USER_CONTEXT',
          enabled: true,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ];
      await repository.saveIdentityPolicies(policies);
      expect(await repository.listIdentityPolicies(scope.tenantId)).toEqual(
        policies.toSorted((left, right) => left.trustPlane.localeCompare(right.trustPlane)),
      );

      const job: ScanJob = {
        id: 'scan-integration',
        scopeId: scope.id,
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
        startedBy: 'tester',
        startedAt: null,
        completedAt: null,
        lastError: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await repository.createScanJob(job, audit('SCAN_CREATED', 'SCAN_JOB', job.id));
      await repository.updateScanJob({ ...job, status: 'RUNNING', progress: 25 });
      expect(await repository.getScanJob(job.id)).toMatchObject({
        status: 'RUNNING',
        progress: 25,
      });
      expect(await repository.listScanJobs(scope.id)).toHaveLength(1);

      const concept = syntheticEstate.kpiConcepts[0]!;
      const version = syntheticEstate.contractVersions.find(
        ({ kpiConceptId }) => kpiConceptId === concept.id,
      )!;
      const variant = syntheticEstate.variants.find(
        ({ kpiConceptId }) => kpiConceptId === concept.id,
      )!;
      const sandbox = syntheticEstate.sandboxMetrics.find(
        ({ sourceKpiId }) => sourceKpiId === concept.id,
      )!;
      await repository.saveKpiConcept(concept, audit('KPI_SAVED', 'KPI_CONCEPT', concept.id));
      await repository.saveContractVersion(
        version,
        audit('VERSION_SAVED', 'KPI_CONTRACT_VERSION', version.id),
      );
      await repository.saveVariant(variant, audit('VARIANT_SAVED', 'KPI_VARIANT', variant.id));
      await repository.saveSandboxMetric(
        sandbox,
        audit('SANDBOX_SAVED', 'SANDBOX_METRIC', sandbox.id),
      );
      expect(await repository.listKpiConcepts()).toEqual([concept]);
      expect(await repository.listContractVersions(concept.id)).toEqual([version]);
      expect(await repository.listVariants(concept.id)).toEqual([variant]);
      expect(await repository.listSandboxMetrics()).toEqual([sandbox]);
      if (version.immutable) {
        await expect(
          repository.saveContractVersion(
            { ...version, definition: 'Changed after approval.' },
            audit('VERSION_MUTATED', 'KPI_CONTRACT_VERSION', version.id),
          ),
        ).rejects.toThrow('immutable');
      }

      const decision: ApprovalDecision = {
        id: 'approval-integration',
        subjectType: 'KPI_CONTRACT_VERSION',
        subjectId: version.id,
        decision: 'APPROVED',
        actorId: 'approver',
        reason: 'The definition and evidence are complete.',
        decidedAt: timestamp,
        evidenceLinks: ['evidence://integration'],
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await repository.saveApproval(
        decision,
        audit('APPROVAL_SAVED', decision.subjectType, decision.subjectId),
      );
      expect(await repository.listAuditEvents()).not.toHaveLength(0);
      expect(await repository.listAuditEvents('WORKSPACE_SCOPE', scope.id)).toHaveLength(1);
    } finally {
      await database.close();
    }
  });
});
