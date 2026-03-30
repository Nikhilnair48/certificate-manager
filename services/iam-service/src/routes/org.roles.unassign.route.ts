import { FastifyInstance } from "fastify";
import { z } from "zod";
import { unassignUsers } from "../repos/roleRepo.js";

const Params = z.object({
  orgId: z.string(),
  roleId: z.string().uuid(),
});
const Body = z.object({ userIds: z.array(z.string()).min(1) });

export default async function route(app: FastifyInstance) {
  app.post("/v1/organizations/:orgId/roles/:roleId/unassign", async (req, reply) => {
    const { orgId, roleId } = Params.parse(req.params);
    const { userIds } = Body.parse(req.body ?? {});
    const n = await unassignUsers(orgId, roleId, userIds);
    return reply.send({ unassigned: n });
  });
}