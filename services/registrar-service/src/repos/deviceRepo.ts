/**
 * Device repo (registrar.devices)
 * Existing functions preserved. Adds:
 *  - setDeviceToken(orgId, deviceId, { tokenHash, issuedAt, expiresAt? })
 *  - verifyDeviceToken(orgId, deviceId, token) → { ok, reason }
 *  - updateDeviceLiveness(orgId, deviceId, { lastSeenAt, lastSeenIp, fw?, batteryPct? })
 *  - setDeviceState(orgId, deviceId, state)
 */
import crypto from "node:crypto";
import { pool } from "../db.js";

export type DeviceRow = {
  org_id: string;
  device_id: string;
  first_seen_at: string;
  last_enrolled_at: string | null;
  last_cert_serial: string | null;
  last_cert_not_after: string | null;
  metadata: any;                // jsonb
  created_at?: string;
  updated_at?: string;
};

export async function upsertDevice(args: {
  orgId: string;
  deviceId: string;
  serial?: string;
  notAfter?: string;
}) {
  const { orgId, deviceId, serial, notAfter } = args;
  await pool.query(
    `insert into registrar.devices
       (org_id, device_id, first_seen_at, last_enrolled_at, last_cert_serial, last_cert_not_after)
     values ($1,$2, now(), now(), $3, $4)
     on conflict (org_id, device_id) do update set
       last_enrolled_at   = now(),
       last_cert_serial   = excluded.last_cert_serial,
       last_cert_not_after= excluded.last_cert_not_after`,
    [orgId, deviceId, serial || null, notAfter || null]
  );
}

/** Idempotent create with optional metadata */
export async function createDevice(
  orgId: string,
  deviceId: string,
  metadata?: Record<string, any>
): Promise<DeviceRow> {
  const metaJson = metadata ? JSON.stringify(metadata) : null;

  const ins = await pool.query(
    `insert into registrar.devices
       (org_id, device_id, first_seen_at, last_enrolled_at, last_cert_serial, last_cert_not_after, metadata)
     values ($1, $2, now(), null, null, null, coalesce($3::jsonb, '{}'::jsonb))
     on conflict (org_id, device_id) do nothing
     returning *`,
    [orgId, deviceId, metaJson]
  );

  if (ins.rowCount > 0) return ins.rows[0] as DeviceRow;

  const ex = await pool.query(
    `select * from registrar.devices where org_id=$1 and device_id=$2`,
    [orgId, deviceId]
  );
  return ex.rows[0] as DeviceRow;
}

/** fetch a single device in an org */
export async function getDevice(orgId: string, deviceId: string): Promise<DeviceRow | null> {
  const r = await pool.query(
    `select * from registrar.devices where org_id=$1 and device_id=$2`,
    [orgId, deviceId]
  );
  return r.rows[0] || null;
}

/** patch metadata (replaces entire object) */
export async function patchDeviceMetadata(
  orgId: string,
  deviceId: string,
  metadata: Record<string, any> | null | undefined
): Promise<DeviceRow | null> {
  const metaJson = metadata != null ? JSON.stringify(metadata) : "{}";
  const r = await pool.query(
    `update registrar.devices
        set metadata = $3::jsonb, updated_at = now()
      where org_id=$1 and device_id=$2
      returning *`,
    [orgId, deviceId, metaJson]
  );
  return r.rows[0] || null;
}

export async function listDevices(orgId?: string): Promise<DeviceRow[]> {
  if (orgId) {
    const r = await pool.query(
      "select * from registrar.devices where org_id=$1 order by device_id asc",
      [orgId]
    );
    return r.rows as DeviceRow[];
  }
  const r = await pool.query(
    "select * from registrar.devices order by org_id asc, device_id asc"
  );
  return r.rows as DeviceRow[];
}

/* ---------------------- NEW HELPERS FOR DEVICE LIFECYCLE ------------------- */

function sha256_b64url(s: string): string {
  return crypto.createHash("sha256").update(s).digest("base64url");
}

/** Merge JSON helper: load current metadata, shallow-merge, write back */
async function mergeMetadata(
  orgId: string,
  deviceId: string,
  patch: Record<string, any>
): Promise<DeviceRow | null> {
  const cur = await getDevice(orgId, deviceId);
  if (!cur) return null;
  const meta = { ...(cur.metadata || {}), ...(patch || {}) };
  const r = await pool.query(
    `update registrar.devices
        set metadata = $3::jsonb, updated_at = now()
      where org_id=$1 and device_id=$2
      returning *`,
    [orgId, deviceId, JSON.stringify(meta)]
  );
  return r.rows[0] || null;
}

/** Persist hashed device token (one active token for demo) */
export async function setDeviceToken(
  orgId: string,
  deviceId: string,
  args: { tokenHash: string; issuedAt: string; expiresAt: string | null }
): Promise<DeviceRow | null> {
  return mergeMetadata(orgId, deviceId, {
    tokenHash: args.tokenHash,
    tokenIssuedAt: args.issuedAt,
    tokenExpiresAt: args.expiresAt ?? null,
  });
}

/** Verify raw token against stored hash; ignores expiration for demo */
export async function verifyDeviceToken(
  orgId: string,
  deviceId: string,
  rawToken: string
): Promise<{ ok: boolean; reason?: string }> {
  const row = await getDevice(orgId, deviceId);
  console.log(row);
  if (!row) return { ok: false, reason: "NOT_FOUND" };
  const stored = row.metadata?.secret;
  console.log(stored);
  if (!stored) return { ok: false, reason: "NO_TOKEN" };
  const hash = sha256_b64url(rawToken);
  console.log(hash);
  return { ok: stored === hash, reason: stored === hash ? undefined : "MISMATCH" };
}

/** Update liveness/metrics snapshot fields in metadata */
export async function updateDeviceLiveness(
  orgId: string,
  deviceId: string,
  args: { lastSeenAt: string; lastSeenIp?: string; fw?: string; batteryPct?: number }
): Promise<DeviceRow | null> {
  const patch: Record<string, any> = {
    lastSeenAt: args.lastSeenAt,
  };
  if (args.lastSeenIp) patch.lastSeenIp = args.lastSeenIp;
  if (args.fw) patch.fw = args.fw;
  if (typeof args.batteryPct === "number") patch.batteryPct = args.batteryPct;
  return mergeMetadata(orgId, deviceId, patch);
}

/** Set high-level device state in metadata (ACTIVE | SUSPENDED | REVOKED) */
export async function setDeviceState(
  orgId: string,
  deviceId: string,
  state: "ACTIVE" | "SUSPENDED" | "REVOKED"
): Promise<DeviceRow | null> {
  return mergeMetadata(orgId, deviceId, { state });
}