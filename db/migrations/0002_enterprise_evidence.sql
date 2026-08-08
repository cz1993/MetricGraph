BEGIN;

CREATE TABLE dimension_usage_observations (
  id text PRIMARY KEY,
  dimension_id text NOT NULL REFERENCES observed_dimensions(id) ON DELETE CASCADE,
  report_id text NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  page_id text REFERENCES report_pages(id) ON DELETE CASCADE,
  visual_id text REFERENCES report_visuals(id) ON DELETE CASCADE,
  visual_role text NOT NULL,
  direct boolean NOT NULL,
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (dimension_id, report_id, page_id, visual_id, visual_role)
);

CREATE TABLE placeholder_triage_decisions (
  id text PRIMARY KEY,
  measure_id text NOT NULL REFERENCES observed_measures(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('PENDING', 'ACKNOWLEDGED', 'OBSOLETE')),
  reason text NOT NULL,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (measure_id)
);

CREATE TABLE candidate_review_decisions (
  id text PRIMARY KEY,
  measure_id text NOT NULL REFERENCES observed_measures(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (
    decision IN ('PENDING', 'ENDORSEMENT_REVIEW_STARTED', 'REJECTED', 'PROMOTED_TO_DRAFT')
  ),
  reason text NOT NULL,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (measure_id)
);

CREATE INDEX usage_observations_measure_idx
  ON usage_observations(measure_id, report_id, visual_id);
CREATE INDEX dimension_usage_observations_dimension_idx
  ON dimension_usage_observations(dimension_id, report_id, visual_id);
CREATE INDEX dependency_observations_target_idx
  ON dependency_observations(target_id, source_measure_id);
DELETE FROM classification_results older
USING classification_results newer
WHERE older.measure_id = newer.measure_id
  AND (older.updated_at, older.id) < (newer.updated_at, newer.id);
CREATE UNIQUE INDEX classification_results_current_measure_idx
  ON classification_results(measure_id);
CREATE INDEX reconciliation_cases_queue_idx
  ON reconciliation_cases(decision, type, score DESC, id);
CREATE INDEX candidate_review_decisions_queue_idx
  ON candidate_review_decisions(decision, measure_id);

INSERT INTO schema_migrations(version) VALUES ('0002_enterprise_evidence');
COMMIT;
