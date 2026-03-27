import { Pool } from "pg";
import { createLogger } from "@app/common-lib";

const log = createLogger("registrar:db");

function bool(v?: string) {
  return (v || "").toLowerCase() === "true";
}

export const pool = new Pool({
  host: process.env.PG_HOST || "localhost",
  port: Number(process.env.PG_PORT || 5432),
  user: process.env.PG_USER || "app",
  password: process.env.PG_PASSWORD || "app",
  database: process.env.PG_DATABASE || "iot_cert_mgr",
  ssl: bool(process.env.PG_SSL) ? { rejectUnauthorized: false } as any : false,
  min: Number(process.env.PG_POOL_MIN || 0),
  max: Number(process.env.PG_POOL_MAX || 10)
});

export async function initDb() {
  const r = await pool.query("select now() as now");
  log.info({ now: r.rows[0]?.now }, "db connected");
}
