import { FastifyInstance } from "fastify";
import { z } from "zod";
import { assignUsers } from "../repos/roleRepo.js";

const Params = z.object({
  orgId: z.string(),
  roleId: z.string().uuid(),
});
const Body = z.object({ userIds: z.array(z.string()).min(1) });

export default async function route(app: FastifyInstance) {
  app.post("/v1/organizations/:orgId/roles/:roleId/assign", async (req, reply) => {
    const { orgId, roleId } = Params.parse(req.params);
    const { userIds } = Body.parse(req.body ?? {});
    try {
      const n = await assignUsers(orgId, roleId, userIds);
      return reply.send({ assigned: n });
    } catch (e: any) {
      if (e?.statusCode === 404) {
        return reply.code(404).send({ code: "ROLE_NOT_FOUND" });
      }
      throw e;
    }
  });
}