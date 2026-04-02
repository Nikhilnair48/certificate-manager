import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { buildRequireOrgPerms } from "@app/common-lib";
import { getDevice } from "../repos/deviceRepo.js";

export default async function route(app: FastifyInstance) {
  const requireOrgPerms = buildRequireOrgPerms();
  const requireDevicesRead = requireOrgPerms(["devices.read"]);

  const Params = z.object({ deviceId: z.string().min(1) });
  const Query  = z.object({ orgId: z.string().min(1) });

  app.get(
    "/v1/devices/:deviceId",
    { preHandler: [requireDevicesRead] },
    async (req, reply) => {
      const { deviceId } = Params.parse(req.params || {});
      const { orgId } = Query.parse((req.query || {}) as any);

      const row = await getDevice(orgId, deviceId);
      if (!row) return reply.code(404).send({ code: "NOT_FOUND" });
      return reply.send({ device: row });
    }
  );
}