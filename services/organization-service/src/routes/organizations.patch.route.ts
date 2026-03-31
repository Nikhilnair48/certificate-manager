import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OrgStore } from '../domain/store';
import { requireOrgWrite } from '../authz';

const Body = z.object({
  name: z.string().min(1).optional(),
  tier: z.enum(["FREE","PRO","ENTERPRISE"]).optional(),
  securityPolicy: z.record(z.any()).optional(),
  status: z.enum(["ACTIVE","SUSPENDED"]).optional(),
});

export default async function route(app: FastifyInstance) {
  app.patch("/v1/organizations/:id", { preHandler: [requireOrgWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const patch = Body.parse(req.body ?? {});
    const org = await OrgStore.patchOrg(id, patch);   // ensure this exists
    if (!org) return reply.code(404).send({ code: "NOT_FOUND" });
    return reply.send(org);
  });
}