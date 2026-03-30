import pg from "pg";

const {
  PG_HOST = "localhost",
  PG_PORT = "5432",
  PG_USER = "app",
  PG_PASSWORD = "app",
  PG_DATABASE = "iot_cert_mgr",
  PG_SSL = "false",
  PG_POOL_MIN = "0",
  PG_POOL_MAX = "10",
} = process.env;

export const pool = new pg.Pool({
  host: PG_HOST, port: Number(PG_PORT),
  user: PG_USER, password: PG_PASSWORD, database: PG_DATABASE,
  ssl: PG_SSL === "true" ? { rejectUnauthorized: false } : false,
  min: Number(PG_POOL_MIN), max: Number(PG_POOL_MAX),
});

export async function query<T = any>(text: string, params?: any[]): Promise<pg.QueryResult<T>> {
  return pool.query(text, params);
}
export async function withTx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try { await client.query("BEGIN"); const out = await fn(client); await client.query("COMMIT"); return out; }
  catch (e) { try { await client.query("ROLLBACK"); } catch {}; throw e; }
  finally { client.release(); }
}