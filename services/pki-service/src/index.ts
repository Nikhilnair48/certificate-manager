import 'dotenv/config';
import Fastify from 'fastify';
import { z } from 'zod';
import { createLogger, errors, assertS2S } from '@app/common-lib';
import { loadOrCreateCa, issueFromCsr, revoke as revokeCert, crlJson, getChainPem } from './ca.js';
import { dbHealthCheck } from './db.js';

const log = createLogger('pki');
const app = Fastify({ loggerInstance: log });

const PORT = Number(process.env.PORT || 4010);
const SERVICE_KEY = process.env.SERVICE_KEY || 'dev-service-key';

// Healthy?
app.get('/v1/health', async () => {
  const db = await dbHealthCheck();
  return { ok: true, db };
});

// Public CRL (JSON view for PoC)
app.get("/v1/crl.json", async () => crlJson());

// Handy for local testing (returns Intermediate + Root in PEM)
app.get("/v1/chain.pem", async (_req, reply) => {
  const pem = await getChainPem();
  reply.header("content-type", "application/x-pem-file");
  return reply.send(pem);
});

// S2S guard only for /v1/certificates/*
app.addHook("onRequest", async (req) => {
  const p = req.routerPath || req.url || "";
  if (p.startsWith("/v1/certificates/")) {
    assertS2S(req, SERVICE_KEY);
  }
});

// ---- Issue from CSR ----
const IssueBody = z.object({
  orgId: z.string().min(1),
  deviceId: z.string().min(1),
  csrPem: z.string().min(1),
});

app.post("/v1/certificates/issue", async (req, reply) => {
  const { orgId, deviceId, csrPem } = IssueBody.parse(req.body);
  try {
    const ca = await loadOrCreateCa();
    const res = await issueFromCsr(ca, { orgId, deviceId, csrPem });
    return reply.send(res);
  } catch (e: any) {
    if (e?.code === "VALIDATION_ERROR") throw errors.validation(e.message);
    log.error(e, "issue failed");
    throw errors.provider("issue failed");
  }
});

// ---- Revoke ----
const RevokeBody = z.object({
  serial: z.string().min(1),
  reason: z.string().optional(),
});

app.post("/v1/certificates/revoke", async (req, reply) => {
  const { serial, reason } = RevokeBody.parse(req.body);
  try {
    const ca = await loadOrCreateCa();
    await revokeCert(ca, serial, reason || "unspecified");
    return reply.send({ ok: true });
  } catch (e: any) {
    log.error(e, "revoke failed");
    throw errors.provider("revoke failed");
  }
});

app.listen({ port: PORT, host: "0.0.0.0" })
  .then(() => log.info({ port: PORT }, "PKI service up"))
  .catch((err) => { log.error(err); process.exit(1); });