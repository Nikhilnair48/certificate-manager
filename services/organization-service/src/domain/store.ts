import { query, withTx } from '../db.js';
import { Organization, OrgStatus, SecurityPolicy, Membership, Role, Invite } from './models.js';

function genId(prefix: string): string {
  const rnd = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}${rnd}`;
}

function rowToOrg(r: any): Organization {
  return {
    id: r.id,
    name: r.name,
    tier: r.tier,
    status: r.status,
    securityPolicy: r.security_policy ?? undefined,
    createdAt: r.created_at.toISOString?.() ?? r.created_at,
    updatedAt: r.updated_at.toISOString?.() ?? r.updated_at,
  };
}

function rowToMember(r: any): Membership {
  return {
    id: r.id,
    orgId: r.org_id,
    userId: r.user_id,
    role: r.role,
    status: r.status,
    loginFactorsRequired: r.login_factors_required ?? [],
    createdAt: r.created_at.toISOString?.() ?? r.created_at,
    updatedAt: r.updated_at.toISOString?.() ?? r.updated_at,
  };
}

function rowToInvite(r: any): Invite {
  return {
    token: r.token,
    orgId: r.org_id,
    email: r.email,
    role: r.role,
    status: r.status,
    expiresAt: r.expires_at.toISOString?.() ?? r.expires_at,
    createdAt: r.created_at.toISOString?.() ?? r.created_at,
    updatedAt: r.updated_at.toISOString?.() ?? r.updated_at,
  };
}

export const OrgStore = {
  // ── Organizations ────────────────────────────────────────────────────────────
  async create(name: string, tier: string, securityPolicy: SecurityPolicy = {}): Promise<Organization> {
    const id = genId('org');
    const res = await query(
      `INSERT INTO organizations (id, name, tier, security_policy)
       VALUES ($1,$2,$3,$4) RETURNING *`,
      [id, name, tier, securityPolicy]
    );
    return rowToOrg(res.rows[0]);
  },

  async get(id: string): Promise<Organization | null> {
    const res = await query(`SELECT * FROM organizations WHERE id=$1`, [id]);
    return res.rowCount ? rowToOrg(res.rows[0]) : null;
  },

  async list(opts: { tier?: string; status?: OrgStatus } = {}): Promise<Organization[]> {
    const clauses: string[] = [];
    const params: any[] = [];
    if (opts?.tier)   { params.push(opts.tier);   clauses.push(`tier=$${params.length}`); }
    if (opts?.status) { params.push(opts.status); clauses.push(`status=$${params.length}`); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await query(`SELECT * FROM organizations ${where} ORDER BY created_at DESC`, params);
    return res.rows.map(rowToOrg);
  },

  async patch(id: string, patch: Partial<Pick<Organization, 'name'|'tier'|'status'|'securityPolicy'>>): Promise<Organization | null> {
    const current = await this.get(id);
    if (!current) return null;
    const next = {
      name: patch.name ?? current.name,
      tier: patch.tier ?? current.tier,
      status: patch.status ?? current.status,
      security_policy: patch.securityPolicy ?? current.securityPolicy ?? {},
    };
    const res = await query(
      `UPDATE organizations
         SET name=$2, tier=$3, status=$4, security_policy=$5, updated_at=now()
       WHERE id=$1
       RETURNING *`,
      [id, next.name, next.tier, next.status, next.security_policy]
    );
    return rowToOrg(res.rows[0]);
  },

  // ── Memberships ──────────────────────────────────────────────────────────────
  async addMember(
    orgId: string,
    userId: string,
    role: Role,
    loginFactorsRequired?: ('SMS'|'EMAIL')[]
  ): Promise<Membership> {
    const id = genId('mbr');

    // If the caller doesn’t pass loginFactorsRequired:
    //  - on INSERT we store an empty array (column is NOT NULL)
    //  - on CONFLICT/UPDATE we preserve the existing value
    const res = await query(
      `INSERT INTO org_memberships (id, org_id, user_id, role, login_factors_required)
         VALUES ($1, $2, $3, $4, COALESCE($5::text[], ARRAY[]::text[]))
       ON CONFLICT (org_id, user_id) DO UPDATE
         SET role = EXCLUDED.role,
             login_factors_required = CASE
               WHEN $5::text[] IS NULL THEN org_memberships.login_factors_required
               ELSE $5::text[]
             END,
             updated_at = now()
       RETURNING *`,
      [id, orgId, userId, role, loginFactorsRequired ?? null]
    );

    return rowToMember(res.rows[0]);
  },

  async listMembers(orgId: string): Promise<Membership[]> {
    const res = await query(
      `SELECT * FROM org_memberships WHERE org_id=$1 ORDER BY created_at DESC`,
      [orgId]
    );
    return res.rows.map(rowToMember);
  },

  async patchMember(membershipId: string, patch: Partial<Pick<Membership,'role'|'status'|'loginFactorsRequired'>>): Promise<Membership | null> {
    const cur = await query(`SELECT * FROM org_memberships WHERE id=$1`, [membershipId]);
    if (!cur.rowCount) return null;
    const r = cur.rows[0];
    const sets: string[] = [];
    const args: any[] = [];
    function set(col: string, v: any) { args.push(v); sets.push(`${col} = $${args.length}`); }

    if (patch.role   !== undefined) set('role', patch.role);
    if (patch.status !== undefined) set('status', patch.status);
    if (patch.loginFactorsRequired !== undefined) set('login_factors_required', patch.loginFactorsRequired);

    if (!sets.length) return rowToMember(r);

    args.push(membershipId);
    const sql = `UPDATE org_memberships SET ${sets.join(', ')}, updated_at=now()
                 WHERE id = $${args.length} RETURNING *`;
    const res = await query(sql, args);
    return rowToMember(res.rows[0]);
  },

  async getMembershipByUser(orgId: string, userId: string): Promise<Membership | null> {
    const res = await query(`SELECT * FROM org_memberships WHERE org_id=$1 AND user_id=$2`, [orgId, userId]);
    return res.rowCount ? rowToMember(res.rows[0]) : null;
  },

  // ── Invites ─────────────────────────────────────────────────────────────────
  async createInvite(orgId: string, email: string, role: Role, ttlDays = 7): Promise<Invite> {
    const token = genId('inv');
    const res = await query(
      `INSERT INTO org_invites (token, org_id, email, role, expires_at)
       VALUES ($1,$2,$3,$4, now() + ($5 || ' days')::interval)
       RETURNING *`,
      [token, orgId, email.toLowerCase(), role, String(ttlDays)]
    );
    return rowToInvite(res.rows[0]);
  },

  async acceptInvite(token: string, userId: string): Promise<{ invite: Invite; membership: Membership }> {
    return withTx(async (c) => {
      const got = await c.query(`SELECT * FROM org_invites WHERE token=$1 FOR UPDATE`, [token]);
      if (!got.rowCount) throw Object.assign(new Error('invite not found'), { statusCode: 404 });
      const inv = got.rows[0];
      if (inv.status !== 'PENDING') throw Object.assign(new Error('invite not pending'), { statusCode: 409 });
      if (new Date(inv.expires_at) < new Date()) {
        await c.query(`UPDATE org_invites SET status='EXPIRED', updated_at=now() WHERE token=$1`, [token]);
        throw Object.assign(new Error('invite expired'), { statusCode: 409 });
      }
      const mid = genId('mbr');
      const mres = await c.query(
        `INSERT INTO org_memberships (id, org_id, user_id, role)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (org_id, user_id) DO UPDATE
           SET role=EXCLUDED.role, updated_at=now()
         RETURNING *`,
        [mid, inv.org_id, userId, inv.role]
      );
      await c.query(`UPDATE org_invites SET status='ACCEPTED', updated_at=now() WHERE token=$1`, [token]);
      return { invite: rowToInvite({ ...inv, status: 'ACCEPTED' }), membership: rowToMember(mres.rows[0]) };
    });
  },

  // ── Aliases to match route usage ────────────────────────────────────────────
  async createOrg(name: string, tier: string, securityPolicy: SecurityPolicy = {}) { return this.create(name, tier, securityPolicy); },
  async getOrg(id: string)  { return this.get(id); },
  async listOrgs(opts?: { tier?: string; status?: OrgStatus }) { return this.list(opts ?? {}); },
  async patchOrg(id: string, patch: Partial<Pick<Organization, 'name'|'tier'|'status'|'securityPolicy'>>) { return this.patch(id, patch); },
};