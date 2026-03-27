import type { FastifyInstance } from "fastify";
import { z } from "zod";
import axios from "axios";
import { s2sHeaders, createLogger, errors } from "@app/common-lib";
import { getSession, consumeSession } from "../repos/sessionRepo.js";
import { upsertDevice } from "../repos/deviceRepo.js";

const log = createLogger("registrar");

export default async function route(app: FastifyInstance) {
  const Body = z.object({
    sessionId: z.string().min(8),
    csrPem: z.string().min(50)
  });

  app.post("/v1/brski/pledge/enroll", async (req, reply) => {
    const { sessionId, csrPem } = Body.parse(req.body);
    const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";
    const PKI_URL = process.env.PKI_URL || "http://localhost:4010";

    const sess = await getSession(sessionId);
    if (!sess) throw errors.validation("invalid session");
    if (sess.status !== "PENDING") throw errors.validation("session already consumed");
    if (new Date(sess.expires_at).getTime() < Date.now()) throw errors.validation("session expired");

    try {
      const r = await axios.post(
        `${PKI_URL}/v1/certificates/issue`,
        { orgId: sess.org_id, deviceId: sess.device_id, csrPem },
        { headers: s2sHeaders(SERVICE_KEY) }
      );
      const payload = r.data as { certPem: string; chainPem: string; meta: { serial: string; notAfter: string } };
      // upsert device record
      await upsertDevice({
        orgId: sess.org_id,
        deviceId: sess.device_id,
        serial: payload.meta?.serial,
        notAfter: payload.meta?.notAfter,
      });
      await consumeSession(sessionId);
      return reply.send(payload);
    } catch (e: any) {
      const status = e?.response?.status;
      if (status === 400) throw errors.validation(e.response?.data?.message || "enroll failed");
      log.error(e, "enroll failed");
      throw errors.provider(e.message || "upstream pki error");
    }
  });
}
