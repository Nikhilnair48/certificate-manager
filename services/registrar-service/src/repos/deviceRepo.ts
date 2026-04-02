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

/** NEW: fetch a single device in an org */
export async function getDevice(orgId: string, deviceId: string): Promise<DeviceRow | null> {
  const r = await pool.query(
    `select * from registrar.devices where org_id=$1 and device_id=$2`,
    [orgId, deviceId]
  );
  return r.rows[0] || null;
}

/** NEW: patch metadata (replaces entire object) */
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