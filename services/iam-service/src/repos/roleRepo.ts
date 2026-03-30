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

export async function createOrgRole(
  orgId: string,
  name: string,
  description?: string | null
): Promise<OrgRole> {
  const res = await withTx(async (c) => {
    const r = await c.query(
      `insert into org_roles (id, org_id, name, description, is_system)
       values (gen_random_uuid()::text, $1,$2,$3,false)
       returning *`,
      [orgId, name, description ?? null]
    );
    await bumpVersion(orgId, c);
    return r.rows[0];
  });
  return toRole(res);
}

export async function updateOrgRole(
  orgId: string,
  roleId: string,
  name?: string,
  description?: string | null
): Promise<OrgRole | null> {
  const res = await withTx(async (c) => {
    const sets: string[] = [];
    const args: any[] = [];
    if (name !== undefined) {
      args.push(name);
      sets.push(`name = $${args.length}`);
    }
    if (description !== undefined) {
      args.push(description);
      sets.push(`description = $${args.length}`);
    }
    if (!sets.length) {
      const cur = await c.query(
        `select * from org_roles where org_id=$1 and id=$2`,
        [orgId, roleId]
      );
      return cur.rowCount ? cur.rows[0] : null;
    }
    args.push(orgId, roleId);
    const sql = `update org_roles
                   set ${sets.join(", ")},
                       updated_at=now()
                 where org_id=$${args.length - 1} and id=$${args.length}
             returning *`;
    const r = await c.query(sql, args);
    if (r.rowCount) await bumpVersion(orgId, c);
    return r.rowCount ? r.rows[0] : null;
  });
  return res ? toRole(res) : null;
}

export async function deleteOrgRole(
  orgId: string,
  roleId: string
): Promise<boolean> {
  const ok = await withTx(async (c) => {
    const inUse = await c.query(
      `select 1 from org_user_roles where org_id=$1 and org_role_id=$2 limit 1`,
      [orgId, roleId]
    );
    if (inUse.rowCount) {
      const e: any = new Error("role in use");
      e.statusCode = 409;
      throw e;
    }
    const r = await c.query(
      `delete from org_roles where org_id=$1 and id=$2`,
      [orgId, roleId]
    );
    if (r.rowCount) await bumpVersion(orgId, c);
    return !!r.rowCount;
  });
  return ok;
}

export async function setRolePermissions(
  orgId: string,
  roleId: string,
  permissionKeys: string[]
): Promise<void> {
  await withTx(async (c) => {
    // validate keys exist
    const unknown = await findUnknownPerms(permissionKeys, c);
    if (unknown.length) {
      const err: any = new Error("unknown permission keys");
      err.statusCode = 400;
      err.details = { unknown };
      throw err;
    }

    // ensure role exists under org
    const exists = await c.query(
      `select 1 from org_roles where org_id=$1 and id=$2`,
      [orgId, roleId]
    );
    if (!exists.rowCount) {
      const err: any = new Error("role not found");
      err.statusCode = 404;
      throw err;
    }

    await c.query(`delete from org_role_permissions where org_role_id=$1`, [
      roleId,
    ]);
    if (permissionKeys.length) {
      const values = permissionKeys
        .map((_, i) => `($1,$${i + 2})`)
        .join(",");
      await c.query(
        `insert into org_role_permissions (org_role_id, permission_key)
         values ${values}
         on conflict do nothing`,
        [roleId, ...permissionKeys]
      );
    }
    await bumpVersion(orgId, c);
  });
}

export async function createOrgRoleWithPerms(
  orgId: string,
  name: string,
  description: string | null,
  permissionKeys: string[]
): Promise<OrgRole> {
  return withTx(async (c) => {
    const unknown = await findUnknownPerms(permissionKeys, c);
    if (unknown.length) {
      const err: any = new Error("unknown permission keys");
      err.statusCode = 400;
      err.details = { unknown };
      throw err;
    }

    const r = await c.query(
      `insert into org_roles (id, org_id, name, description, is_system)
       values (gen_random_uuid()::text, $1,$2,$3,false)
       returning *`,
      [orgId, name, description]
    );
    const role = r.rows[0];

    if (permissionKeys.length) {
      const vals = permissionKeys.map((_, i) => `($1,$${i + 2})`).join(",");
      await c.query(
        `insert into org_role_permissions (org_role_id, permission_key)
         values ${vals}
         on conflict do nothing`,
        [role.id, ...permissionKeys]
      );
    }

    await bumpVersion(orgId, c);
    return toRole(role);
  });
}

/** NEW: make assignment idempotent + 404 when role missing */
export async function assignUsers(
  orgId: string,
  roleId: string,
  userIds: string[]
): Promise<number> {
  if (!userIds.length) return 0;
  const n = await withTx(async (c) => {
    // Ensure the role exists in this org (otherwise FK error -> we return 404)
    const role = await c.query(
      `select 1 from org_roles where org_id=$1 and id=$2`,
      [orgId, roleId]
    );
    if (!role.rowCount) {
      const err: any = new Error("role not found");
      err.statusCode = 404;
      throw err;
    }
    const values = userIds.map((_, i) => `($1,$${i + 2},$3)`).join(",");
    const r = await c.query(
      `insert into org_user_roles (org_id, user_id, org_role_id)
       values ${values}
       on conflict do nothing`,
      [orgId, ...userIds, roleId]
    );
    await bumpVersion(orgId, c);
    return r.rowCount; // 0 when already assigned
  });
  return n;
}

/** Symmetric, but if role doesn’t exist, we treat it as no-op (0) */
export async function unassignUsers(
  orgId: string,
  roleId: string,
  userIds: string[]
): Promise<number> {
  if (!userIds.length) return 0;
  const n = await withTx(async (c) => {
    const role = await c.query(
      `select 1 from org_roles where org_id=$1 and id=$2`,
      [orgId, roleId]
    );
    if (!role.rowCount) return 0;

    const r = await c.query(
      `delete from org_user_roles
        where org_id=$1 and org_role_id=$2 and user_id = any($3::text[])`,
      [orgId, roleId, userIds]
    );
    await bumpVersion(orgId, c);
    return r.rowCount;
  });
  return n;
}