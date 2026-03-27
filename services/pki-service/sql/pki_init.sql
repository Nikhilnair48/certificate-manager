-- One-off DDL for PKI persistence
CREATE TABLE IF NOT EXISTS device_certificates (
  id BIGSERIAL PRIMARY KEY,
  org_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  serial TEXT NOT NULL UNIQUE,
  not_before TIMESTAMPTZ NOT NULL,
  not_after  TIMESTAMPTZ NOT NULL,
  issuer_cn  TEXT NOT NULL,
  cert_pem   TEXT NOT NULL,
  chain_pem  TEXT NOT NULL,
  revoked_at TIMESTAMPTZ,
  revocation_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_device_certificates_device ON device_certificates(org_id, device_id);
CREATE INDEX IF NOT EXISTS idx_device_certificates_revoked ON device_certificates(revoked_at);