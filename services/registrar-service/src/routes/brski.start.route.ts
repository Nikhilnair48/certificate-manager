import type { FastifyInstance } from "fastify";
import { z } from "zod";
import crypto from "node:crypto";
import { createLogger, errors } from "@app/common-lib";
import { createSession } from "../repos/sessionRepo.js";

const log = createLogger("registrar");

export default async function route(app: FastifyInstance) {
  const Body = z.object({
    orgId: z.string().min(1),
    deviceId: z.string().min(1),
  });

  app.post("/v1/brski/pledge/start", async (req, reply) => {
    const { orgId, deviceId } = Body.parse(req.body);
    const sessionId = crypto.randomBytes(16).toString("hex");
    const nonce = crypto.randomBytes(16).toString("hex");
    try {
      const { expiresAt } = await createSession({
        sessionId,
        orgId,
        deviceId,
        nonce,
        ttlSec: 10 * 60, // 10 minutes
      });
      return reply.send({ sessionId, nonce, expiresAt });
    } catch (e: any) {
      log.error(e, "start failed");
      throw errors.provider("start failed");
    }
  });
}
