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