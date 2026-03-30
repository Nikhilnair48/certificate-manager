-- IAM schema (roles & permissions) — UUID IDs for roles/templates
-- Requires organizations + users tables to exist first.

DROP TABLE IF EXISTS permissions CASCADE;
DROP TABLE IF EXISTS role_templates CASCADE;
DROP TABLE IF EXISTS org_roles CASCADE;
DROP TABLE IF EXISTS org_role_permissions CASCADE;
DROP TABLE IF EXISTS org_user_roles CASCADE;
DROP TABLE IF EXISTS org_acl_versions CASCADE;
DROP TABLE IF EXISTS iam_audit_log CASCADE;

-- 0) Extensions (for gen_random_uuid)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1) Permission registry
CREATE TABLE IF NOT EXISTS permissions (
  key         TEXT PRIMARY KEY,
  description TEXT
);

-- 2) Role templates (org-agnostic “blueprints”) — UUID IDs
CREATE TABLE IF NOT EXISTS role_templates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT UNIQUE NOT NULL,
  description TEXT,
  permissions TEXT[] NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION role_templates_touch() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS trg_role_templates_touch ON role_templates;
CREATE TRIGGER trg_role_templates_touch
BEFORE UPDATE ON role_templates FOR EACH ROW EXECUTE FUNCTION role_templates_touch();

-- 3) Organization-local roles — UUID IDs
CREATE TABLE IF NOT EXISTS org_roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT,
  is_system   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, name)
);
CREATE OR REPLACE FUNCTION org_roles_touch() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS trg_org_roles_touch ON org_roles;
CREATE TRIGGER trg_org_roles_touch
BEFORE UPDATE ON org_roles FOR EACH ROW EXECUTE FUNCTION org_roles_touch();

-- 4) Role ↔ Permission mapping
CREATE TABLE IF NOT EXISTS org_role_permissions (
  org_role_id    UUID NOT NULL REFERENCES org_roles(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (org_role_id, permission_key)
);

-- 5) User ↔ Role assignment (per org)
CREATE TABLE IF NOT EXISTS org_user_roles (
  org_id      TEXT  NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id     UUID  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_role_id UUID  NOT NULL REFERENCES org_roles(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id, org_role_id)
);

-- 6) ACL version bumping per org (cache invalidation hook)
CREATE TABLE IF NOT EXISTS org_acl_versions (
  org_id     TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION iam_bump_acl_version(p_org_id TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO org_acl_versions(org_id, version, updated_at)
  VALUES (p_org_id, 1, now())
  ON CONFLICT (org_id) DO UPDATE
    SET version = org_acl_versions.version + 1,
        updated_at = now();
END $$;

-- 7) Audit log (UUID id; optional actor FK)
CREATE TABLE IF NOT EXISTS iam_audit_log (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        TEXT  NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_user_id UUID  REFERENCES users(id),
  action        TEXT  NOT NULL,
  target_type   TEXT  NOT NULL,
  target_id     TEXT,
  meta          JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8) Helpful indexes
CREATE INDEX IF NOT EXISTS idx_org_roles_org         ON org_roles(org_id);
CREATE INDEX IF NOT EXISTS idx_org_user_roles_user   ON org_user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_org_user_roles_org    ON org_user_roles(org_id);