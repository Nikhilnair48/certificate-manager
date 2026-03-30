import { FastifyInstance } from "fastify";
import { deleteOrgRole } from "../repos/roleRepo.js";
export default async function route(app: FastifyInstance) {
  app.delete("/v1/organizations/:orgId/roles/:roleId", async (req, reply) => {
    const { orgId, roleId } = req.params as any;
    try { const ok = await deleteOrgRole(orgId, roleId); if (!ok) return reply.code(404).send({ code: "NOT_FOUND" }); return reply.send({ ok: true }); }
    catch (e: any) { if (e?.statusCode === 409) return reply.code(409).send({ code: "ROLE_IN_USE", message: e.message }); throw e; }
  });
}