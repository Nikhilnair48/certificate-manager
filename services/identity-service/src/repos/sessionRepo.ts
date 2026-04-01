import { pool } from "../db.js";
import type { Session } from "../models.js";

// --- Mappers ---------------------------------------------------------------
function rowToSession(r: any): Session {
  return {
    sid: r.sid,
    userId: r.user_id,
    organizationId: r.organization_id,
    role: r.role,
    refreshToken: r.refresh_token,
    expiresAt: r.expires_at?.toISOString?.() ?? r.expires_at,
    ip: r.ip ?? null,
    userAgent: r.user_agent ?? null,
    revoked: !!r.revoked,
    createdAt: r.created_at?.toISOString?.() ?? r.created_at,
    updatedAt: r.updated_at?.toISOString?.() ?? r.updated_at,
  };
}

// --- Repo API --------------------------------------------------------------
export const SessionRepo = {
  // NOTE: sid comes from the caller so it matches the JWT
  async create(input: {
    sid: string;
    userId: string;
    organizationId: string | null;      // <- name matches DB column mapping
    role: "SUPERADMIN" | "ORG_ADMIN" | "ORG_USER";
    refreshToken: string;
    expiresAt: Date;                     // timestamptz
    ip?: string | null;
    userAgent?: string | null;
  }): Promise<Session> {
    const res = await pool.query(
      `INSERT INTO sessions
         (sid, user_id, organization_id, role, refresh_token, expires_at, ip, user_agent, revoked)
       VALUES
         ($1 , $2     , $3              , $4  , $5           , $6        , $7 , $8       , false)
       RETURNING *`,
      [
        input.sid,
        input.userId,
        input.organizationId,
        input.role,
        input.refreshToken,
        input.expiresAt,
        input.ip ?? null,
        input.userAgent ?? null,
      ]
    );
    return rowToSession(res.rows[0]);
  },

  async getBySid(sid: string): Promise<Session | null> {
    const res = await pool.query(`SELECT * FROM sessions WHERE sid = $1`, [sid]);
    return res.rowCount ? rowToSession(res.rows[0]) : null;
  },

  async getActiveBySid(sid: string): Promise<Session | null> {
    const res = await pool.query(
      `SELECT * FROM sessions
        WHERE sid = $1 AND revoked = false AND expires_at > now()`,
      [sid]
    );
    return res.rowCount ? rowToSession(res.rows[0]) : null;
  },

  async getActiveBySidAndToken(sid: string, refreshToken: string): Promise<Session | null> {
    const res = await pool.query(
      `SELECT * FROM sessions
        WHERE sid = $1
          AND refresh_token = $2
          AND revoked = false
          AND expires_at > now()`,
      [sid, refreshToken]
    );
    return res.rowCount ? rowToSession(res.rows[0]) : null;
  },

  async rotateRefresh(sid: string, newRefreshToken: string, newExpiresAt: Date): Promise<Session | null> {
    const res = await pool.query(
      `UPDATE sessions
          SET refresh_token = $2,
              expires_at    = $3,
              updated_at    = now()
        WHERE sid = $1
          AND revoked = false
        RETURNING *`,
      [sid, newRefreshToken, newExpiresAt]
    );
    return res.rowCount ? rowToSession(res.rows[0]) : null;
  },

  async revokeBySid(sid: string): Promise<boolean> {
    const res = await pool.query(
      `UPDATE sessions SET revoked = true, updated_at = now()
        WHERE sid = $1 AND revoked = false`,
      [sid]
    );
    return res.rowCount > 0;
  },

  async revokeAllForUser(userId: string): Promise<number> {
    const res = await pool.query(
      `UPDATE sessions
          SET revoked = true, updated_at = now()
        WHERE user_id = $1 AND revoked = false`,
      [userId]
    );
    return res.rowCount;
  },

  async listForUser(userId: string): Promise<Session[]> {
    const res = await pool.query(
      `SELECT * FROM sessions WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return res.rows.map(rowToSession);
  },

  // Used by index.ts background janitor
  async cleanup(limit = 500): Promise<number> {
    const res = await pool.query(
      `WITH doomed AS (
         SELECT sid
           FROM sessions
          WHERE revoked = true OR expires_at <= now()
          ORDER BY updated_at ASC
          LIMIT $1
       )
       DELETE FROM sessions s
       USING doomed d
       WHERE s.sid = d.sid
       RETURNING s.sid`,
      [limit]
    );
    return res.rowCount ?? 0;
  },
};