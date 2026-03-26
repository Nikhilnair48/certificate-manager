import "dotenv/config";
import Fastify from "fastify";
import { z } from "zod";
import { createLogger, errors, assertS2S } from "@app/common-lib";
import { loadOrCreateCa, issueFromCsr, revoke as revokeCert, crlJson, getChainPem } from "./ca.js";

const log = createLogger("pki");
const app = Fastify({ loggerInstance: log });

const PORT = Number(process.env.PORT || 4010);
const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";

// Health
app.get("/v1/health", async () => ({ ok: true }));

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

app.listen({ port: PORT, host: "0.0.0.0" })
  .then(() => log.info({ port: PORT }, "PKI service up"))
  .catch((err) => { log.error(err); process.exit(1); });