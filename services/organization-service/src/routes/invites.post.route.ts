import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OrgStore } from '../domain/store';
import { requireMembersWrite } from '../authz';

const Body = z.object({
  email: z.string().email(),
  role: z.enum(["OWNER","ADMIN","MEMBER"]).default("MEMBER"),
  ttlDays: z.number().int().min(1).max(90).default(7),
});

export default async function route(app: FastifyInstance) {
  app.post("/v1/organizations/:id/invites", { preHandler: [requireMembersWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { email, role, ttlDays } = Body.parse(req.body ?? {});
    const inv = await OrgStore.createInvite(id, email, role, ttlDays); // ensure this exists
    return reply.code(201).send(inv);
  });
}