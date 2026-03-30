import { query } from "../db.js";
import type { Permission, RoleTemplate } from "../models.js";

export async function listPermissions(): Promise<Permission[]> {
  const res = await query(`select key, description from permissions order by key asc`);
  return res.rows.map(r => ({ key: r.key, description: r.description ?? null }));
}

export async function listTemplates(): Promise<RoleTemplate[]> {
  const res = await query(
    `select id, name, description, permissions, created_at, updated_at
       from role_templates
      order by name asc`
  );
  return res.rows.map(r => ({
    id: r.id,
    name: r.name,
    description: r.description ?? null,
    permissions: r.permissions || [],
    createdAt: r.created_at?.toISOString?.() ?? r.created_at,
    updatedAt: r.updated_at?.toISOString?.() ?? r.updated_at,
  }));
}