import { FastifyInstance } from "fastify";
import { z } from "zod";
import { getOrgRole } from "../repos/roleRepo.js";

const Params = z.object({
  orgId: z.string(),
  roleId: z.string().uuid(),
});

export default async function route(app: FastifyInstance) {
  app.get("/v1/organizations/:orgId/roles/:roleId", async (req, reply) => {
    const { orgId, roleId } = Params.parse(req.params);
    const row = await getOrgRole(orgId, roleId);
    if (!row) return reply.code(404).send({ code: "NOT_FOUND" });
    return reply.send(row);
  });
}