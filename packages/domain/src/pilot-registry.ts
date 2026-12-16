import { bindingReviewSchema, regionPathSchema, type KpiRegistry } from '@metricgraph/contracts';
import type { Pool, PoolClient } from 'pg';

type Reader = Pick<Pool | PoolClient, 'query'>;

// Convert only SQL column names. Scope predicates, provenance and other JSON keys are opaque.
export async function registryRows<T>(db: Reader, sql: string, values: unknown[]): Promise<T[]> {
  const result = await db.query<{ item: Record<string, unknown> }>(
    'SELECT to_jsonb(record) AS item FROM (' + sql + ') record',
    values,
  );
  return result.rows.map(
    ({ item }) =>
      Object.fromEntries(
        Object.entries(item).map(([name, value]) => [
          name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
          value,
        ]),
      ) as T,
  );
}

export async function loadKpiRegistry(db: Reader, measureIds: string[]): Promise<KpiRegistry> {
  const implementationBindings = await registryRows<KpiRegistry['implementationBindings'][number]>(
    db,
    'SELECT * FROM implementation_bindings WHERE measure_id=ANY($1::text[])',
    [measureIds],
  );
  const versions = implementationBindings.map((b) => b.contractVersionId);
  const kpiConcepts = await registryRows<KpiRegistry['kpiConcepts'][number]>(
    db,
    'SELECT * FROM kpi_concepts WHERE id IN (SELECT kpi_concept_id FROM kpi_contract_versions WHERE id=ANY($1::text[])) ORDER BY name,id',
    [versions],
  );
  const ids = kpiConcepts.map((c) => c.id);
  const byConcept = <T>(table: string) =>
    registryRows<T>(
      db,
      'SELECT * FROM ' + table + ' WHERE kpi_concept_id=ANY($1::text[]) ORDER BY id',
      [ids],
    );
  const bindingIds = implementationBindings.map((b) => b.id);
  const reviews = await db.query<{ evidence: unknown }>(
    `SELECT r.evidence || jsonb_build_object('bindingId',r.binding_id,'decisionId',a.id,'decidedAt',a.decided_at) AS evidence
    FROM kpi_binding_reviews r JOIN approval_decisions a ON a.id=r.decision_id
    WHERE a.subject_type='IMPLEMENTATION_BINDING' AND a.subject_id=r.binding_id AND a.decision='APPROVED'
    AND r.binding_id=ANY($1::text[]) AND NOT EXISTS (SELECT FROM approval_decisions d WHERE d.subject_type=a.subject_type AND d.subject_id=a.subject_id AND d.id<>a.id AND d.decided_at>=a.decided_at)`,
    [bindingIds],
  );
  const paths = await db.query<{ evidence: unknown }>(
    `SELECT r.evidence || jsonb_build_object('id',r.id,'dimensionId',r.dimension_id,'bindingId',r.binding_id,'decisionId',a.id,'decidedAt',a.decided_at) AS evidence
    FROM region_path_reviews r JOIN approval_decisions a ON a.id=r.decision_id
    WHERE a.subject_type='REGION_PATH' AND a.subject_id=r.id AND a.decision='APPROVED'
    AND r.binding_id=ANY($1::text[]) AND NOT EXISTS (SELECT FROM approval_decisions d WHERE d.subject_type=a.subject_type AND d.subject_id=a.subject_id AND d.id<>a.id AND d.decided_at>=a.decided_at)`,
    [bindingIds],
  );
  return {
    kpiConcepts,
    implementationBindings,
    contractVersions: await byConcept('kpi_contract_versions'),
    variants: await byConcept('kpi_variants'),
    projections: await byConcept('kpi_projections'),
    contextSlices: await byConcept('context_slices'),
    bindingReviews: reviews.rows.flatMap(
      (r) => bindingReviewSchema.safeParse(r.evidence).data ?? [],
    ),
    regionPaths: paths.rows.flatMap((r) => regionPathSchema.safeParse(r.evidence).data ?? []),
  };
}
