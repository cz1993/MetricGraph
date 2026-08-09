BEGIN;
DROP TABLE IF EXISTS model_capability_snapshots;
DROP TABLE IF EXISTS identity_policies;
ALTER TABLE capability_records
  DROP COLUMN IF EXISTS fallback_chain,
  DROP COLUMN IF EXISTS required_permission,
  DROP COLUMN IF EXISTS required_tenant_setting,
  DROP COLUMN IF EXISTS scope_level,
  DROP COLUMN IF EXISTS identity_class,
  DROP COLUMN IF EXISTS trust_plane;
DELETE FROM schema_migrations WHERE version = '0003_enterprise_identity_capabilities';
COMMIT;
