import { FastifyInstance } from 'fastify';
import { MembershipStore } from '../domain/store';

export default async function route(app: FastifyInstance) {
  app.get('/v1/organizations/:id/memberships', async (req, reply) => {
    const { id: orgId } = req.params as { id: string };
    const { role, status } = (req.query as any) || {};
    const res = MembershipStore.list(orgId, { role, status });
    return reply.send(res);
  });
}