import { Pool, PoolConfig } from "pg";

const cfg: PoolConfig = {
  host: process.env.PG_HOST || "localhost",
  port: Number(process.env.PG_PORT || 5432),
  user: process.env.PG_USER || "app",
  password: process.env.PG_PASSWORD || "app",
  database: process.env.PG_DATABASE || "iot_cert_mgr",
  ssl: (/^(true|1)$/i).test(process.env.PG_SSL || "false") ? { rejectUnauthorized: false } : undefined,
  max: Number(process.env.PG_POOL_MAX || 10),
  min: Number(process.env.PG_POOL_MIN || 0),
};

export const pool = new Pool(cfg);

export async function ping(): Promise<void> {
  await pool.query("select 1");
}

export async function withTx<T>(fn: (client: any) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch {}
    throw e;
  } finally {
    client.release();
  }
}
