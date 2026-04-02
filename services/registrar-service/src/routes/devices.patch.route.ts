import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { buildRequireOrgPerms } from "@app/common-lib";
import { patchDeviceMetadata } from "../repos/deviceRepo.js";

export default async function route(app: FastifyInstance) {
  const requireOrgPerms = buildRequireOrgPerms();
  const requireDevicesWrite = requireOrgPerms(["devices.write"]);

  const Params = z.object({ deviceId: z.string().min(1) });
  const Body   = z.object({
    orgId: z.string().min(1),
    metadata: z.record(z.any()).optional(), // replaces whole object (send {} to clear)
  });

  app.patch(
    "/v1/devices/:deviceId",
    { preHandler: [requireDevicesWrite] },
    async (req, reply) => {
      const { deviceId } = Params.parse(req.params || {});
      const { orgId, metadata } = Body.parse(req.body ?? {});

      const row = await patchDeviceMetadata(orgId, deviceId, metadata ?? {});
      if (!row) return reply.code(404).send({ code: "NOT_FOUND" });
      return reply.send({ device: row });
    }
  );
}