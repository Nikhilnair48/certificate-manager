import { query } from "../db.js";

const MEMBERSHIP_TO_TEMPLATE: Record<string, string> = {
  "OWNER": "ORG_ADMIN",
  "ADMIN": "ORG_ADMIN",
  "MEMBER": "ORG_USER",
};

export async function getEffectivePermissions(orgId: string, userId: string): Promise<{ permissions: string[], aclVersion: number }> {
  const m = await query(`select role from org_memberships where org_id=$1 and user_id=$2 and status='ACTIVE'`, [orgId, userId]);
  const membershipRole: string | null = m.rowCount ? m.rows[0].role : null;
  let templatePerms: string[] = [];
  if (membershipRole) {
    const tpl = MEMBERSHIP_TO_TEMPLATE[membershipRole] || null;
    if (tpl) {
      const t = await query(`select permissions from role_templates where name=$1`, [tpl]);
      templatePerms = t.rowCount ? (t.rows[0].permissions || []) : [];
    }
  }
  const custom = await query(`
    select distinct p.permission_key as key
      from org_user_roles ur
      join org_roles r on r.id = ur.org_role_id and r.org_id = $1
      join org_role_permissions p on p.org_role_id = r.id
     where ur.org_id = $1 and ur.user_id = $2
  `, [orgId, userId]);
  const customKeys = custom.rows.map(r => r.key as string);
  const v = await query(`select version from org_acl_versions where org_id=$1`, [orgId]);
  const version = v.rowCount ? Number(v.rows[0].version) : 1;
  const all = new Set<string>([...templatePerms, ...customKeys]);
  return { permissions: Array.from(all).sort(), aclVersion: version };
}