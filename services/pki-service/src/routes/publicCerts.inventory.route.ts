import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
// import { EmsignClient } from "@app/emsign";
import { createEmSignClient } from "../emsign/factory.js";
import {
  getDcvByOrder,
  listPublicTls,
  registerManualPublicTls,
  upsertPublicTlsFromEmSign,
} from "../repos/publicCertRepo.js";
import { parseCertMeta } from "../lib/certMeta.js";
import { isAllowedDomain } from "../lib/allowlist.js";
import { query } from "../db.js";

// ---------- env / client ----------
// function emsign(): EmsignClient {
//   return new EmsignClient({
//     baseUrl: process.env.EMSIGN_BASE_URL!,
//     accountNumber: process.env.EMSIGN_ACCOUNT_NUMBER!,
//     accessKey: process.env.EMSIGN_ACCESS_KEY!,
//   });
// }
const emsign = () => createEmSignClient();

// ---------- helpers ----------
function extractCertBundle(resp: any) {
  const certPem =
    resp?.certPem ??
    resp?.certificate ??
    resp?.data?.certPem ??
    resp?.data?.certificate ??
    resp?.data?.cert ??
    "";
  const chainPem =
    resp?.chainPem ??
    resp?.caBundle ??
    resp?.data?.chainPem ??
    resp?.data?.caBundle ??
    "";
  return { certPem: String(certPem), chainPem: String(chainPem) };
}

const FinalizeBody = z.object({
  orgId: z.string().min(1),
  installedOn: z.string().optional(),
  pathKey: z.string().optional(),
  pathCert: z.string().optional(),
  pathChain: z.string().optional(),
});

const RegisterBody = z.object({
  orgId: z.string().min(1),
  domain: z.string().min(1),
  source: z.literal("manual").default("manual"),
  issuerCn: z.string().min(1),
  notBefore: z.string().min(1),
  notAfter: z.string().min(1),
  fingerprintSha256: z.string().regex(/^[A-F0-9]{64}$/i),
  pathKey: z.string().optional(),
  pathCert: z.string().optional(),
  pathChain: z.string().optional(),
  installedOn: z.string().optional(),
});

export default fp(async function publicInventory(app: FastifyInstance) {
  // Finalize – download certificate and inventory it
  app.post<{
    Params: { orderNumber: string };
  }>("/v1/public-certs/orders/:orderNumber/finalize", async (req, reply) => {
    const { orderNumber } = req.params;
    const b = FinalizeBody.parse(req.body);

    const dcv = await getDcvByOrder(orderNumber);
    if (!dcv) return reply.code(404).send({ error: "ORDER_NOT_FOUND" });

    const client = emsign();
    const certResp: any = await client.getCertificate(orderNumber);
    const { certPem } = extractCertBundle(certResp);

    if (!certPem) {
      return reply.code(502).send({ error: "EMSIGN_NO_CERT_PEM" });
    }

    const meta = parseCertMeta(certPem);

    const id = await upsertPublicTlsFromEmSign({
      orgId: String(b.orgId),
      domain: String((dcv as any).domain),
      orderNumber: String(orderNumber),
      issuerCn: String(meta.issuerCn),
      notBefore: meta.notBefore.toISOString(),
      notAfter: meta.notAfter.toISOString(),
      fingerprintSha256: String(meta.fingerprintSha256),
      pathKey: b.pathKey ?? null,
      pathCert: b.pathCert ?? null,
      pathChain: b.pathChain ?? null,
      installedOn: b.installedOn ?? null,
    });

    await query(
      `insert into public.iam_audit_log (org_id, action, target_type, target_id, meta)
       values ($1,$2,$3,$4,$5)`,
      [ b.orgId, "public-cert.register", "PUBLIC_TLS_CERT", String(id),
        JSON.stringify({ domain: (dcv as any).domain, orderNumber }) ]
    );

    return reply.code(201).send({
      id,
      orderNumber,
      domain: (dcv as any).domain,
      issuerCn: meta.issuerCn,
      notBefore: meta.notBefore.toISOString(),
      notAfter: meta.notAfter.toISOString(),
      fingerprintSha256: meta.fingerprintSha256,
      installedOn: b.installedOn ?? null,
      pathCert: b.pathCert ?? null,
      pathKey: b.pathKey ?? null,
    });
  });

  // Register a manually-installed cert (e.g., existing api.sandrit.ai)
  app.post("/v1/public-certs/register", async (req, reply) => {
    const b = RegisterBody.parse(req.body);
    if (!isAllowedDomain(b.domain)) {
      return reply.code(400).send({ error: "DOMAIN_NOT_ALLOWED" });
    }

    const id = await registerManualPublicTls({
      orgId: b.orgId,
      domain: b.domain,
      issuerCn: b.issuerCn,
      notBefore: b.notBefore,
      notAfter: b.notAfter,
      fingerprintSha256: b.fingerprintSha256,
      pathKey: b.pathKey ?? null,
      pathCert: b.pathCert ?? null,
      pathChain: b.pathChain ?? null,
      installedOn: b.installedOn ?? null,
    });

    await query(
      `insert into public.iam_audit_log (org_id, action, target_type, target_id, meta)
       values ($1,$2,$3,$4,$5)`,
      [ b.orgId, "public-cert.register", "PUBLIC_TLS_CERT", String(id),
        JSON.stringify({ domain: b.domain, source: "manual" }) ]
    );

    return reply.code(201).send({ id });
  });

  // List inventory
  app.get("/v1/public-certs", async (req, reply) => {
    const { orgId, domain, source, expiringBefore, page, limit } = (req.query as any) || {};
    const result = await listPublicTls({
      orgId, domain, source, expiringBefore,
      page: page ? parseInt(String(page), 10) : undefined,
      limit: limit ? parseInt(String(limit), 10) : undefined,
    });
    return reply.send({
      items: result.items.map((r: any) => ({
        id: r.id,
        domain: r.domain,
        issuerCn: r.issuer_cn,
        notAfter: r.not_after,
        fingerprintSha256: r.fingerprint_sha256,
        installedOn: r.installed_on,
        revokedAt: r.revoked_at,
        source: r.source,
      })),
      page: result.page,
      limit: result.limit,
      count: result.count,
    });
  });
});