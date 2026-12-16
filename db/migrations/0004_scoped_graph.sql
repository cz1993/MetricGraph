BEGIN;

-- A successful scan confers no interactive permissions.
CREATE TABLE metadata_scope_grants (
  scope_id text NOT NULL REFERENCES workspace_scopes(id) ON DELETE CASCADE,
  tenant_id text NOT NULL,
  actor_id text NOT NULL,
  PRIMARY KEY (scope_id, tenant_id, actor_id)
);
CREATE TABLE graph_scope_snapshots (
  scope_id text PRIMARY KEY REFERENCES workspace_scopes(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  workspace_ids uuid[] NOT NULL,
  scan_job_id text NOT NULL REFERENCES scan_jobs(id),
  refreshed_at timestamptz NOT NULL,
  stale boolean NOT NULL DEFAULT false,
  complete boolean NOT NULL
);
ALTER TABLE graph_nodes
  ADD COLUMN scope_id text REFERENCES workspace_scopes(id) ON DELETE CASCADE,
  DROP CONSTRAINT graph_nodes_kind_source_record_id_source_record_version_key,
  ADD UNIQUE (scope_id, kind, source_record_id, source_record_version);
-- A pair can have multiple visual observations or different variant bindings.
ALTER TABLE graph_edges DROP CONSTRAINT graph_edges_source_node_id_target_node_id_type_key;
ALTER TABLE semantic_models ADD COLUMN metadata_checksum text;
-- A classification embeds report/visual IDs. Overlapping scopes need independent results.
DROP INDEX classification_results_current_measure_idx;
ALTER TABLE classification_results ADD COLUMN scope_id text REFERENCES workspace_scopes(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX classification_results_scoped_measure_idx ON classification_results(scope_id,measure_id);

CREATE TABLE kpi_binding_reviews (
  binding_id text PRIMARY KEY REFERENCES implementation_bindings(id),
  decision_id text NOT NULL REFERENCES approval_decisions(id),
  evidence jsonb NOT NULL
);
CREATE TABLE region_path_reviews (
  id text PRIMARY KEY,
  binding_id text NOT NULL REFERENCES implementation_bindings(id),
  dimension_id text NOT NULL REFERENCES observed_dimensions(id),
  decision_id text NOT NULL REFERENCES approval_decisions(id),
  evidence jsonb NOT NULL
);

-- Retain the decision and its original source checksums when evidence changes.
CREATE FUNCTION invalidate_changed_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO audit_events (id,actor_id,action,subject_type,subject_id,reason,before_state,
                            occurred_at,correlation_id,created_at,updated_at)
    SELECT gen_random_uuid()::text, coalesce(rc.decided_by,'registry'), 'REVALIDATION_REQUIRED',
           'RECONCILIATION_CASE',rc.id,'The source metadata changed.',
           to_jsonb(rc) || jsonb_build_object('changedMeasureId',OLD.id,'oldHash',OLD.expression_hash,
                                               'newHash',NEW.expression_hash),
           now(),gen_random_uuid()::text,now(),now()
    FROM reconciliation_cases rc WHERE OLD.id IN (rc.left_measure_id,rc.right_measure_id)
      AND rc.decision <> 'PENDING';
  UPDATE reconciliation_cases SET decision='PENDING',decided_at=NULL,decided_by=NULL,updated_at=now()
    WHERE OLD.id IN (left_measure_id,right_measure_id) AND decision <> 'PENDING';
  RETURN NEW;
END $$;
CREATE TRIGGER revalidate_measure_review AFTER UPDATE ON observed_measures FOR EACH ROW
  WHEN ((OLD.expression_hash,OLD.expression,OLD.format_string,OLD.name,OLD.hidden) IS DISTINCT FROM
        (NEW.expression_hash,NEW.expression,NEW.format_string,NEW.name,NEW.hidden))
  EXECUTE FUNCTION invalidate_changed_review();

INSERT INTO schema_migrations(version) VALUES ('0004_scoped_graph');
COMMIT;
