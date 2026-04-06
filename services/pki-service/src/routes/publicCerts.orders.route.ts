import fp from "fastify-plugin";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { isAllowedDomain } from "../lib/allowlist.js";
import { upsertDcvChallenge, getDcvByOrder } from "../repos/publicCertRepo.js";
import { query } from "../db.js"; // use your real db.ts export

// import { EmsignClient } from "@app/emsign";
import { createEmSignClient } from "../emsign/factory.js";

// ---------- helpers to safely read emSign responses ----------
function extractOrderNumber(resp: any): string {
  return String(
    resp?.orderNumber ??
      resp?.data?.orderNumber ??
      resp?.data?.orderNo ??
      resp?.data?.order?.number ??
      ""
  );
}

function normalizeHttpDcv(resp: any, domain: string) {
  const list =
    (Array.isArray(resp?.dcvList) && resp.dcvList) ||
    (Array.isArray(resp?.data?.dcvList) && resp.data.dcvList) ||
    (Array.isArray(resp?.data?.dcvs) && resp.data.dcvs) ||
    (Array.isArray(resp?.dcvs) && resp.dcvs) ||
    (Array.isArray(resp?.data?.items) && resp.data.items) ||
    [];

  const d = String(domain).toLowerCase();
  const found = (list as any[]).find((it) => {
    const host = String(it?.domain ?? it?.fqdn ?? it?.host ?? "").toLowerCase();
    const meth = String(it?.method ?? it?.type ?? "").toUpperCase();
    return host === d && (meth === "HTTP" || meth === "HTTP-01");
  }) || (list as any[])[0] || {};

  const filename =
    String(found?.filename ?? found?.fileName ?? found?.file ?? found?.tokenFile ?? "dcv.txt");
  const content =
    String(found?.content ?? found?.value ?? found?.token ?? found?.key ?? "");
  const expiresAt =
    String(
      found?.expiresAt ??
        found?.expireAt ??
        found?.expiry ??
        found?.expiryDate ??
        new Date(Date.now() + 48 * 3600 * 1000).toISOString()
    );

  return { filename, content, expiresAt };
}

// ---------- env helpers ----------
// function emsign(): EmsignClient {
//   return new EmsignClient({
//     baseUrl: process.env.EMSIGN_BASE_URL!,
//     accountNumber: process.env.EMSIGN_ACCOUNT_NUMBER!,
//     accessKey: process.env.EMSIGN_ACCESS_KEY!,
//   });
// }
const emsign = () => createEmSignClient();

function dvProductCode(): string {
  const v = process.env.EMSIGN_PRODUCT_CODE_DV;
  if (!v) throw new Error("EMSIGN_PRODUCT_CODE_DV not set");
  return v;
}

function requestor() {
  return {
    name: process.env.ORG_CONTACT_NAME || "Administrator",
    email: process.env.ORG_EMAIL || "ops@sandrit.ai",
    isdCode: process.env.ORG_ISD_CODE || "+91",
    mobile: process.env.ORG_MOBILE || "0000000000",
  };
}

const CreateOrderBody = z.object({
  orgId: z.string().min(1),
  domain: z.string().min(1),
  csrPem: z.string().min(1),
  dcvMethod: z.literal("HTTP").default("HTTP"),
  product: z.literal("DV").default("DV"),
  idempotencyKey: z.string().min(5).max(100).optional(),
});

export default fp(async function publicOrders(app: FastifyInstance) {
  // Create order
  app.post("/v1/public-certs/orders", async (req, reply) => {
    const b = CreateOrderBody.parse(req.body);
    if (!isAllowedDomain(b.domain)) {
      return reply.code(400).send({ error: "DOMAIN_NOT_ALLOWED" });
    }

    const client = emsign();

    // 1) Create emSign order
    const orderResp: any = await client.generateOrderSSL({
      productCode: dvProductCode(),
      csrPem: b.csrPem,
      domain: b.domain,
      requestor: requestor(),
      dcvMethod: "HTTP",
    });
    const orderNumber = extractOrderNumber(orderResp);
    if (!orderNumber) {
      return reply.code(502).send({ error: "EMSIGN_NO_ORDER_NUMBER" });
    }

    // 2) Get DCV details for this order & domain
    const dcvResp: any = await client.getDcv(orderNumber);
    const dcv = normalizeHttpDcv(dcvResp, b.domain);

    // 3) Persist challenge
    await upsertDcvChallenge({
      orgId: b.orgId,
      domain: b.domain,
      filename: String(dcv.filename),
      content: String(dcv.content),
      orderNumber: String(orderNumber),
      expiresAt: String(dcv.expiresAt),
    });

    // 4) Audit
    await query(
      `insert into public.iam_audit_log (org_id, action, target_type, target_id, meta)
       values ($1,$2,$3,$4,$5)`,
      [b.orgId, "emsign.rest.order", "PUBLIC_TLS_CERT", orderNumber, JSON.stringify({ domain: b.domain })]
    );

    return reply.code(201).send({
      orderNumber,
      dcv: {
        method: "HTTP",
        host: b.domain,
        filename: dcv.filename,
        content: dcv.content,
        url: `http://${b.domain}/.well-known/pki-validation/${encodeURIComponent(dcv.filename)}`,
        expiresAt: dcv.expiresAt,
      },
      next: [`POST /v1/public-certs/orders/${orderNumber}/verify`],
    });
  });

  // Verify DCV
  app.post<{
    Params: { orderNumber: string };
  }>("/v1/public-certs/orders/:orderNumber/verify", async (req, reply) => {
    const { orderNumber } = req.params;
    const row = await getDcvByOrder(orderNumber);
    if (!row) return reply.code(404).send({ error: "ORDER_NOT_FOUND" });

    const client = emsign();

    // Your emsign client expects (orderNumber, token: unknown).
    // We pass a token object that includes method + the file content we stored.
    const token = {
      method: "HTTP",
      domain: row.domain,
      value: (row as any).content ?? undefined, // content persisted earlier
    };
    await client.verifyDcv(orderNumber, token);

    await query(
      `insert into public.iam_audit_log (org_id, action, target_type, target_id, meta)
       values ($1,$2,$3,$4,$5)`,
      [ (row as any).org_id, "emsign.rest.verifyDcv", "PUBLIC_TLS_CERT", orderNumber, JSON.stringify({ domain: row.domain })]
    );

    return reply.send({ verified: true });
  });

  // Status
  app.get<{
    Params: { orderNumber: string };
  }>("/v1/public-certs/orders/:orderNumber/status", async (req, reply) => {
    const { orderNumber } = req.params;
    const client = emsign();
    const s: any = await client.trackOrder(orderNumber);
    return reply.send({
      orderNumber,
      state: s?.state ?? s?.data?.state ?? s?.data?.status ?? null,
      lastUpdate: s?.lastUpdate ?? s?.data?.lastUpdate ?? null,
      reason: s?.reason ?? s?.data?.reason ?? null,
    });
  });
});