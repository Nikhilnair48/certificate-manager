ALTER TABLE org_memberships
  ADD COLUMN IF NOT EXISTS login_factors_required TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Keep values constrained to allowed factors
ALTER TABLE org_memberships
  ADD CONSTRAINT chk_membership_login_factors
  CHECK (login_factors_required <@ ARRAY['SMS','EMAIL']::TEXT[]);