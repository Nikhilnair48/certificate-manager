import { FastifyInstance } from 'fastify';
import { assertS2S } from '@app/common-lib';
import { MembershipStore } from '../domain/store';

export default async function route(app: FastifyInstance) {
  // S2S-only, used by identity-service
  app.get('/v1/_s2s/organizations/:orgId/memberships/by-user/:userId', async (req, reply) => {
    assertS2S(req);
    const { orgId, userId } = req.params as { orgId: string; userId: string };
    const m = MembershipStore.getByOrgAndUser(orgId, userId);
    if (!m) return reply.code(404).send({ code: 'NOT_FOUND', message: 'membership not found' });
    return reply.send({ role: m.role, loginFactorsRequired: m.loginFactorsRequired ?? null });
  });
}