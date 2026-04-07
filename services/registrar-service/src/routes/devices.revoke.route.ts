/**
 * Device Revoke (device-initiated)
 * POST /v1/devices/revoke
 *
 * Auth:
 *   Authorization: Device <token>
 * Body:
 *   { orgId: string, deviceId: string, reason?: string }
 *
 * Flow:
 *   - Verify device token (requireDeviceAuth)
 *   - Read device snapshot; require last_cert_serial
 *   - Call PKI /v1/certificates/revoke (S2S) with serial + reason
 *   - Merge metadata with { state: "REVOKED", revokedAt, revokeReason }
 *   - Return { revoked: true, serial, notAfter }
 *
 * No migrations. Uses registrar.devices and PKI revoke.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import axios from "axios";
import { createLogger, errors, s2sHeaders } from "@app/common-lib";
import { requireDeviceAuth } from "../plugins/deviceAuth.js";
import { getDevice, patchDeviceMetadata } from "../repos/deviceRepo.js";

const log = createLogger("registrar:revoke");

const Body = z.object({
  orgId: z.string().min(1),
  deviceId: z.string().min(1),
  reason: z.string().min(1).max(200).optional(), // e.g., "keyCompromise" | "cessationOfOperation" | "superseded"
});

export default async function route(app: FastifyInstance) {
  app.post(
    "/v1/devices/revoke",
    { preHandler: [requireDeviceAuth()] },
    async (req, reply) => {
      const { orgId, deviceId, reason } = Body.parse(req.body ?? {});
      const row = await getDevice(orgId, deviceId);
      if (!row) return reply.code(404).send({ code: "ORG_OR_DEVICE_UNKNOWN" });

      const serial = row.last_cert_serial;
      if (!serial) return reply.code(409).send({ code: "NO_ACTIVE_CERT" });

      const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";
      const PKI_URL = process.env.PKI_URL || "http://localhost:4010";

      // Upstream revoke in PKI
      try {
        await axios.post(
          `${PKI_URL}/v1/certificates/revoke`,
          { serial, reason: reason ?? "unspecified" },
          { headers: s2sHeaders(SERVICE_KEY), timeout: 15_000 }
        );
      } catch (e: any) {
        const status = e?.response?.status;
        if (status === 404) return reply.code(404).send({ code: "CERT_NOT_FOUND" });
        if (status === 400) throw errors.validation(e?.response?.data?.message || "revoke failed");
        log.error({ err: e }, "pki revoke failed");
        throw errors.provider(e?.message || "upstream pki error");
      }

      // Merge registrar.devices.metadata with revoke state (do not clobber other fields)
      const nowIso = new Date().toISOString();
      const existing = row.metadata ?? {};
      const merged = {
        ...existing,
        state: "REVOKED",
        revokedAt: nowIso,
        revokeReason: reason ?? "unspecified",
      };
      await patchDeviceMetadata(orgId, deviceId, merged);

      return reply.send({
        revoked: true,
        orgId,
        deviceId,
        serial,
        notAfter: row.last_cert_not_after,
      });
    }
  );
}