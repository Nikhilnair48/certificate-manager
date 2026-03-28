// src/db.ts
import { Pool } from 'pg';

const {
  PG_HOST = 'localhost',
  PG_PORT = '5432',
  PG_USER = 'app',
  PG_PASSWORD = 'app',
  PG_DATABASE = 'iot_cert_mgr',
  PG_SSL = 'false',
  PG_POOL_MIN = '0',
  PG_POOL_MAX = '10',
} = process.env;

export const pool = new Pool({
  host: PG_HOST,
  port: Number(PG_PORT),
  user: PG_USER,
  password: PG_PASSWORD,
  database: PG_DATABASE,
  ssl: /^true$/i.test(PG_SSL) ? { rejectUnauthorized: false } : false,
  min: Number(PG_POOL_MIN || '0'),
  max: Number(PG_POOL_MAX || '10'),
});

export async function pingDb(): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('select 1');
    return true;
  } finally {
    client.release();
  }
}