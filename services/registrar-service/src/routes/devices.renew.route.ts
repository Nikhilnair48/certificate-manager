/**
 * Device Renew
 * POST /v1/devices/renew
 *
 * Auth:
 *   Authorization: Device <token>
 * Body:
 *   { orgId, deviceId, csrPem }
 *
 * Policy:
 *   - Enforce renewal window: allowed when now >= (notAfter - RENEW_WINDOW_DAYS)
 *   - If no active cert on record → 409 NO_ACTIVE_CERT
 *
 * Env:
 *   RENEW_WINDOW_DAYS=30
 *   RENEW_GRACE_DAYS=15  (not enforced by default for demo; set if you want)
 *
 * Upstream:
 *   Calls PKI /v1/certificates/issue (S2S) to mint new cert
 *   Updates registrar snapshot via upsertDevice
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import axios from "axios";
import { createLogger, errors, s2sHeaders } from "@app/common-lib";
import { getDevice, upsertDevice } from "../repos/deviceRepo.js";
import { requireDeviceAuth } from "../plugins/deviceAuth.js";

const log = createLogger("registrar:renew");
const RENEW_WINDOW_DAYS = Number(process.env.RENEW_WINDOW_DAYS || 30);
const RENEW_GRACE_DAYS = Number(process.env.RENEW_GRACE_DAYS || 0); // 0 = disabled for demo

const Body = z.object({
  orgId: z.string().min(1),
  deviceId: z.string().min(1),
  csrPem: z.string().min(50),
});

export default async function route(app: FastifyInstance) {
  app.post(
    "/v1/devices/renew",
    { preHandler: [requireDeviceAuth()] },
    async (req, reply) => {
      const { orgId, deviceId, csrPem } = Body.parse(req.body ?? {});
      const row = await getDevice(orgId, deviceId);
      if (!row) return reply.code(404).send({ code: "ORG_OR_DEVICE_UNKNOWN" });

      const notAfter = row.last_cert_not_after;
      if (!notAfter) return reply.code(409).send({ code: "NO_ACTIVE_CERT" });

      const now = Date.now();
      const exp = new Date(notAfter).getTime();
      const windowMs = RENEW_WINDOW_DAYS * 24 * 3600 * 1000;
      const graceMs  = RENEW_GRACE_DAYS * 24 * 3600 * 1000;

      if (now < exp - windowMs) {
        return reply.code(409).send({ code: "RENEW_TOO_EARLY", notAfter });
      }
      if (RENEW_GRACE_DAYS > 0 && now > exp + graceMs) {
        return reply.code(410).send({ code: "CERT_EXPIRED", notAfter });
      }

      const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";
      const PKI_URL = process.env.PKI_URL || "http://localhost:4010";

      let payload: { certPem: string; chainPem: string; meta: { serial: string; notAfter: string } };
      try {
        const r = await axios.post(
          `${PKI_URL}/v1/certificates/issue`,
          { orgId, deviceId, csrPem },
          { headers: s2sHeaders(SERVICE_KEY) }
        );
        payload = r.data as any;
      } catch (e: any) {
        const status = e?.response?.status;
        if (status === 400) throw errors.validation(e.response?.data?.message || "issue failed");
        log.error({ err: e }, "pki issue failed");
        throw errors.provider(e?.message || "upstream pki error");
      }

      await upsertDevice({
        orgId,
        deviceId,
        serial: payload.meta?.serial,
        notAfter: payload.meta?.notAfter,
      });

      return reply.code(201).send({
        orgId,
        deviceId,
        certPem: payload.certPem,
        chainPem: payload.chainPem,
        serial: payload.meta?.serial,
        notAfter: payload.meta?.notAfter,
      });
    }
  );
}