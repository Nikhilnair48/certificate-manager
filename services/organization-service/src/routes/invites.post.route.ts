import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { InviteStore, OrgStore } from '../domain/store';

const Body = z.object({ email: z.string().email(), role: z.enum(['ORG_ADMIN', 'ORG_USER']) });

export default async function route(app: FastifyInstance) {
  app.post('/v1/organizations/:id/invites', async (req, reply) => {
    const { id: orgId } = req.params as { id: string };
    const org = OrgStore.get(orgId);
    if (!org) return reply.code(404).send({ code: 'NOT_FOUND' });
    const { email, role } = Body.parse(req.body ?? {});
    const inv = InviteStore.create(orgId, email, role);
    return reply.code(201).send({ id: inv.id, organizationId: orgId, email, role, status: inv.status });
  });
}