import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { buildRequireOrgPerms } from "@app/common-lib";
import { createDevice } from "../repos/deviceRepo.js";

const Body = z.object({
  orgId: z.string().min(1),
  deviceId: z.string().min(1),
  metadata: z.record(z.any()).optional(),
});

export default async function route(app: FastifyInstance) {
  // Require devices.write for the target org (resolved from body.orgId)
  const requireOrgPerms = buildRequireOrgPerms();
  const requireDevicesWrite = requireOrgPerms(["devices.write"]);

  app.post(
    "/v1/devices",
    { preHandler: [requireDevicesWrite] },
    async (req, reply) => {
      const { orgId, deviceId, metadata } = Body.parse(req.body ?? {});
      const row = await createDevice(orgId, deviceId, metadata);
      return reply.code(201).send({ device: row });
    }
  );
}