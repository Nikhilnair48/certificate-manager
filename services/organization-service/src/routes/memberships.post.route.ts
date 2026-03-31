import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OrgStore } from '../domain/store.js';
import { allowServiceOr, requireMembersWrite } from '../authz.js';

const Body = z.object({
  orgId: z.string().min(1),
  userId: z.string().min(1),
  role: z.enum(['OWNER','ADMIN','MEMBER']).default('MEMBER'),
  loginFactorsRequired: z.array(z.enum(['SMS','EMAIL'])).optional(),
});

export default async function route(app: FastifyInstance) {
  app.post(
    '/v1/organizations/:id/memberships',
    { preHandler: [allowServiceOr(requireMembersWrite)] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const { userId, role, loginFactorsRequired } = Body.parse({ ...(req.body ?? {}), orgId: id });
      const m = await OrgStore.addMember(id, userId, role, loginFactorsRequired);
      return reply.code(201).send(m);
    }
  );
}