import 'dotenv/config';
import { Pool, PoolClient, QueryResult } from 'pg';

let _pool: Pool | null = null;

function bool(v: string | undefined, def=false) {
  if (v === undefined) return def;
  return ['1','true','yes','on'].includes(v.toLowerCase());
}

export function getPool(): Pool {
  if (_pool) return _pool;
  _pool = new Pool({
    host: process.env.PG_HOST || 'localhost',
    port: Number(process.env.PG_PORT || 5432),
    user: process.env.PG_USER || 'certmgr',
    password: process.env.PG_PASSWORD || 'certmgr',
    database: process.env.PG_DATABASE || 'certmgr',
    ssl: bool(process.env.PG_SSL) ? { rejectUnauthorized: false } as any : undefined,
    min: Number(process.env.PG_POOL_MIN || 0),
    max: Number(process.env.PG_POOL_MAX || 10),
  });
  return _pool;
}

export async function query<T=any>(text: string, params?: any[], client?: PoolClient): Promise<QueryResult<T>> {
  const runner = client ?? getPool();
  return runner.query<T>(text, params);
}

export async function withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const res = await fn(client);
    await client.query('COMMIT');
    return res;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    client.release();
  }
}
