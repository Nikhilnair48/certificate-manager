import type { OrgRole } from "../models.js";
import { query, withTx } from "../db.js";

/** Utility: detect unknown permission keys before writes */
async function findUnknownPerms(keys: string[], c: any): Promise<string[]> {
  if (!keys.length) return [];
  const { rows } = await c.query(
    `select k.key
       from unnest($1::text[]) as k(key)
      where not exists (select 1 from permissions p where p.key = k.key)`,
    [keys]
  );
  return rows.map(r => r.key);
}

function toRole(r: any): OrgRole {
  return {
    id: r.id,
    orgId: r.org_id,
    name: r.name,
    description: r.description ?? null,
    isSystem: !!r.is_system,
    createdAt: r.created_at?.toISOString?.() ?? r.created_at,
    updatedAt: r.updated_at?.toISOString?.() ?? r.updated_at,
  };
}

async function bumpVersion(orgId: string, c?: any) {
  const client = c || { query };
  await client.query(`select iam_bump_acl_version($1)`, [orgId]);
}

export async function listOrgRoles(orgId: string): Promise<OrgRole[]> {
  const res = await query(
    `select * from org_roles where org_id=$1 order by created_at desc`,
    [orgId]
  );
  return res.rows.map(toRole);
}

export async function getOrgRole(
  orgId: string,
  roleId: string
): Promise<OrgRole | null> {
  const res = await query(
    `select * from org_roles where org_id=$1 and id=$2`,
    [orgId, roleId]
  );
  return res.rowCount ? toRole(res.rows[0]) : null;
}