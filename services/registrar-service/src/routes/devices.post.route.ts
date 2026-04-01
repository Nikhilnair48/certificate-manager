import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createDevice } from "../repos/deviceRepo.js";

const Body = z.object({
  orgId: z.string().min(1),
  deviceId: z.string().min(1),
  // Optional for future, ignored for now (no column yet)
  metadata: z.record(z.any()).optional(),
});

export default async function route(app: FastifyInstance) {
  app.post("/v1/devices", async (req, reply) => {
    const { orgId, deviceId } = Body.parse(req.body ?? {});
    const row = await createDevice(orgId, deviceId);
    return reply.code(201).send({ device: row });
  });
}