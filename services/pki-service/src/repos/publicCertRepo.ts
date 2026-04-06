import { query } from "../lib/sql.js";

export async function upsertDcvChallenge(p: {
  orgId: string; domain: string; filename: string; content: string;
  orderNumber: string; expiresAt: string;
}) {
  await query(
    `insert into public.public_dcv_challenges
       (org_id, domain, method, filename, content, order_number, expires_at)
     values ($1,$2,'HTTP',$3,$4,$5,$6)
     on conflict (domain, filename) do update
       set content = excluded.content,
           order_number = excluded.order_number,
           expires_at = excluded.expires_at`,
    [p.orgId, p.domain, p.filename, p.content, p.orderNumber, p.expiresAt]
  );
}

export async function getDcvByHostAndFile(domain: string, filename: string) {
  const r = await query<{ content: string; expires_at: string }>(
    `select content, expires_at
       from public.public_dcv_challenges
      where domain=$1 and filename=$2 and expires_at > now()
      limit 1`,
    [domain, filename]
  );
  return r.rowCount ? r.rows[0] : null;
}