-- identity_init.sql (or merge into your existing init)
CREATE TABLE IF NOT EXISTS sessions (
  sid            TEXT PRIMARY KEY,
  user_id        TEXT      NOT NULL,
  organization_id TEXT     NULL,
  role           TEXT      NOT NULL,
  refresh_token  TEXT      NOT NULL,       -- JWT can be long
  expires_at     TIMESTAMPTZ NOT NULL,
  ip             TEXT      NULL,
  user_agent     TEXT      NULL,           -- UAs can be long
  revoked        BOOLEAN   NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user    ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_org     ON sessions(organization_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_active  ON sessions(revoked, expires_at);