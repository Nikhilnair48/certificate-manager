/**
 * Org policy repo (security_policy JSONB)
 * - Reads/writes public.organizations.security_policy
 * - Ensures a per-org device bootstrap key (K_org) exists (base64url, 32 bytes)
 *
 * No schema changes; uses existing column.
 */
import { pool } from "../db.js";

export type OrgPolicy = {
  device?: {
    bootstrapKey?: string;         // base64url(32 bytes)
    bootstrapKeyRotatedAt?: string;
  };
  // other policy fields may exist
};

export async function getOrgPolicy(orgId: string): Promise<OrgPolicy> {
  const r = await pool.query(
    `select security_policy from public.organizations where id=$1`,
    [orgId]
  );
  const raw = r.rows[0]?.security_policy;
  if (!raw || typeof raw !== "object") return {};
  return raw as OrgPolicy;
}

export async function setOrgPolicy(orgId: string, policy: OrgPolicy): Promise<void> {
  await pool.query(
    `update public.organizations
       set security_policy = $2::jsonb, updated_at = now()
     where id=$1`,
    [orgId, JSON.stringify(policy || {})]
  );
}