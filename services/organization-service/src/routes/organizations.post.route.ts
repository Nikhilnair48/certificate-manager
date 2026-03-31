import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OrgStore } from '../domain/store';
import { requireServiceOnly } from '../authz';

const Body = z.object({
  name: z.string().min(1),
  tier: z.enum(["FREE","PRO","ENTERPRISE"]).default("FREE"),
  securityPolicy: z.record(z.any()).default({}),
});

export default async function route(app: FastifyInstance) {
  app.post("/v1/organizations", { preHandler: [requireServiceOnly] }, async (req, reply) => {
    const { name, tier, securityPolicy } = Body.parse(req.body ?? {});
    const org = await OrgStore.createOrg(name, tier, securityPolicy); // ensure this exists
    return reply.code(201).send(org);
  });
}