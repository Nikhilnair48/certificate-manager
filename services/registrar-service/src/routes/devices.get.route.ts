import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { buildRequireOrgPerms } from "@app/common-lib";
import { listDevices } from "../repos/deviceRepo.js";

export default async function route(app: FastifyInstance) {
  // Require devices.read when an orgId is provided (normal case).
  // If orgId is omitted, the guard’s default resolver won’t find an org
  // and enforcement will be skipped (keeps current “list all” behavior).
  const requireOrgPerms = buildRequireOrgPerms();
  const requireDevicesRead = requireOrgPerms(["devices.read"]);

  app.get(
    "/v1/devices",
    { preHandler: [requireDevicesRead] },
    async (req, reply) => {
      const q = z
        .object({ orgId: z.string().optional() })
        .parse((req.query || {}) as any);

      const rows = await listDevices(q.orgId);
      return reply.send({ devices: rows });
    }
  );
}