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

export async function seedRegistry(): Promise<void> {
  const perms = [
    { key: "org.read",         description: "View organization settings" },
    { key: "org.write",        description: "Update organization settings" },
    { key: "users.read",       description: "List and view users" },
    { key: "users.write",      description: "Create/update/deactivate users" },
    { key: "iam.roles.read",   description: "View roles and assignments" },
    { key: "iam.roles.write",  description: "Manage roles and assignments" },
    { key: "iam.members.read", description: "View org memberships" },
    { key: "iam.members.write",description: "Manage org memberships" },
    { key: "devices.read",     description: "View devices" },
    { key: "devices.write",    description: "Register/update devices" },
    { key: "certs.read",       description: "View certificates" },
    { key: "certs.write",      description: "Issue/revoke certificates" },
    { key: "billing.read",     description: "View billing" },
    { key: "billing.write",    description: "Manage billing" },
  ] as Array<{ key: string; description: string }>;

  // Upsert permissions
  await query(
    `INSERT INTO permissions (key, description) VALUES
       ${perms.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(",")}
     ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description`,
    perms.flatMap(p => [p.key, p.description])
  );

  // Seed templates (let DB generate UUID ids)
  const templates: Array<{ name: string; description: string; permissions: string[] }> = [
    {
      name: "SUPERADMIN",
      description: "Platform superuser (all permissions across orgs)",
      permissions: perms.map(p => p.key),
    },
    {
      name: "ORG_ADMIN",
      description: "Admin for an organization",
      permissions: [
        "org.read","org.write",
        "users.read","users.write",
        "iam.roles.read","iam.roles.write","iam.members.read","iam.members.write",
        "devices.read","devices.write",
        "certs.read","certs.write",
        "billing.read","billing.write",
      ],
    },
    {
      name: "ORG_USER",
      description: "Standard organization user",
      permissions: ["org.read","users.read","devices.read","certs.read","billing.read"],
    },
  ];

  for (const t of templates) {
    await query(
      `INSERT INTO role_templates (name, description, permissions)
       VALUES ($1, $2, $3)
       ON CONFLICT (name) DO UPDATE
         SET description = EXCLUDED.description,
             permissions = EXCLUDED.permissions`,
      [t.name, t.description, t.permissions]
    );
  }
}