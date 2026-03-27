import type { FastifyInstance } from "fastify";
import { z } from "zod";
import axios from "axios";
import { s2sHeaders, createLogger, errors } from "@app/common-lib";
import { getSession, upsertDevice } from "../store.js";

const log = createLogger("registrar");

export default async function route(app: FastifyInstance) {
  const Body = z.object({
    sessionId: z.string().min(8),
    csrPem: z.string().min(50)
  });

  app.post("/v1/brski/pledge/enroll", async (req, reply) => {
    const { sessionId, csrPem } = Body.parse(req.body);
    const session = getSession(sessionId);
    if (!session) throw errors.expired("session not found/expired");

    // Basic nonce expiry check (defense-in-depth)
    if (new Date(session.voucher.expiresAt).getTime() < Date.now()) {
      throw errors.expired("voucher expired");
    }

    // Optional: lightweight sanity (avoid heavy CSR parsing for PoC)
    if (!/-----BEGIN CERTIFICATE REQUEST-----/.test(csrPem)) {
      throw errors.validation("invalid csrPem");
    }

    // Call PKI to issue
    const PKI_URL = process.env.PKI_URL || "http://localhost:4010";
    const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";

    const payload = {
      orgId: session.voucher.orgId,
      deviceId: session.voucher.pledgeId,
      csrPem
    };

    const r = await axios.post(
      `${PKI_URL}/v1/pki/issue`,
      payload,
      { headers: s2sHeaders(SERVICE_KEY) }
    );

    // Update device state
    upsertDevice({
      deviceId: session.voucher.pledgeId,
      orgId: session.voucher.orgId,
      status: "ENROLLED",
      lastEvent: `cert-issued:${r.data?.meta?.serial || "n/a"}`,
      certSerial: r.data?.meta?.serial
    });

    log.info({
      deviceId: session.voucher.pledgeId,
      orgId: session.voucher.orgId,
      serial: r.data?.meta?.serial
    }, "device enrolled");

    return reply.send(r.data); // { certPem, chainPem, meta }
  });
}