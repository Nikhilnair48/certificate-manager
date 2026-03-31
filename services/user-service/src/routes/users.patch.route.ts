import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUsersWrite } from '../authz.js';

const Body = z.object({
  email: z.string().email().optional(),
  name: z.string().min(1).optional(),
  status: z.enum(['ACTIVE','INVITED','DEACTIVATED']).optional(),
  orgId: z.string().min(1).optional(),
  metadata: z.record(z.any()).optional(),
});

export default async function route(app: FastifyInstance) {
  app.patch('/v1/users/:id', { preHandler: [requireUsersWrite] }, async (req, reply) => {
    const { id } = req.params as any;
    const patch = Body.parse(req.body ?? {});
    const { UserStore } = await import('../store.js');
    const u = await UserStore.patch(id, patch);
    if (!u) return reply.code(404).send({ code: 'NOT_FOUND' });
    return reply.send(u);
  });
}