import { FastifyInstance } from "fastify";
import { z } from "zod";
import { updateOrgRole, setRolePermissions } from "../repos/roleRepo.js";
const Body = z.object({ name: z.string().min(2).optional(), description: z.string().nullable().optional(), permissions: z.array(z.string()).optional() });
export default async function route(app: FastifyInstance) {
  app.patch("/v1/organizations/:orgId/roles/:roleId", async (req, reply) => {
    const { orgId, roleId } = req.params as any; const body = Body.parse(req.body ?? {});
    const role = await updateOrgRole(orgId, roleId, body.name, body.description ?? undefined);
    if (!role) return reply.code(404).send({ code: "NOT_FOUND" });
    if (body.permissions) await setRolePermissions(orgId, roleId, body.permissions);
    return reply.send(role);
  });
}