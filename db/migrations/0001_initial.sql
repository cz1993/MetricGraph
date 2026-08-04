BEGIN;

CREATE TABLE schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspace_scopes (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  name text NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  status text NOT NULL CHECK (status IN ('ACTIVE', 'DISABLED')),
  external_dependency_policy text NOT NULL CHECK (external_dependency_policy IN ('STRICT', 'EVIDENCE_ONLY', 'PROMPT_TO_EXPAND')),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE workspace_scope_entries (
  id text PRIMARY KEY,
  scope_id text NOT NULL REFERENCES workspace_scopes(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL,
  input_name text NOT NULL,
  display_name_at_selection text NOT NULL,
  current_display_name text NOT NULL,
  state text NOT NULL CHECK (state IN ('ACTIVE', 'UNAVAILABLE', 'REMOVED')),
  selected_by text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (scope_id, workspace_id)
);

CREATE TABLE external_evidence_boundaries (
  id text PRIMARY KEY,
  scope_id text NOT NULL REFERENCES workspace_scopes(id) ON DELETE CASCADE,
  source_item_id text NOT NULL,
  external_workspace_id uuid NOT NULL,
  external_item_id text NOT NULL,
  boundary_type text NOT NULL CHECK (boundary_type IN ('REFERENCED_MODEL', 'EXTERNAL_CONSUMER')),
  status text NOT NULL,
  evidence_only boolean NOT NULL DEFAULT true CHECK (evidence_only),
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE capability_records (
  id text PRIMARY KEY,
  capability text NOT NULL,
  provider text NOT NULL,
  state text NOT NULL,
  feature_flag text NOT NULL,
  api_version text NOT NULL,
  supported_formats jsonb NOT NULL DEFAULT '[]',
  last_checked_at timestamptz NOT NULL,
  limitation text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (capability, provider)
);

CREATE TABLE scan_jobs (
  id text PRIMARY KEY,
  scope_id text NOT NULL REFERENCES workspace_scopes(id),
  type text NOT NULL,
  status text NOT NULL,
  stage text NOT NULL,
  progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  attempt integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  next_attempt_at timestamptz,
  lease_owner text,
  lease_expires_at timestamptz,
  watermark text,
  started_by text NOT NULL,
  started_at timestamptz,
  completed_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX scan_jobs_ready_idx ON scan_jobs(status, next_attempt_at, created_at);

CREATE TABLE scan_batches (
  id text PRIMARY KEY,
  scan_job_id text NOT NULL REFERENCES scan_jobs(id) ON DELETE CASCADE,
  workspace_ids jsonb NOT NULL,
  provider_scan_id text,
  status text NOT NULL,
  attempt integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  error_code text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE scan_snapshots (
  id text PRIMARY KEY,
  scan_job_id text NOT NULL REFERENCES scan_jobs(id) ON DELETE CASCADE,
  source_type text NOT NULL,
  source_id text NOT NULL,
  source_modified_at timestamptz,
  retrieved_at timestamptz NOT NULL,
  content_hash text NOT NULL,
  parser_version text NOT NULL,
  api_version text NOT NULL,
  normalized_payload jsonb NOT NULL,
  warnings jsonb NOT NULL DEFAULT '[]',
  errors jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (scan_job_id, source_type, source_id, content_hash)
);

CREATE TABLE coverage_observations (
  id text PRIMARY KEY,
  scan_job_id text NOT NULL REFERENCES scan_jobs(id) ON DELETE CASCADE,
  subject_type text NOT NULL,
  subject_id text NOT NULL,
  inventory text NOT NULL,
  semantic_metadata text NOT NULL,
  visual_usage text NOT NULL,
  dependency text NOT NULL,
  restriction_reason text,
  observed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE fabric_workspaces (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  workspace_id uuid NOT NULL UNIQUE,
  display_name text NOT NULL,
  capacity_id uuid,
  domain_id uuid,
  state text NOT NULL,
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE semantic_models (
  id text PRIMARY KEY,
  workspace_id uuid NOT NULL,
  source_id text NOT NULL,
  name text NOT NULL,
  description text,
  endorsement text,
  sensitivity_label text,
  owner_id text,
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, source_id)
);

CREATE TABLE reports (
  id text PRIMARY KEY,
  workspace_id uuid NOT NULL,
  semantic_model_id text REFERENCES semantic_models(id),
  source_id text NOT NULL,
  name text NOT NULL,
  format text,
  endorsement text,
  sensitivity_label text,
  owner_id text,
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (workspace_id, source_id)
);

CREATE TABLE report_pages (
  id text PRIMARY KEY,
  report_id text NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  name text NOT NULL,
  display_name text NOT NULL,
  hidden boolean NOT NULL DEFAULT false,
  ordinal integer NOT NULL,
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (report_id, source_id)
);

CREATE TABLE report_visuals (
  id text PRIMARY KEY,
  report_page_id text NOT NULL REFERENCES report_pages(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  name text NOT NULL,
  title text,
  visual_type text NOT NULL,
  hidden boolean NOT NULL DEFAULT false,
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (report_page_id, source_id)
);

CREATE TABLE observed_measures (
  id text PRIMARY KEY,
  semantic_model_id text NOT NULL REFERENCES semantic_models(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  table_name text NOT NULL,
  name text NOT NULL,
  description text,
  expression text NOT NULL,
  normalized_expression text NOT NULL,
  format_string text,
  display_folder text,
  hidden boolean NOT NULL DEFAULT false,
  expression_hash text NOT NULL,
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (semantic_model_id, source_id)
);
CREATE INDEX observed_measures_name_idx ON observed_measures(lower(name));
CREATE INDEX observed_measures_expression_hash_idx ON observed_measures(expression_hash);

CREATE TABLE observed_dimensions (
  id text PRIMARY KEY,
  semantic_model_id text NOT NULL REFERENCES semantic_models(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  table_name text NOT NULL,
  column_name text NOT NULL,
  data_type text NOT NULL,
  hidden boolean NOT NULL DEFAULT false,
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (semantic_model_id, source_id)
);

CREATE TABLE usage_observations (
  id text PRIMARY KEY,
  measure_id text NOT NULL REFERENCES observed_measures(id) ON DELETE CASCADE,
  report_id text NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  page_id text REFERENCES report_pages(id) ON DELETE CASCADE,
  visual_id text REFERENCES report_visuals(id) ON DELETE CASCADE,
  visual_role text NOT NULL,
  usage_class text NOT NULL,
  direct boolean NOT NULL,
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE dependency_observations (
  id text PRIMARY KEY,
  source_measure_id text NOT NULL REFERENCES observed_measures(id) ON DELETE CASCADE,
  target_type text NOT NULL,
  target_id text NOT NULL,
  relationship text NOT NULL,
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (source_measure_id, target_type, target_id, relationship)
);

CREATE TABLE classification_results (
  id text PRIMARY KEY,
  measure_id text NOT NULL REFERENCES observed_measures(id) ON DELETE CASCADE,
  classification text NOT NULL,
  secondary_tags jsonb NOT NULL DEFAULT '[]',
  confidence double precision NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  explanation text NOT NULL,
  evidence jsonb NOT NULL,
  engine_version text NOT NULL,
  requires_human_review boolean NOT NULL DEFAULT true CHECK (requires_human_review),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE reconciliation_cases (
  id text PRIMARY KEY,
  type text NOT NULL,
  left_measure_id text NOT NULL REFERENCES observed_measures(id),
  right_measure_id text NOT NULL REFERENCES observed_measures(id),
  score double precision NOT NULL CHECK (score BETWEEN 0 AND 1),
  reasons jsonb NOT NULL,
  decision text NOT NULL,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CHECK (left_measure_id <> right_measure_id)
);

CREATE TABLE kpi_concepts (
  id text PRIMARY KEY,
  name text NOT NULL,
  aliases jsonb NOT NULL DEFAULT '[]',
  business_question text NOT NULL,
  domain text NOT NULL,
  owner_id text NOT NULL,
  steward_id text NOT NULL,
  lifecycle text NOT NULL,
  criticality text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE kpi_contract_versions (
  id text PRIMARY KEY,
  kpi_concept_id text NOT NULL REFERENCES kpi_concepts(id),
  version integer NOT NULL CHECK (version > 0),
  definition text NOT NULL,
  numerator text,
  denominator text,
  inclusions jsonb NOT NULL DEFAULT '[]',
  exclusions jsonb NOT NULL DEFAULT '[]',
  filters jsonb NOT NULL DEFAULT '[]',
  grain text NOT NULL,
  time_basis text NOT NULL,
  unit text NOT NULL,
  format text NOT NULL,
  limitations jsonb NOT NULL DEFAULT '[]',
  approver_id text,
  lifecycle text NOT NULL,
  immutable boolean NOT NULL DEFAULT false,
  valid_from date NOT NULL,
  valid_to date,
  system_from timestamptz NOT NULL,
  system_to timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (kpi_concept_id, version),
  CHECK (valid_to IS NULL OR valid_to >= valid_from),
  CHECK (system_to IS NULL OR system_to >= system_from)
);
CREATE INDEX kpi_contract_versions_temporal_idx ON kpi_contract_versions(kpi_concept_id, valid_from, valid_to);

CREATE TABLE kpi_projections (
  id text PRIMARY KEY,
  kpi_concept_id text NOT NULL REFERENCES kpi_concepts(id),
  type text NOT NULL,
  name text NOT NULL,
  description text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE kpi_variants (
  id text PRIMARY KEY,
  kpi_concept_id text NOT NULL REFERENCES kpi_concepts(id),
  type text NOT NULL,
  name text NOT NULL,
  scope_predicate jsonb NOT NULL,
  changed_clauses jsonb NOT NULL,
  business_justification text NOT NULL,
  owner_id text NOT NULL,
  approver_id text,
  precedence integer NOT NULL,
  lifecycle text NOT NULL,
  valid_from date NOT NULL,
  valid_to date,
  system_from timestamptz NOT NULL,
  system_to timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CHECK (jsonb_array_length(changed_clauses) > 0),
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX kpi_variants_temporal_idx ON kpi_variants(kpi_concept_id, valid_from, valid_to, precedence);

CREATE TABLE context_slices (
  id text PRIMARY KEY,
  kpi_concept_id text NOT NULL REFERENCES kpi_concepts(id),
  dimensions jsonb NOT NULL,
  label text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE implementation_bindings (
  id text PRIMARY KEY,
  contract_version_id text NOT NULL REFERENCES kpi_contract_versions(id),
  variant_id text REFERENCES kpi_variants(id),
  projection_id text REFERENCES kpi_projections(id),
  measure_id text NOT NULL REFERENCES observed_measures(id),
  conformance text NOT NULL,
  validation_state text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE sandbox_metrics (
  id text PRIMARY KEY,
  type text NOT NULL,
  name text NOT NULL,
  purpose text NOT NULL,
  audience jsonb NOT NULL,
  source_kpi_id text REFERENCES kpi_concepts(id),
  formula_reference text NOT NULL,
  owner_id text NOT NULL,
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  success_criteria text NOT NULL,
  promotion_criteria text NOT NULL,
  disposal_rule text NOT NULL,
  lifecycle text NOT NULL,
  trust_zone text NOT NULL DEFAULT 'SANDBOX' CHECK (trust_zone = 'SANDBOX'),
  production_consumption_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CHECK (expires_at > starts_at)
);
CREATE INDEX sandbox_metrics_expiry_idx ON sandbox_metrics(lifecycle, expires_at);

CREATE TABLE approval_decisions (
  id text PRIMARY KEY,
  subject_type text NOT NULL,
  subject_id text NOT NULL,
  decision text NOT NULL,
  actor_id text NOT NULL,
  reason text NOT NULL,
  decided_at timestamptz NOT NULL,
  evidence_links jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE audit_events (
  id text PRIMARY KEY,
  actor_id text NOT NULL,
  action text NOT NULL,
  subject_type text NOT NULL,
  subject_id text NOT NULL,
  reason text,
  before_state jsonb,
  after_state jsonb,
  occurred_at timestamptz NOT NULL,
  correlation_id text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX audit_events_subject_idx ON audit_events(subject_type, subject_id, occurred_at DESC);

CREATE TABLE graph_nodes (
  id text PRIMARY KEY,
  kind text NOT NULL,
  source_record_id text NOT NULL,
  source_record_version text NOT NULL,
  label text NOT NULL,
  properties jsonb NOT NULL,
  layout jsonb NOT NULL,
  projection_checkpoint bigint NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (kind, source_record_id, source_record_version)
);

CREATE TABLE graph_edges (
  id text PRIMARY KEY,
  source_node_id text NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
  target_node_id text NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
  type text NOT NULL,
  provenance jsonb NOT NULL,
  properties jsonb NOT NULL,
  projection_checkpoint bigint NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (source_node_id, target_node_id, type)
);
CREATE INDEX graph_edges_source_idx ON graph_edges(source_node_id, type);
CREATE INDEX graph_edges_target_idx ON graph_edges(target_node_id, type);

CREATE TABLE transactional_outbox (
  id text PRIMARY KEY,
  aggregate_type text NOT NULL,
  aggregate_id text NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  occurred_at timestamptz NOT NULL,
  processed_at timestamptz,
  attempt integer NOT NULL DEFAULT 0
);
CREATE INDEX transactional_outbox_pending_idx ON transactional_outbox(processed_at, occurred_at);

INSERT INTO schema_migrations(version) VALUES ('0001_initial');
COMMIT;
