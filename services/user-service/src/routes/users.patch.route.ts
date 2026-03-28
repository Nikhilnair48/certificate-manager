import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { UserStore } from '../store.js';

const Body = z.object({
  email: z.string().email().optional(),
  name: z.string().optional(),
  phone: z.string().min(3).optional(),
  status: z.enum(['ACTIVE','INVITED','DEACTIVATED']).optional(),
  orgId: z.string().min(1).optional(),
  metadata: z.any().optional(),
});

export default async function route(app: FastifyInstance) {
  app.patch('/v1/users/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const patch = Body.parse(req.body ?? {});
    const u = await UserStore.patch(id, patch as any);
    if (!u) return reply.code(404).send({ code: 'NOT_FOUND' });
    return reply.send(u);
  });
}
