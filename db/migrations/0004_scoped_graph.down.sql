BEGIN;
DO $$ BEGIN
  IF EXISTS(SELECT FROM kpi_binding_reviews) OR EXISTS(SELECT FROM region_path_reviews)
    OR EXISTS(SELECT FROM metadata_scope_grants) THEN
    RAISE EXCEPTION 'Preserve grants and reviewed evidence before reverting the pilot migration';
  END IF;
END $$;
DROP TRIGGER revalidate_measure_review ON observed_measures;
DROP FUNCTION invalidate_changed_review();
DROP TABLE region_path_reviews, kpi_binding_reviews, metadata_scope_grants, graph_scope_snapshots;
ALTER TABLE semantic_models DROP COLUMN metadata_checksum;
DELETE FROM classification_results WHERE scope_id IS NOT NULL;
ALTER TABLE classification_results DROP COLUMN scope_id;
CREATE UNIQUE INDEX classification_results_current_measure_idx ON classification_results(measure_id);
DELETE FROM graph_nodes WHERE scope_id IS NOT NULL;
ALTER TABLE graph_nodes DROP COLUMN scope_id, ADD UNIQUE (kind,source_record_id,source_record_version);
ALTER TABLE graph_edges ADD UNIQUE (source_node_id,target_node_id,type);
DELETE FROM schema_migrations WHERE version='0004_scoped_graph';
COMMIT;
