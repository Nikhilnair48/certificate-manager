import { pool } from "../db.js";

export type DeviceRow = {
  org_id: string;
  device_id: string;
  first_seen_at: string;
  last_enrolled_at: string | null;
  last_cert_serial: string | null;
  last_cert_not_after: string | null;
};

export async function upsertDevice(args: {
  orgId: string;
  deviceId: string;
  serial?: string;
  notAfter?: string;
}) {
  const { orgId, deviceId, serial, notAfter } = args;
  await pool.query(
    `insert into registrar.devices(org_id, device_id, first_seen_at, last_enrolled_at, last_cert_serial, last_cert_not_after)
     values ($1,$2, now(), now(), $3, $4)
     on conflict (org_id, device_id) do update set
       last_enrolled_at = now(),
       last_cert_serial = excluded.last_cert_serial,
       last_cert_not_after = excluded.last_cert_not_after`,
    [orgId, deviceId, serial || null, notAfter || null]
  );
}

/**
 * Create a device record without marking it enrolled.
 * - Sets first_seen_at = now()
 * - Leaves last_enrolled_at & cert fields null
 * - If the device already exists, returns the existing row (idempotent POST)
 */
export async function createDevice(orgId: string, deviceId: string): Promise<DeviceRow> {
  const ins = await pool.query(
    `insert into registrar.devices (org_id, device_id, first_seen_at, last_enrolled_at, last_cert_serial, last_cert_not_after)
     values ($1, $2, now(), null, null, null)
     on conflict (org_id, device_id) do nothing
     returning *`,
    [orgId, deviceId]
  );

  if (ins.rowCount > 0) return ins.rows[0] as DeviceRow;

  const ex = await pool.query(
    `select * from registrar.devices where org_id=$1 and device_id=$2`,
    [orgId, deviceId]
  );
  return ex.rows[0] as DeviceRow;
}

export async function listDevices(orgId?: string): Promise<DeviceRow[]> {
  if (orgId) {
    const r = await pool.query(
      "select * from registrar.devices where org_id=$1 order by device_id asc",
      [orgId]
    );
    return r.rows;
  }
  const r = await pool.query("select * from registrar.devices order by org_id asc, device_id asc");
  return r.rows;
}