import { query } from '../db.js';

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