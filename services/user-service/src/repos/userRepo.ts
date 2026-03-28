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

export async function getUser(id: string): Promise<User | null> {
  const res = await pool.query(`select * from users where id = $1`, [id]);
  return res.rowCount ? toUser(res.rows[0]) : null;
}

export async function listUsers(filters: { status?: string; orgId?: string, phone?: string, email?:string } = {}): Promise<User[]> {
  const wh: string[] = [];
  const args: any[] = [];
  if (filters.status) { args.push(filters.status); wh.push(`status = $${args.length}`); }
  if (filters.orgId) { args.push(filters.orgId); wh.push(`org_id = $${args.length}`); }
  if (filters.phone) { args.push(filters.phone); wh.push(`phone = $${args.length}`); }
  if (filters.email) { args.push(filters.email); wh.push(`email = $${args.length}`); }
  const where = wh.length ? `where ${wh.join(' and ')}` : '';
  const res = await pool.query(`select * from users ${where} order by created_at desc` , args);
  return res.rows.map(toUser);
}

export async function updateUser(id: string, patch: UserPatch): Promise<User | null> {
  const sets: string[] = [];
  const args: any[] = [];
  function add(col: string, val: any) {
    args.push(val);
    sets.push(`${col} = $${args.length}`);
  }
  if (patch.email !== undefined) add('email', patch.email);
  if (patch.name !== undefined) add('name', patch.name);
  if (patch.status !== undefined) add('status', patch.status);
  if (patch.orgId !== undefined) add('org_id', patch.orgId);
  if (patch.metadata !== undefined) add('metadata', patch.metadata as any);

  if (!sets.length) {
    const r = await getUser(id);
    return r;
  }

  args.push(id);
  const sql = `update users set ${sets.join(', ')}, updated_at = now() where id = $${args.length} returning *`;
  const res = await pool.query(sql, args).catch((e) => {
    if (e?.code === '23505') {
      const err: any = new Error('duplicate key');
      err.statusCode = 409;
      throw err;
    }
    throw e;
  });
  return res.rowCount ? toUser(res.rows[0]) : null;
}

export async function deactivateUser(id: string): Promise<User | null> {
  const res = await pool.query(
    `update users
       set status = 'DEACTIVATED',
           deactivated_at = now(),
           updated_at = now()
     where id = $1
     returning *`,
    [id]
  );
  return res.rowCount ? toUser(res.rows[0]) : null;
}

export async function lookupByEmails(emails: string[]): Promise<User[]> {
  if (!emails.length) return [];
  const params = emails.map((_, i) => `$${i+1}`).join(',');
  const res = await pool.query(
    `select * from users where lower(email) in (${params})`,
    emails.map(e => e.toLowerCase())
  );
  return res.rows.map(toUser);
}
