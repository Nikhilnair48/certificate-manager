import { query } from '../db.js';

export type CertRow = {
  id: number;
  serial: string;
  org_id: string;
  device_id: string;
  not_before: string; // timestamptz
  not_after: string;  // timestamptz
  issuer_cn: string;
  cert_pem: string;
  chain_pem: string;
  revoked_at: string | null;
  revocation_reason: string | null;
  created_at: string;
};

export type IssuedRow = {
  serial: string;
  orgId: string;
  deviceId: string;
  notBefore: string; // iso
  notAfter: string;  // iso
  issuerCn: string;
  certPem: string;
  chainPem: string;
};

export async function recordIssued(row: IssuedRow): Promise<void> {
  const sql = `
    INSERT INTO device_certificates
      (serial, org_id, device_id, not_before, not_after, issuer_cn, cert_pem, chain_pem)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT (serial) DO UPDATE SET
      org_id = EXCLUDED.org_id,
      device_id = EXCLUDED.device_id,
      not_before = EXCLUDED.not_before,
      not_after = EXCLUDED.not_after,
      issuer_cn = EXCLUDED.issuer_cn,
      cert_pem = EXCLUDED.cert_pem,
      chain_pem = EXCLUDED.chain_pem
  `;
  await query(sql, [
    row.serial,
    row.orgId,
    row.deviceId,
    row.notBefore,
    row.notAfter,
    row.issuerCn,
    row.certPem,
    row.chainPem,
  ]);
}

export async function recordRevocation(serial: string, reason: string): Promise<void> {
  const sql = `
    UPDATE device_certificates
       SET revoked_at = now(), revocation_reason = $2
     WHERE serial = $1
  `;
  await query(sql, [serial, reason]);
}

export async function listRevokedSerials(): Promise<string[]> {
  const sql = `
    SELECT serial
      FROM device_certificates
     WHERE revoked_at IS NOT NULL
     ORDER BY revoked_at DESC
  `;
  const { rows } = await query(sql);
  return rows.map(r => r.serial);
}

// ────────────────────────────────────────────────────────────────────────────────
// New: reads for UI/APIs
// ────────────────────────────────────────────────────────────────────────────────
export async function getBySerial(serial: string): Promise<CertRow | null> {
  const { rows } = await query(
    `SELECT *
       FROM device_certificates
      WHERE serial = $1
      LIMIT 1`,
    [serial]
  );
  return rows[0] ?? null;
}

export async function listCertificates(opts: {
  orgId: string;
  deviceId?: string;
  includeRevoked?: boolean;
  limit?: number;
  offset?: number;
}): Promise<CertRow[]> {
  const { orgId, deviceId, includeRevoked = false, limit = 100, offset = 0 } = opts;

  const where: string[] = ['org_id = $1'];
  const params: any[] = [orgId];
  let p = 2;

  if (deviceId) {
    where.push(`device_id = $${p++}`);
    params.push(deviceId);
  }
  if (!includeRevoked) {
    where.push(`revoked_at IS NULL`);
  }

  const sql = `
    SELECT *
      FROM device_certificates
     WHERE ${where.join(' AND ')}
     ORDER BY not_after DESC, created_at DESC
     LIMIT $${p++} OFFSET $${p++}
  `;
  params.push(limit, offset);

  const { rows } = await query(sql, params);
  return rows as CertRow[];
}