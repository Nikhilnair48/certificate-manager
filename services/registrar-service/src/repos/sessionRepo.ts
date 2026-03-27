import { pool } from "../db.js";

export type SessionRow = {
  session_id: string;
  org_id: string;
  device_id: string;
  nonce: string;
  created_at: string;
  expires_at: string;
  status: "PENDING" | "CONSUMED";
};

export async function createSession(row: {
  sessionId: string;
  orgId: string;
  deviceId: string;
  nonce: string;
  ttlSec: number;
}) {
  const expires = new Date(Date.now() + row.ttlSec * 1000).toISOString();
  await pool.query(
    `insert into registrar.sessions(session_id, org_id, device_id, nonce, expires_at, status)
     values ($1,$2,$3,$4,$5,'PENDING')
     on conflict (session_id) do update set org_id = excluded.org_id,
       device_id = excluded.device_id, nonce = excluded.nonce, expires_at = excluded.expires_at, status='PENDING'`,
    [row.sessionId, row.orgId, row.deviceId, row.nonce, expires]
  );
  return { sessionId: row.sessionId, expiresAt: expires };
}

export async function getSession(sessionId: string): Promise<SessionRow | null> {
  const r = await pool.query("select * from registrar.sessions where session_id=$1", [sessionId]);
  return r.rows[0] || null;
}

export async function consumeSession(sessionId: string) {
  await pool.query(
    "update registrar.sessions set status='CONSUMED' where session_id=$1",
    [sessionId]
  );
}
