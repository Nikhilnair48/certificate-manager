/**
 * Device Heartbeat
 * POST /v1/devices/heartbeat
 *
 * Auth:
 *   Authorization: Device <token>
 * Body:
 *   { orgId, deviceId, fw?, batteryPct? }
 *
 * Behavior:
 *  - Verifies token (requireDeviceAuth)
 *  - Updates liveness in registrar.devices.metadata:
 *      lastSeenAt, lastSeenIp, fw?, batteryPct?
 *  - Returns renewal hints and actions:
 *      notAfter, renewBy, actions: ["RENEW"] | []
 *
 * Env:
 *   HEARTBEAT_DEFAULT_NEXT_SEC=60
 *   RENEW_WINDOW_DAYS=30
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createLogger } from "@app/common-lib";
import { getDevice, updateDeviceLiveness } from "../repos/deviceRepo.js";
import { requireDeviceAuth } from "../plugins/deviceAuth.js";

const log = createLogger("registrar:heartbeat");
const NEXT_SEC = Number(process.env.HEARTBEAT_DEFAULT_NEXT_SEC || 60);
const RENEW_WINDOW_DAYS = Number(process.env.RENEW_WINDOW_DAYS || 30);

const Body = z.object({
  orgId: z.string().min(1),
  deviceId: z.string().min(1),
  fw: z.string().optional(),
  batteryPct: z.number().int().min(0).max(100).optional(),
});

export default async function route(app: FastifyInstance) {
  app.post(
    "/v1/devices/heartbeat",
    { preHandler: [requireDeviceAuth()] },
    async (req, reply) => {
      const { orgId, deviceId, fw, batteryPct } = Body.parse(req.body ?? {});
      const ip = (req.headers["x-real-ip"] as string) || (req.ip as string) || "";

      const nowIso = new Date().toISOString();
      await updateDeviceLiveness(orgId, deviceId, {
        lastSeenAt: nowIso,
        lastSeenIp: ip,
        fw,
        batteryPct,
      });

      const row = await getDevice(orgId, deviceId); // to compute actions based on cert
      const notAfter = row?.last_cert_not_after || null;

      let actions: string[] = [];
      let renewBy: string | null = null;

      if (notAfter) {
        const exp = new Date(notAfter).getTime();
        const now = Date.now();
        const windowMs = RENEW_WINDOW_DAYS * 24 * 3600 * 1000;
        if (now >= exp - windowMs) {
          actions.push("RENEW");
          // Suggest starting immediately; you could set a scheduled date if you prefer.
          renewBy = new Date(exp - Math.min(windowMs / 2, 7 * 24 * 3600 * 1000)).toISOString();
        }
      }

      return reply.send({
        ok: true,
        orgId,
        deviceId,
        now: nowIso,
        nextPollSec: NEXT_SEC,
        notAfter,
        renewBy,
        actions,
      });
    }
  );
}