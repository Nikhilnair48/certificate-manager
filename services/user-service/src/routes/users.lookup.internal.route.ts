import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { UserStore } from '../store.js';
import { assertS2S } from '@app/common-lib';

const Body = z.object({
  organizationId: z.string().min(1).optional(),
  phone: z.string().min(3).optional(),
  email: z.string().email().optional(),
}).refine(b => !!b.phone || !!b.email, { message: 'phone or email required' });

export default async function route(app: FastifyInstance) {
  app.post('/v1/users/lookup', async (req, reply) => {
    // enforce S2S
    assertS2S(req, process.env.SERVICE_KEY || 'dev-service-key');

    const { organizationId, phone, email } = Body.parse(req.body ?? {});
    const list = await UserStore.list({
      orgId: organizationId,
      phone: phone ?? undefined,
      email: email ?? undefined
    });

    if (!list.length) return reply.code(200).send({ userId: null });

    // prefer ACTIVE, then most recent
    const chosen = list.sort((a, b) => {
      if (a.status === 'ACTIVE' && b.status !== 'ACTIVE') return -1;
      if (b.status === 'ACTIVE' && a.status !== 'ACTIVE') return 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    })[0];

    return reply.send({ userId: chosen.id });
  });
}