import { FastifyInstance } from 'fastify';
import { OrgStore } from '../domain/store.js';

export default async function route(app: FastifyInstance) {
  app.get('/v1/_s2s/organizations/:orgId/memberships/by-user/:userId', async (req, reply) => {
    const { orgId, userId } = req.params as { orgId: string; userId: string };
    const m = await OrgStore.getMembershipByUser(orgId, userId);
    if (!m) return reply.code(404).send({ code: 'NOT_FOUND' });

    const role = (m.role === 'OWNER' || m.role === 'ADMIN') ? 'ORG_ADMIN' : 'ORG_USER';
    return reply.send({
      role,
      loginFactorsRequired: m.loginFactorsRequired ?? [],
    });
  });
}