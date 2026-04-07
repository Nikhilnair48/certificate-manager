import "dotenv/config";
import Fastify from "fastify";
import axios from "axios";
import { z } from "zod";
import { createLogger, errors, assertS2S } from "@app/common-lib";
import multipart from "@fastify/multipart";

import { initDb } from "./db.js";

const log = createLogger("registrar");
const app = Fastify({ loggerInstance: log });

import brskiStart from "./routes/brski.start.route.js";
import brskiEnroll from "./routes/brski.enroll.route.js";
import devicesGet from "./routes/devices.get.route.js";
import devicesPost from "./routes/devices.post.route.js";
import devicesGetById from "./routes/devices.getById.route.js";
import devicesPatch from "./routes/devices.patch.route.js";
import manualBulk from "./routes/manual.bulk.route.js";
import generateCsr from "./routes/csr.generate.route.js";
import devicesEnroll from "./routes/devices.enroll.routes.js";
import devicesEnrollSubmit from "./routes/devices.enroll.submitCsr.route.js";
import devicesHeartbeat from "./routes/devices.heartbeat.route.js";
import devicesRenew from "./routes/devices.renew.route.js";
import devicesRevoke from "./routes/devices.revoke.route.js";
import devicesRevokeAdmin from "./routes/devices.revoke.admin.route.js";
import devicesAuth from "./routes/devices.auth.routes.js";


import { upsertDevice } from "./repos/deviceRepo.js";

const PORT = Number(process.env.PORT || 4011);
const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";
const PKI_URL = process.env.PKI_URL || "http://localhost:4010";

app.get("/v1/health", async () => ({ ok: true }));

// Centralized JWT → 401 mapping (preHandlers like buildRequireOrgPerms may throw)
app.setErrorHandler((err, req, reply) => {
  const msg = String(err?.message || "");
  if (err?.name === "TokenExpiredError" || /jwt expired/i.test(msg)) {
    return reply.code(401).send({ code: "UNAUTHENTICATED", message: "jwt expired" });
  }
  if (err?.name === "JsonWebTokenError") {
    return reply.code(401).send({ code: "UNAUTHENTICATED", message: "invalid token" });
  }
  // All other errors → default
  reply.send(err);
});

// Admin/API-only entry to mint a device cert from a CSR (manual fallback).
const ManualIssueSchema = z.object({
  orgId: z.string().min(1),
  deviceId: z.string().min(1),
  csrPem: z.string().min(1)
});

app.addHook("onRequest", async (req) => {
  const p = req.routerPath || req.url || "";
  const needsKey = p.startsWith("/v1/manual/");
  if (needsKey) {
    assertS2S(req, SERVICE_KEY);
  }
});

app.post("/v1/manual/issue", async (req, reply) => {
  const { orgId, deviceId, csrPem } = ManualIssueSchema.parse(req.body);
  try {
    const r = await axios.post(
      `${PKI_URL}/v1/certificates/issue`,
      { orgId, deviceId, csrPem },
      { headers: { "x-service-key": SERVICE_KEY } }
    );
    const payload = r.data as { certPem: string; chainPem: string; meta: { serial: string; notAfter: string } };

    // Refresh device snapshot
    await upsertDevice({
      orgId,
      deviceId,
      serial: payload.meta?.serial,
      notAfter: payload.meta?.notAfter,
    });

    return reply.send(payload);
  } catch (e: any) {
    const status = e?.response?.status;
    if (status === 400) throw errors.validation(e.response?.data?.message || "issue failed");
    throw errors.provider(e.message || "upstream pki error");
  }
});

app.post("/v1/manual/revoke", async (req, reply) => {
  const body = (req.body as any) || {};
  if (!body.serial) throw errors.validation("serial required");
  try {
    const r = await axios.post(
      `${PKI_URL}/v1/certificates/revoke`,
      { serial: body.serial, reason: body.reason || "unspecified" },
      { headers: { "x-service-key": SERVICE_KEY } }
    );
    return reply.send(r.data);
  } catch (e: any) {
    throw errors.provider(e.message || "upstream pki error");
  }
});

// Register core routes
app.register(brskiStart);
app.register(brskiEnroll);
app.register(devicesGet);
app.register(devicesPost);
app.register(devicesGetById);
app.register(devicesPatch);
app.register(generateCsr);
app.register(devicesEnroll);
app.register(devicesEnrollSubmit);
app.register(devicesHeartbeat);
app.register(devicesRenew);
app.register(devicesRevoke);
app.register(devicesRevokeAdmin);
app.register(devicesAuth);

// Multipart for bulk endpoint
app.register(multipart, {
  attachFieldsToBody: false,
  limits: { files: 1, fileSize: (Number(process.env.BULK_MAX_BYTES) || 10 * 1024 * 1024) },
});

app.register(manualBulk);

// Boot
initDb()
  .then(() => app.listen({ port: PORT, host: "0.0.0.0" }))
  .catch(err => { log.error(err); process.exit(1); });