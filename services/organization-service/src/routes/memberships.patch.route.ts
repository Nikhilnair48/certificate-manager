import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MembershipStore } from '../domain/store';

const Body = z.object({
  role: z.enum(['ORG_ADMIN', 'ORG_USER']).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export default async function route(app: FastifyInstance) {
  app.patch('/v1/organizations/:id/memberships/:membershipId', async (req, reply) => {
    const { membershipId } = req.params as { membershipId: string };
    const patch = Body.parse(req.body ?? {});
    const m = MembershipStore.patch(membershipId, patch);
    if (!m) return reply.code(404).send({ code: 'NOT_FOUND' });
    return reply.send(m);
  });
}