import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { listDevices } from "../repos/deviceRepo.js";

export default async function route(app: FastifyInstance) {
  app.get("/v1/devices", async (req, reply) => {
    const q = z.object({ orgId: z.string().optional() }).parse((req.query || {}) as any);
    const rows = await listDevices(q.orgId);
    return reply.send({ devices: rows });
  });
}
