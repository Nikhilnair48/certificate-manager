import { FastifyInstance } from "fastify";
import { listOrgRoles } from "../repos/roleRepo.js";
export default async function route(app: FastifyInstance) {
  app.get("/v1/organizations/:orgId/roles", async (req, reply) => {
    const { orgId } = req.params as any; const rows = await listOrgRoles(orgId); return reply.send(rows);
  });
}