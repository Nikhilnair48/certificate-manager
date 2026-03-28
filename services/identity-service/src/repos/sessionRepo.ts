import { pool } from "../db.js";
import type { Session } from "../models.js";

function rowToSession(r: any): Session {
  const iso = (d: any) => (d?.toISOString?.() ?? d);
  return {
    sid: r.sid,
    userId: r.user_id,
    organizationId: r.organization_id,
    role: r.role,
    refreshToken: r.refresh_token,
    expiresAt: iso(r.expires_at),
    revoked: !!r.revoked,
    ip: r.ip ?? null,
    userAgent: r.user_agent ?? null,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

export async function create(input: {
  sid: string;
  userId: string;
  organizationId?: string | null;
  role: "SUPERADMIN" | "ORG_ADMIN" | "ORG_USER";
  refreshToken: string;
  expiresAt: string;         // ISO
  ip?: string | null;
  userAgent?: string | null;
}): Promise<Session> {
  const { sid, userId, organizationId, role, refreshToken, expiresAt, ip, userAgent } = input;
  const res = await pool.query(
    `INSERT INTO sessions (sid, user_id, organization_id, role, refresh_token, expires_at, ip, user_agent)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (sid) DO UPDATE SET
       refresh_token = EXCLUDED.refresh_token,
       expires_at    = EXCLUDED.expires_at,
       ip            = EXCLUDED.ip,
       user_agent    = EXCLUDED.user_agent,
       updated_at    = now()
     RETURNING *`,
    [sid, userId, organizationId ?? null, role, refreshToken, new Date(expiresAt), ip ?? null, userAgent ?? null]
  );
  return rowToSession(res.rows[0]);
}

export async function getBySid(sid: string): Promise<Session | null> {
  const res = await pool.query(`SELECT * FROM sessions WHERE sid = $1`, [sid]);
  return res.rowCount ? rowToSession(res.rows[0]) : null;
}

export async function setRefresh(sid: string, refreshToken: string): Promise<void> {
  await pool.query(
    `UPDATE sessions SET refresh_token = $2, updated_at = now() WHERE sid = $1`,
    [sid, refreshToken]
  );
}

export async function revoke(sid: string): Promise<void> {
  await pool.query(`UPDATE sessions SET revoked = TRUE, updated_at = now() WHERE sid = $1`, [sid]);
}

/** Delete expired or revoked sessions. Returns number deleted. */
export async function cleanup(limit = 1000): Promise<number> {
  const res = await pool.query(
    `WITH doomed AS (
       SELECT sid FROM sessions
        WHERE revoked = TRUE OR expires_at < now()
        LIMIT $1
     )
     DELETE FROM sessions s
     USING doomed d
     WHERE s.sid = d.sid
     RETURNING s.sid`,
    [limit]
  );
  return res.rowCount;
}