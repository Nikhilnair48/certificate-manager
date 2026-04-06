// Small adapter so we can call your existing db.ts without guessing its exact API.
import * as raw from "../db.js"; // uses your existing file

type RowSet<T = any> = { rows: T[]; rowCount: number };

function pickQuery(): (text: string, params?: any[]) => Promise<RowSet> {
  const anyRaw = raw as any;
  if (typeof anyRaw.query === "function") return anyRaw.query.bind(anyRaw);
  if (typeof anyRaw.q === "function") return anyRaw.q.bind(anyRaw);
  if (anyRaw.pool?.query) return anyRaw.pool.query.bind(anyRaw.pool);
  throw new Error("db.ts must export query(), q(), or pool.query()");
}

export const query = pickQuery();