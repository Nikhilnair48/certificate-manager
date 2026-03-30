import { FastifyInstance } from "fastify";
import { z } from "zod";
import { createOrgRoleWithPerms } from "../repos/roleRepo.js";

const Body = z.object({
  name: z.string().min(2),
  description: z.string().optional(),
  permissions: z.array(z.string()).default([]),
});

export default async function route(app: FastifyInstance) {
  app.post("/v1/organizations/:orgId/roles", async (req, reply) => {
    const { orgId } = req.params as any;
    const { name, description, permissions } = Body.parse(req.body ?? {});
    try {
      const role = await createOrgRoleWithPerms(orgId, name, description ?? null, permissions);
      return reply.code(201).send(role);
    } catch (e: any) {
      if (e?.statusCode === 400 && e?.details?.unknown) {
        return reply.code(400).send({ code: "INVALID_PERMISSIONS", unknown: e.details.unknown });
      }
      if (e?.code === "23505" || e?.statusCode === 409) {
        return reply.code(409).send({ code: "CONFLICT", message: e.message });
      }
      throw e;
    }
  });
}