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

export async function getDcvByOrder(orderNumber: string) {
  const r = await query<{ org_id: string; domain: string }>(
    `select org_id, domain from public.public_dcv_challenges where order_number=$1 limit 1`,
    [orderNumber]
  );
  return r.rowCount ? r.rows[0] : null;
}

export async function upsertPublicTlsFromEmSign(p: {
  orgId: string; domain: string; orderNumber: string;
  issuerCn: string; notBefore: string; notAfter: string; fingerprintSha256: string;
  pathKey?: string | null; pathCert?: string | null; pathChain?: string | null; installedOn?: string | null;
}) {
  const r = await query<{ id: number }>(
    `insert into public.public_tls_certificates
      (org_id, domain, source, order_number, issuer_cn, not_before, not_after, fingerprint_sha256,
       path_key, path_cert, path_chain, installed_on)
     values ($1,$2,'emsign_rest',$3,$4,$5,$6,$7,$8,$9,$10,$11)
     on conflict (order_number) where order_number is not null
     do update set issuer_cn=excluded.issuer_cn, not_before=excluded.not_before, not_after=excluded.not_after,
                  fingerprint_sha256=excluded.fingerprint_sha256,
                  path_key=excluded.path_key, path_cert=excluded.path_cert, path_chain=excluded.path_chain,
                  installed_on=excluded.installed_on
     returning id`,
    [p.orgId, p.domain, p.orderNumber, p.issuerCn, p.notBefore, p.notAfter, p.fingerprintSha256,
     p.pathKey ?? null, p.pathCert ?? null, p.pathChain ?? null, p.installedOn ?? null]
  );
  return r.rows[0].id;
}

export async function registerManualPublicTls(p: {
  orgId: string; domain: string; issuerCn: string; notBefore: string; notAfter: string;
  fingerprintSha256: string; pathKey?: string | null; pathCert?: string | null; pathChain?: string | null; installedOn?: string | null;
}) {
  const r = await query<{ id: number }>(
    `insert into public.public_tls_certificates
      (org_id, domain, source, order_number, issuer_cn, not_before, not_after, fingerprint_sha256,
       path_key, path_cert, path_chain, installed_on)
     values ($1,$2,'manual',null,$3,$4,$5,$6,$7,$8,$9,$10)
     returning id`,
    [p.orgId, p.domain, p.issuerCn, p.notBefore, p.notAfter, p.fingerprintSha256,
     p.pathKey ?? null, p.pathCert ?? null, p.pathChain ?? null, p.installedOn ?? null]
  );
  return r.rows[0].id;
}

export async function listPublicTls(filters: {
  orgId?: string; domain?: string; source?: string; expiringBefore?: string;
  page?: number; limit?: number;
}) {
  const where: string[] = [];
  const args: any[] = [];
  function add(sql: string, v: any) { args.push(v); where.push(`${sql} $${args.length}`); }
  if (filters.orgId) add("org_id =", filters.orgId);
  if (filters.domain) add("domain =", filters.domain);
  if (filters.source) add("source =", filters.source);
  if (filters.expiringBefore) add("not_after <", filters.expiringBefore);
  const W = where.length ? `where ${where.join(" and ")}` : "";
  const page = Math.max(1, filters.page || 1);
  const limit = Math.min(100, Math.max(1, filters.limit || 20));
  const rows = await query(
    `select id, domain, source, order_number, issuer_cn, not_before, not_after,
            fingerprint_sha256, installed_on, revoked_at
       from public.public_tls_certificates
       ${W}
       order by not_after desc
       limit ${limit} offset ${(page - 1) * limit}`,
    args
  );
  const count = await query<{ count: string }>(`select count(1) from public.public_tls_certificates ${W}`, args);
  return { items: rows.rows, page, limit, count: Number(count.rows[0].count) };
}