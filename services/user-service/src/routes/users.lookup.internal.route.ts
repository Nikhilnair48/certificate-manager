import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { UserStore } from '../store.js';

const Body = z.object({
  organizationId: z.string().min(1).optional(),
  phone: z.string().min(3).optional(),
  email: z.string().email().optional(),
}).refine(b => !!b.phone || !!b.email, { message: 'phone or email required' });

export default async function route(app: FastifyInstance) {
  app.post('/v1/users/lookup', async (req, reply) => {
    const { organizationId, phone, email } = Body.parse(req.body ?? {});
    const list = await UserStore.list({ orgId: organizationId, phone: phone ?? undefined, email: email ?? undefined });
    if (!list.length) return reply.code(200).send({ userId: null });
    // If multiple, prefer ACTIVE, then most recent
    const sorted = list.sort((a,b) => (a.status === 'ACTIVE' ? -1 : 1) - (b.status === 'ACTIVE' ? -1 : 1));
    return reply.send({ userId: sorted[0].id });
  });
}
