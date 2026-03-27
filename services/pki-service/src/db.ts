import { Pool } from 'pg';

const {
  PG_HOST = 'localhost',
  PG_PORT = '5432',
  PG_USER = 'certmgr',
  PG_PASSWORD = 'certmgr',
  PG_DATABASE = 'certmgr',
  PG_SSL = 'false',
  PG_POOL_MIN = '0',
  PG_POOL_MAX = '10',
} = process.env;

const pool = new Pool({
  host: PG_HOST,
  port: Number(PG_PORT),
  user: PG_USER,
  password: PG_PASSWORD,
  database: PG_DATABASE,
  min: Number(PG_POOL_MIN),
  max: Number(PG_POOL_MAX),
  ssl: PG_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});

export async function dbHealthCheck(): Promise<{ ok: boolean; error?: string }> {
  try {
    await pool.query('select 1');
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'db error' };
  }
}

export const query = (text: string, params?: any[]) => pool.query(text, params);

export default pool;