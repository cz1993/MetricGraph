import { PGlite } from '@electric-sql/pglite';
import { readMigration } from './migrate.js';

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
        'transactional_outbox',
      ]),
    );
    await database.exec(await readMigration('down'));
    const after = await database.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
    );
    expect(after.rows).toHaveLength(0);
    await database.close();
  }, 30_000);
});
