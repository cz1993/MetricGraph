BEGIN;

ALTER TABLE capability_records
  ADD COLUMN trust_plane text NOT NULL DEFAULT 'CONTROL_METADATA',
  ADD COLUMN identity_class text NOT NULL DEFAULT 'SCANNER_WORKLOAD',
  ADD COLUMN scope_level text NOT NULL DEFAULT 'TENANT',
  ADD COLUMN required_tenant_setting text,
  ADD COLUMN required_permission text,
  ADD COLUMN fallback_chain jsonb NOT NULL DEFAULT '[]';

CREATE TABLE identity_policies (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  trust_plane text NOT NULL CHECK (
    trust_plane IN ('CONTROL_METADATA', 'SEMANTIC_QUERY', 'AGENT_ARTIFACT', 'PUBLICATION')
  ),
  allowed_identity_classes jsonb NOT NULL,
  downstream_audience text,
  downstream_scopes jsonb NOT NULL DEFAULT '[]',
  interactive_user_required boolean NOT NULL DEFAULT false,
  rls_policy text NOT NULL CHECK (
    rls_policy IN ('PRESERVE_USER_CONTEXT', 'METADATA_ONLY', 'NOT_APPLICABLE')
  ),
  enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (tenant_id, trust_plane)
);

CREATE TABLE model_capability_snapshots (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  semantic_model_id text NOT NULL,
  capability text NOT NULL,
  provider text NOT NULL,
  state text NOT NULL,
  trust_plane text NOT NULL CHECK (
    trust_plane IN ('CONTROL_METADATA', 'SEMANTIC_QUERY', 'AGENT_ARTIFACT', 'PUBLICATION')
  ),
  identity_class text NOT NULL,
  api_version text NOT NULL,
  required_tenant_setting text,
  required_permission text,
  fallback_chain jsonb NOT NULL DEFAULT '[]',
  evidence jsonb NOT NULL DEFAULT '{}',
  limitation text,
  checked_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (tenant_id, workspace_id, semantic_model_id, capability)
);

CREATE INDEX model_capability_snapshots_target_idx
  ON model_capability_snapshots(tenant_id, workspace_id, semantic_model_id, checked_at DESC);

INSERT INTO schema_migrations(version) VALUES ('0003_enterprise_identity_capabilities');
COMMIT;
