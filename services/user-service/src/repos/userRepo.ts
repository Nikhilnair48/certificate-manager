import { pool } from "../db.js";
import { User, UserCreate, UserPatch } from "../models.js";
import { randomUUID } from "node:crypto";

function toUser(r: any): User {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    status: r.status,
    orgId: r.org_id,
    createdAt: r.created_at?.toISOString?.() ?? r.created_at,
    updatedAt: r.updated_at?.toISOString?.() ?? r.updated_at,
    deactivatedAt: r.deactivated_at ? (r.deactivated_at?.toISOString?.() ?? r.deactivated_at) : null,
    metadata: r.metadata ?? null,
  };
}

export async function createUser(input: UserCreate): Promise<User> {
  const id = randomUUID();
  const status = input.status ?? 'ACTIVE';
  const res = await pool.query(
    `insert into users (id, email, phone, name, status, org_id, metadata)
     values ($1, $2, $3, $4, $5, $6, coalesce($7, '{}'::jsonb))
     returning *`,
    [id, input.email, input.phone, input.name ?? null, status, input.orgId ?? null, input.metadata ?? null]
  ).catch((e) => {
    if (e?.code === '23505') {
      const err: any = new Error('email already exists');
      err.statusCode = 409;
      throw err;
    }
    throw e;
  });
  return toUser(res.rows[0]);
}
