import { PGlite } from '@electric-sql/pglite';
import type { Pool } from 'pg';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { readMigration, runMigrations } from './migrate.js';

function poolAdapter(database: PGlite): Pool {
  const query = (async (text: string, values?: unknown[]) => {
    if (text.trimStart().startsWith('BEGIN;')) {
      await database.exec(text);
      return { rows: [], rowCount: 0 };
    }
    return database.query(text, values);
  }) as Pool['query'];
  return { query } as unknown as Pool;
}

describe('MetricGraph database migration', () => {
  it('migrates up with every required table and rolls back cleanly', async () => {
    const database = new PGlite();
    await database.exec(await readMigration('up'));
    const result = await database.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
    );
    const tables = result.rows.map(({ tablename }) => tablename);
    expect(tables).toEqual(
      expect.arrayContaining([
        'workspace_scopes',
        'workspace_scope_entries',
        'external_evidence_boundaries',
        'capability_records',
        'scan_jobs',
        'scan_batches',
        'scan_snapshots',
        'coverage_observations',
        'fabric_workspaces',
        'semantic_models',
        'reports',
        'report_pages',
        'report_visuals',
        'observed_measures',
        'observed_dimensions',
        'usage_observations',
        'dimension_usage_observations',
        'placeholder_triage_decisions',
        'dependency_observations',
        'classification_results',
        'reconciliation_cases',
        'kpi_concepts',
        'kpi_contract_versions',
        'kpi_projections',
        'kpi_variants',
        'context_slices',
        'implementation_bindings',
        'sandbox_metrics',
        'approval_decisions',
        'audit_events',
        'graph_nodes',
        'graph_edges',
        'metadata_scope_grants',
        'graph_scope_snapshots',
        'kpi_binding_reviews',
        'region_path_reviews',
        'transactional_outbox',
        'identity_policies',
        'model_capability_snapshots',
      ]),
    );
    await database.exec(await readMigration('down'));
    const after = await database.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
    );
    expect(after.rows).toHaveLength(0);
    await database.close();
  }, 30_000);

  it('upgrades an existing initial registry without replaying the initial migration', async () => {
    const database = new PGlite();
    try {
      await database.exec(
        await readFile(resolve(process.cwd(), 'db/migrations/0001_initial.sql'), 'utf8'),
      );
      await expect(runMigrations(poolAdapter(database), 'up')).resolves.toEqual([
        '0002_enterprise_evidence',
        '0003_enterprise_identity_capabilities',
        '0004_scoped_graph',
      ]);
      await expect(runMigrations(poolAdapter(database), 'up')).resolves.toEqual([]);
      const result = await database.query<{ version: string }>(
        'SELECT version FROM schema_migrations ORDER BY version',
      );
      expect(result.rows.map(({ version }) => version)).toEqual([
        '0001_initial',
        '0002_enterprise_evidence',
        '0003_enterprise_identity_capabilities',
        '0004_scoped_graph',
      ]);
    } finally {
      await database.close();
    }
  });
});
