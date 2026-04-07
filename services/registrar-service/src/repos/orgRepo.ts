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

/**
 * Ensure an org has a device.bootstrapKey (K_org). If missing, generate a
 * random 32-byte base64url key, persist it, and return the final key.
 */
export async function ensureOrgBootstrapKey(orgId: string, nowIso?: string): Promise<string> {
  const now = nowIso || new Date().toISOString();
  const policy = await getOrgPolicy(orgId);
  if (policy.device?.bootstrapKey) return policy.device.bootstrapKey;

  // lazy import to avoid a hard dependency for unit tests
  const { randomBytes_b64url } = await import("../lib/crypto.js");
  const key = randomBytes_b64url(32);

  const next: OrgPolicy = {
    ...(policy || {}),
    device: {
      ...(policy?.device || {}),
      bootstrapKey: key,
      bootstrapKeyRotatedAt: policy?.device?.bootstrapKeyRotatedAt || now
    }
  };
  await setOrgPolicy(orgId, next);
  return key;
}