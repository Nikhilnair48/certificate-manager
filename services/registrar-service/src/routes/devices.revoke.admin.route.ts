/**
 * Admin-initiated revoke
 * POST /v1/devices/:deviceId/revoke
 *
 * AuthZ (admin):
 *   Requires `devices.write` permission for the target org.
 *
 * Body:
 *   { orgId: string, reason?: string, serial?: string }
 *     - If `serial` omitted, uses registrar.devices.last_cert_serial.
 *
 * Flow:
 *   - Guard with buildRequireOrgPerms(["devices.write"])
 *   - Resolve serial (body.serial || device.last_cert_serial) → 409 if none
 *   - Call PKI /v1/certificates/revoke (S2S) with { serial, reason? }
 *   - Merge registrar.devices.metadata with revoke fields (non-destructive)
 *   - Return { revoked: true, orgId, deviceId, serial, notAfter }
 *
 * No DB migrations; reuses existing repos & PKI endpoint.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import axios from "axios";
import { createLogger, errors, s2sHeaders, buildRequireOrgPerms } from "@app/common-lib";
import { getDevice, patchDeviceMetadata } from "../repos/deviceRepo.js";

const log = createLogger("registrar:revoke:admin");

const Body = z.object({
  orgId: z.string().min(1),
  reason: z.string().min(1).max(200).optional(), // e.g., "keyCompromise" | "cessationOfOperation" | "superseded"
  serial: z.string().min(1).optional(),
});

export default async function route(app: FastifyInstance) {
  const requireOrgPerms = buildRequireOrgPerms();
  const requireDevicesWrite = requireOrgPerms(["devices.write"]);

  app.post(
    "/v1/devices/:deviceId/revoke",
    { preHandler: [requireDevicesWrite] },
    async (req, reply) => {
      const { deviceId } = (req.params as any) ?? {};
      const { orgId, reason, serial: bodySerial } = Body.parse(req.body ?? {});

      const row = await getDevice(orgId, deviceId);
      if (!row) return reply.code(404).send({ code: "ORG_OR_DEVICE_UNKNOWN" });

      const serial = bodySerial ?? row.last_cert_serial ?? "";
      if (!serial) return reply.code(409).send({ code: "NO_ACTIVE_CERT" });

      const SERVICE_KEY = process.env.SERVICE_KEY || "dev-service-key";
      const PKI_URL = process.env.PKI_URL || "http://localhost:4010";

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
        log.error({ err: e, orgId, deviceId, serial }, "pki revoke failed");
        throw errors.provider(e?.message || "upstream pki error");
      }

      const nowIso = new Date().toISOString();
      const merged = {
        ...(row.metadata ?? {}),
        state: "REVOKED",
        revokedAt: nowIso,
        revokeReason: reason ?? "unspecified",
        revokedBy: "ADMIN",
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