import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OrgStore, MembershipStore } from '../domain/store';

const Body = z.object({
  userId: z.string(),
  role: z.enum(['ORG_ADMIN', 'ORG_USER']),
  loginFactorsRequired: z.array(z.enum(['SMS', 'EMAIL'])).optional(),
});

export default async function route(app: FastifyInstance) {
  app.post('/v1/organizations/:id/memberships', async (req, reply) => {
    const { id: orgId } = req.params as { id: string };
    const org = OrgStore.get(orgId);
    if (!org) return reply.code(404).send({ code: 'NOT_FOUND', message: 'org not found' });
    try {
      const { userId, role, loginFactorsRequired } = Body.parse(req.body ?? {});
      const m = MembershipStore.add(orgId, userId, role, loginFactorsRequired);
      return reply.code(201).send(m);
    } catch (e: any) {
      if (e.statusCode) return reply.code(e.statusCode).send({ code: 'CONFLICT', message: e.message });
      throw e;
    }
  });
}