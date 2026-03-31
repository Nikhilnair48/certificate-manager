import { FastifyInstance } from 'fastify';
import { OrgStore } from '../domain/store';
import { requireMembersRead } from '../authz';

export default async function route(app: FastifyInstance) {
  app.get('/v1/organizations/:id/memberships', { preHandler: [requireMembersRead] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const m = await OrgStore.listMembers(id);
    return reply.send(m);
  });
}